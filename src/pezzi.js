// Reading a PDF piece by piece. PDFium opens the document with FPDF_LoadCustomDocument
// and asks for the bytes it needs through m_GetBlock; they arrive from `read` (a
// synchronous source: in the app, the Rust side through the vpdf:// address) in blocks
// of 256 KB, and the last ones used stay in a small cache shared by all documents.
// So only what is needed sits in memory: a 150 MB file is opened reading a few hundred
// KB, and closing its tab gives everything back (the whole-file copy in WebAssembly
// memory never could: that memory only grows).
//
// The function PDFium calls is JavaScript, put in the module's function table:
// scripts/prebuild.js makes that table growable in pdfium.wasm.
import { PDFiumDocument } from "@hyzyla/pdfium";

export const BLOCK = 256 * 1024;
const CACHE_MAX = 48 * 1024 * 1024;        // all documents together

const sources = new Map();                 // m_Param -> { len, read, module, error }
const cache = new Map();                   // "id:block" -> Uint8Array, oldest first
let cacheBytes = 0, nextId = 1;
const tableSlot = new WeakMap();           // module -> index of getBlock in its table
export const stats = { reads: 0, bytes: 0 };

// int m_GetBlock(void* param, unsigned long position, unsigned char* pBuf, unsigned long size)
// Never lets an exception escape into WebAssembly: a failed read answers 0 and PDFium
// treats the data as missing.
function getBlock(param, position, buf, size){
  const s = sources.get(param >>> 0);
  position >>>= 0; buf >>>= 0; size >>>= 0;
  if(!s || position + size > s.len) return 0;
  try{
    let done = 0;
    while(done < size){
      const at = position + done, b = Math.floor(at / BLOCK), off = at - b * BLOCK;
      const data = block(s, param >>> 0, b);
      const n = Math.min(size - done, data.length - off);
      if(n <= 0) throw new Error("blocco più corto del previsto");
      s.module.HEAPU8.set(data.subarray(off, off + n), buf + done);   // the view of now: memory may have grown
      done += n;
    }
    return 1;
  }catch(e){
    s.error = e;
    return 0;
  }
}

function block(s, id, b){
  const key = id + ":" + b;
  let data = cache.get(key);
  if(data){ cache.delete(key); cache.set(key, data); return data; }   // most recent last
  const start = b * BLOCK, n = Math.min(BLOCK, s.len - start);
  data = s.read(start, n);
  if(!(data instanceof Uint8Array) || data.length !== n) throw new Error(`lettura incompleta (${data ? data.length : 0} di ${n} byte)`);
  stats.reads++; stats.bytes += n;
  cache.set(key, data); cacheBytes += n;
  while(cacheBytes > CACHE_MAX && cache.size > 1){
    const [k, d] = cache.entries().next().value;
    cache.delete(k); cacheBytes -= d.length;
  }
  return data;
}

// A WebAssembly function with PDFium's m_GetBlock signature, (i32 i32 i32 i32) -> i32,
// that calls getBlock: built from a 39-byte module that imports it.
function installGetBlock(module){
  let slot = tableSlot.get(module);
  if(slot) return slot;
  const bytes = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x09, 0x01, 0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x01, 0x7f,   // type: (i32 x4) -> i32
    0x02, 0x07, 0x01, 0x01, 0x65, 0x01, 0x66, 0x00, 0x00,               // import "e" "f"
    0x07, 0x05, 0x01, 0x01, 0x66, 0x00, 0x00                            // export "f"
  ]);
  const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: { f: getBlock } });
  const table = module.wasmExports.__indirect_function_table;
  slot = table.grow(1);                    // throws if pdfium.wasm was not made growable
  table.set(slot, inst.exports.f);
  tableSlot.set(module, slot);
  return slot;
}

function forget(id){
  sources.delete(id);
  const prefix = id + ":";
  for(const [k, d] of cache) if(k.startsWith(prefix)){ cache.delete(k); cacheBytes -= d.length; }
}

const LOAD_ERRORS = {
  1: "Unknown error", 2: "File not found or could not be opened", 3: "File not in PDF format or corrupted",
  4: "Password required or incorrect password", 5: "Unsupported security scheme", 6: "Page not found or content error"
};

// Opens `len` bytes served by `read(start, n) -> Uint8Array` (synchronous). Returns a
// PDFiumDocument; its destroy() also lets go of the source and its cached blocks.
// A failure of the source itself throws an error whose message starts with "PEZZI:",
// so the caller can fall back to reading the whole file.
export function openInPieces(lib, len, read){
  const m = lib.module;
  if(!(len > 0) || len > 0xffffffff) throw new Error("PEZZI: dimensione non valida " + len);
  const fn = installGetBlock(m);
  const id = nextId++;
  const src = { len, read, module: m, error: null };
  sources.set(id, src);
  const fa = m.wasmExports.malloc(12);     // FPDF_FILEACCESS { m_FileLen, m_GetBlock, m_Param }
  if(!fa){ forget(id); throw new Error("PEZZI: memoria esaurita"); }
  const dv = new DataView(m.HEAPU8.buffer);
  dv.setUint32(fa, len, true);
  dv.setUint32(fa + 4, fn, true);
  dv.setUint32(fa + 8, id, true);
  const idx = m._FPDF_LoadCustomDocument(fa, 0);
  if(!idx){
    const code = m._FPDF_GetLastError();
    m.wasmExports.free(fa);
    forget(id);
    if(src.error) throw new Error("PEZZI: " + (src.error.message || src.error));
    throw new Error(LOAD_ERRORS[code] || `PDF Loading = ${code}`);
  }
  // PDFiumDocument.destroy() closes the document and frees documentPtr: here that is
  // the FPDF_FILEACCESS block, which PDFium uses until the document is closed
  const doc = new PDFiumDocument({ module: m, documentPtr: fa, documentIdx: idx });
  const destroy = doc.destroy.bind(doc);
  doc.destroy = () => { try{ destroy(); } finally { forget(id); } };
  doc.piecesError = () => src.error;       // a read that failed after opening, if any
  return doc;
}
