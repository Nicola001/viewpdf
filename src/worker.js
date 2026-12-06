import { PDFiumLibrary } from "@hyzyla/pdfium";
import { openInPieces } from "./pezzi.js";

// PDFium runs entirely in this worker. The main thread hands over each drawing
// surface once (OffscreenCanvas, keyed by cid) and the worker draws straight into
// it — no pixel data ever crosses between threads, only small command/ack messages.
// The wasm binary arrives from the main thread (read via IPC), so no base64
// blob is bundled here and the same pdfium.wasm file serves worker and fallback.

let lib = null, libPromise = null;
const docs = new Map();               // tab id -> { doc, hasForm }: every open tab stays loaded
const offs = new Map();               // cid -> OffscreenCanvas
const ctxs = new Map();               // cid -> 2d context
let queue = [], busy = false, gen = 0, seq = 0;

let resolveWasm;
const wasmReady = new Promise((r) => { resolveWasm = r; });

function ensureLib(){
  if(!libPromise){
    libPromise = (async () => {
      const wasm = await wasmReady;
      if(wasm.module){
        // Tauri: compiled by the page while it downloaded; only instantiated here
        // a failure here must not leave the engine waiting forever: it is reported as
        // fatal, and the page goes over to the engine on its own thread
        let fail;
        const failed = new Promise((_, rej) => { fail = rej; });
        const timer = setTimeout(() => fail(new Error("PDFium non si avvia")), 15000);
        try{
          lib = await Promise.race([failed, PDFiumLibrary.init({ instantiateWasm: (imports, done) => {
            WebAssembly.instantiate(wasm.module, imports)
              .then(inst => { try{ done(inst, wasm.module); }catch(e){ fail(e); } }, fail);
            return {};
          } })]);
        }finally{ clearTimeout(timer); }
      }
      // an address: compiled while it downloads; bytes (Electron): compiled as they are
      else lib = await PDFiumLibrary.init(wasm.url ? { wasmUrl: wasm.url } : { wasmBinary: wasm });
      return lib;
    })();
  }
  return libPromise;
}

// One render per task. A render never starts in the same task that queued it:
// the messages already waiting (a newer generation, a detach, a more urgent
// request) are handled first, so stale work is dropped instead of executed.
const tick = new MessageChannel();
let scheduled = false;
tick.port1.onmessage = () => { scheduled = false; runOne(); };
function pump(){
  if(scheduled || busy || !docs.size || !queue.length) return;
  scheduled = true;
  tick.port2.postMessage(0);
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === "render"){
    if (m.gen >= gen){
      // a newer window for the same page supersedes any queued one
      if(m.tile) queue = queue.filter(q => !(q.tile && q.index === m.index));
      m.seq = ++seq; m.prio = m.prio | 0;
      queue.push(m); pump();
    }
  }
  else if (m.type === "attach"){ offs.set(m.cid, m.off); ctxs.set(m.cid, m.off.getContext("2d", { alpha: false })); }
  else if (m.type === "detach"){ offs.delete(m.cid); ctxs.delete(m.cid); queue = queue.filter(q => q.cid !== m.cid); }
  else if (m.type === "gen")   { gen = m.gen; queue = queue.filter(q => q.gen >= gen); }
  // the page view was rebuilt: every surface and request belongs to the old one
  else if (m.type === "reset") { offs.clear(); ctxs.clear(); queue = []; }
  else if (m.type === "close") {
    const e = docs.get(m.key);
    if(e){ try{ e.doc.destroy(); }catch(_){} docs.delete(m.key); }
    queue = queue.filter(q => q.key !== m.key);
  }
  else if (m.type === "open")  { await openDoc(m); }
  else if (m.type === "warmup"){
    resolveWasm(m.module ? { module: m.module } : m.url ? { url: m.url } : m.wasm);
    try{ await ensureLib(); }
    catch(err){ self.postMessage({ type:"error", fatal:true, message: String((err && err.message) || err) }); }
  }
};

// Every page size, read from the page tree without loading the pages (about
// 8 µs each): the layout is exact from the first frame, also with mixed formats.
function readPageSizes(mod, docIdx, n){
  const out = new Float32Array(n * 2);
  const buf = mod.wasmExports.malloc(8);
  if(!buf) return out;
  try{
    for(let i = 0; i < n; i++){
      if(mod._FPDF_GetPageSizeByIndexF(docIdx, i, buf)){
        const dv = new DataView(mod.HEAPU8.buffer, buf, 8);   // fresh view: the heap may have grown
        out[2 * i] = dv.getFloat32(0, true); out[2 * i + 1] = dv.getFloat32(4, true);
      }
    }
  }finally{ mod.wasmExports.free(buf); }
  return out;
}

async function openDoc(m){
  // A broken engine and a broken file are different failures: only the first
  // is a reason to leave the worker, the second is reported to the user.
  try{ await ensureLib(); }
  catch(err){ self.postMessage({ type:"error", fatal:true, message: String((err && err.message) || err) }); return; }
  try{
    const old = docs.get(m.docId);
    if(old){ try{ old.doc.destroy(); }catch(_){} docs.delete(m.docId); }
    // the whole file in WebAssembly memory, or (Tauri) piece by piece from the vpdf:// address
    const doc = m.pieces ? openInPieces(lib, m.pieces.len, rangeReader(m.pieces.url))
                         : await lib.loadDocument(new Uint8Array(m.bytes));
    const mod = lib.module;
    const pageCount = doc.getPageCount();
    const sizes = readPageSizes(mod, doc.documentIdx, pageCount);
    let hasForm = false;
    try{ hasForm = mod._FPDF_GetFormType(doc.documentIdx) > 0 && !!doc.initializeFormFields(); }catch(_){ hasForm = false; }
    docs.set(m.docId, { doc, hasForm });
    self.postMessage({ type:"opened", docId:m.docId, pageCount, sizes }, [sizes.buffer]);
  }catch(err){
    self.postMessage({ type:"openerror", docId:m.docId, message: String((err && err.message) || err) });
  }
}

// Synchronous reads of a byte range (allowed in a worker): PDFium asks for its blocks
// from inside a call, so the answer must be there when it returns. A failure throws:
// pezzi.js turns it into a "PEZZI:" error and the page falls back to the whole file.
function rangeReader(url){
  return (start, n) => {
    const x = new XMLHttpRequest();
    x.open("GET", url, false);
    x.responseType = "arraybuffer";
    x.setRequestHeader("Range", `bytes=${start}-${start + n - 1}`);
    x.send();
    if(x.status === 206) return new Uint8Array(x.response);
    if(x.status === 200) return new Uint8Array(x.response, start, n);   // the whole file came back
    throw new Error("lettura del blocco non riuscita (" + x.status + ")");
  };
}

// ---- raw region render (tiled mode) ----------------------------------------
// The wrapper's render() only draws whole pages; PDFium itself can render any
// sub-rect: place the page at (-sx,-sy) scaled to pw×ph and clip to a sw×sh
// bitmap. Used at high zoom so memory stays bounded by the viewport, not the page.
const FLAG_ANNOT = 0x01, FLAG_LCD_TEXT = 0x02, FLAG_REVERSE_BYTE_ORDER = 0x10;

function renderRegion(ent, t){
  const { doc, hasForm } = ent;
  const mod = lib.module;
  const pagePtr = mod._FPDF_LoadPage(doc.documentIdx, t.index);
  if(!pagePtr) throw new Error("FPDF_LoadPage failed: " + t.index);
  const size = t.sw * t.sh * 4;
  const ptr = mod.wasmExports.malloc(size);
  if(!ptr){ mod._FPDF_ClosePage(pagePtr); throw new Error("malloc failed"); }
  let bmp = 0, formOpen = false;
  try{
    const ow = mod._FPDF_GetPageWidth(pagePtr), oh = mod._FPDF_GetPageHeight(pagePtr);
    if(hasForm){ mod._FORM_OnAfterLoadPage(pagePtr, doc.formIdx); formOpen = true; }
    bmp = mod._FPDFBitmap_CreateEx(t.sw, t.sh, 4 /* BGRA */, ptr, t.sw * 4);
    mod._FPDFBitmap_FillRect(bmp, 0, 0, t.sw, t.sh, 0xffffffff);
    let flags = FLAG_ANNOT | FLAG_REVERSE_BYTE_ORDER;
    if(t.os <= 1.05) flags |= FLAG_LCD_TEXT;   // subpixel AA only when not downscaled after
    mod._FPDF_RenderPageBitmap(bmp, pagePtr, -t.sx, -t.sy, t.pw, t.ph, 0, flags);
    // form field values are a second pass, as in the wrapper's own render()
    if(formOpen) mod._FPDF_FFLDraw(doc.formIdx, bmp, pagePtr, -t.sx, -t.sy, t.pw, t.ph, 0, flags & ~FLAG_ANNOT);
    return { data: mod.HEAPU8.slice(ptr, ptr + size), width: t.sw, height: t.sh, originalWidth: ow, originalHeight: oh };
  }finally{
    if(bmp) mod._FPDFBitmap_Destroy(bmp);
    if(formOpen) mod._FORM_OnBeforeClosePage(pagePtr, doc.formIdx);
    mod._FPDF_ClosePage(pagePtr);
    mod.wasmExports.free(ptr);
  }
}

// Most urgent first (0 = on screen, 1 = sharpen, 2 = prefetch); among equals the
// latest request wins, because it is the one closest to what the user sees now.
function takeNext(){
  let best = 0;
  for(let i = 1; i < queue.length; i++){
    const q = queue[i], b = queue[best];
    if(q.prio < b.prio || (q.prio === b.prio && q.seq > b.seq)) best = i;
  }
  const m = queue[best];
  queue = queue.filter(q => q.cid !== m.cid);         // collapse duplicate requests per surface
  return m;
}

async function runOne(){
  if(busy || !queue.length) return;
  busy = true;
  const m = takeNext();
  try{
    const ent = docs.get(m.key);
    if(m.gen >= gen && offs.has(m.cid) && ent){
      let r;
      if(m.tile){
        r = renderRegion(ent, Object.assign({ index: m.index }, m.tile));
      }else{
        // getPage on every render: the wrapper closes the native page handle after
        // each render(), so a cached PDFiumPage would point at freed memory.
        const pg = ent.doc.getPage(m.index);
        r = await pg.render({ scale: m.rscale, renderFormFields: ent.hasForm });
      }
      const ctx = ctxs.get(m.cid), off = offs.get(m.cid);
      if(ctx && off){
        // r.data already lives outside the wasm heap (copied out above / by the
        // wrapper), so a zero-copy view is safe — no second full-frame copy.
        const px = new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.width * r.height * 4);
        off.width = r.width; off.height = r.height;
        ctx.putImageData(new ImageData(px, r.width, r.height), 0, 0);          // drawn directly on screen, off the UI thread
      }
      if(ctx && off) self.postMessage({
        type:"drawn", cid:m.cid, index:m.index, gen:m.gen, scale:m.scale,
        win:!!m.tile, full:!!(m.full || m.tile),
        ow:r.originalWidth, oh:r.originalHeight
      });
    }
  }catch(err){
    self.postMessage({ type:"error", index:m.index, cid:m.cid, message: String((err && err.message) || err) });
  }finally{
    busy = false;
    pump();
  }
}
