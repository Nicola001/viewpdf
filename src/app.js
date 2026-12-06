// The normal path renders in worker.js, off the UI thread, and draws straight into each
// page's OffscreenCanvas (no pixels cross threads). PDFium on this thread is only a
// safety fallback for when the worker fails: it lives in motore.js, loaded only then, so
// this script stays small and the window is ready sooner (compiling the 270 KB of
// PDFium's glue at every start used to hold the page up).
// The wasm binary is NOT bundled: main reads pdfium.wasm from disk and hands the
// bytes over IPC (works under file:// where fetch is blocked, and under strict CSP).

(function () {
  "use strict";

  let DPR = Math.min(window.devicePixelRatio || 1, 2);
  const QUALITY = 1.5;   // supersample factor: lower = meno CPU/RAM, più veloce; alzare verso 2 per testo più nitido
  const MAXPIX = 6_000_000;      // full-page bitmap budget; beyond it the page switches to windowed (tiled) rendering
  const WINPIX = 8_000_000;      // budget of a single viewport window (only 1-2 alive at once)
  const WIN_MARGIN = 150;        // css px rendered around the viewport in windowed mode
  const WIN_GUARD  = 40;         // re-render when the viewport gets this close to the window edge
  const MINZ = 0.2, MAXZ = 6, STEP = 1.2;
  const MAX_BYTES  = 500 * 1024 * 1024;   // hard limit (reject)
  const WARN_BYTES = 200 * 1024 * 1024;   // soft warning (open, but warn)
  const mb = (n) => Math.round(n / (1024 * 1024));

  // --- DOM ---
  const viewer  = document.getElementById("viewer");
  const pagesEl = document.getElementById("pages");
  const empty   = document.getElementById("empty");
  const tabsEl  = document.getElementById("tabs");
  const zoomVal = document.getElementById("zoomVal");
  const btnIn   = document.getElementById("zoomIn");
  const btnOut  = document.getElementById("zoomOut");
  const btnFit  = document.getElementById("fitBtn");
  const api     = window.pdfview || {};

  // --- state ---
  let scale = 1, fitMode = true;
  let estW = 595, estH = 842;
  let maxW0 = 595;               // widest measured page width (points) — drives fit-to-width
  let pages = [];
  let io = null, rerenderTimer = null, hasDoc = false;
  let gen = 0, everRendered = false;
  // ---- tabs ----
  // Every open document is a tab. The engine keeps each one loaded under the tab's
  // id, so switching is instant, and each tab remembers its zoom and position.
  // No copy of a PDF is kept in the renderer: after an engine crash the bytes are
  // re-read from the tab's source (the file path via IPC, or the dropped File).
  const tabs = [];
  let activeId = 0, tabSeq = 0, latestOpen = 0;
  const pendings = new Map();    // opens in flight: id -> { label, source, tabId (set when reloading a tab) }
  let builtCount = 0;            // page divs attached so far (chunked build)
  const live = new Set();        // indices of pages that currently hold a canvas
  const visibleSet = new Set();  // indices currently intersecting the viewport (incl. IO margin)
  const KEEP_SCREENS = 1.5;      // keep canvases within this many screens of the viewport
  let scrollTick = null;
  let buildToken = 0;            // cancels an in-flight chunked page build
  let lastScrollTop = 0, scrollDir = 1, idleHandle = null;
  const requestIdle = window.requestIdleCallback ? (cb) => window.requestIdleCallback(cb, { timeout: 500 }) : (cb) => setTimeout(cb, 200);
  const cancelIdle  = window.cancelIdleCallback  ? (h) => window.cancelIdleCallback(h) : (h) => clearTimeout(h);

  // engine
  let mode = "worker", worker = null;
  let cidSeq = 0;                // ids for canvases handed to the worker (pages and windows)
  let tiledActive = false;       // true while some visible page renders in windowed mode
  let mLib = null; const mDocs = new Map();   // main-thread fallback: tab id -> { doc, hasForm }
  const canOffscreen = typeof HTMLCanvasElement !== "undefined" && !!HTMLCanvasElement.prototype.transferControlToOffscreen;

  function enable(on){ [btnFit, zoomVal].forEach(b => b.disabled = !on); syncZoom(); }
  // The zoom reading and its limits: a button that can do nothing is disabled.
  function syncZoom(){
    zoomVal.textContent = Math.round(scale * 100) + "%";
    btnIn.disabled  = !hasDoc || scale >= MAXZ - 1e-6;
    btnOut.disabled = !hasDoc || scale <= minScale() + 1e-6;
  }

  // ---------- toast (transient notice) ----------
  // A notice stays lit until the user has done something: it never expires unseen.
  const toastEl = document.getElementById("toast");
  let toastShownAt = 0;
  function showToast(msg, isErr){
    if(!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle("err", !!isErr);
    toastEl.classList.add("show");
    toastShownAt = performance.now();
  }
  function dismissToast(){
    if(!toastEl || !toastEl.classList.contains("show")) return;
    if(performance.now() - toastShownAt < 600) return;   // the gesture that caused it doesn't dismiss it
    toastEl.classList.remove("show");
  }
  ["pointerdown", "keydown", "wheel"].forEach(ev => window.addEventListener(ev, dismissToast, { passive: true, capture: true }));

  // ---------- wasm binary (read once by main, shared by worker and fallback) ----------
  let wasmBytes = null;
  async function getWasm(){
    if(wasmBytes) return wasmBytes;
    if(!api.getWasm) throw new Error("bridge get-wasm non disponibile");
    const b = await api.getWasm();   // Buffer → Uint8Array after structured clone
    wasmBytes = b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    return wasmBytes;
  }

  // ---------- engine: worker ----------
  let workerFailures = 0;
  function initWorker(){
    if(!canOffscreen){ mode = "main"; worker = null; return; }   // worker draws via OffscreenCanvas; without it, render on main
    // Tauri: bridge.js started the worker before this script loaded and it is already
    // compiling pdfium.wasm while it downloads; what it said meanwhile is replayed here
    const early = api.takeWorker ? api.takeWorker() : null;
    if(early){
      worker = early.worker;
      worker.onmessage = onWorkerMessage;
      worker.onerror = onWorkerCrash;
      for(const e of early.messages) onWorkerMessage(e);
      if(early.failed) onWorkerCrash();
      return;
    }
    try{
      worker = new Worker("worker.js");
      worker.onmessage = onWorkerMessage;
      worker.onerror = onWorkerCrash;
    }catch(e){ mode = "main"; worker = null; return; }
    // pre-init PDFium (hands the wasm bytes over) so the first open is instant
    getWasm().then(w => {
      const copy = w.slice(0);
      if(worker) worker.postMessage({ type:"warmup", wasm: copy }, [copy]);
    }).catch(() => switchToMain());
  }
  function onWorkerMessage(e){
    const m = e.data;
    if(m.type === "opened") handleOpened(m.docId, m.pageCount, m.sizes);
    else if(m.type === "openerror") handleOpenFailed(m.docId, m.message);
    else if(m.type === "drawn"){
      if(m.win){
        const p = pages[m.index];
        if(p){
          if(!p.measured && m.ow){
            p.w0 = m.ow; p.h0 = m.oh; p.measured = true; sizePage(p);
            if(m.ow > maxW0 + 0.5){ maxW0 = m.ow; refitForWidth(); }
          }
          if(!everRendered) console.info(`ViewPDF: prima pagina disegnata in ${Math.round(performance.now() - openT0)}ms`);
          onWinDrawn(p, m.cid, m.gen);
        }
      }
      else onDrawn(m.index, m.gen, m.scale, m.full, m.ow, m.oh, m.cid);
    }
    else if(m.type === "error"){
      console.error("render worker:", m.message);
      // A page that fails to draw is that page's problem; only a broken engine
      // (fatal) is a reason to leave the worker.
      if(m.fatal) switchToMain();
      else if(m.cid){
        const p = pages[m.index];
        if(p && p.winReq && p.winReq.cid === m.cid){ discardWin(p.winReq); p.winReq = null; }
      }
    }
  }
  // Re-reads a tab's bytes from its source (no copy kept in RAM).
  async function readSource(holder){
    const s = holder && holder.source;
    if(!s) return null;
    try{
      if(s.kind === "file") return new Uint8Array(await s.file.arrayBuffer());
      if(s.kind === "ipc" && api.rereadPdf){
        const b = await api.rereadPdf(s.path);
        return b ? (b instanceof Uint8Array ? b : new Uint8Array(b)) : null;
      }
    }catch(_){}
    return null;
  }
  // A crash mid-session no longer bricks the viewer: restart the worker (twice
  // at most) and reload the current document; if it keeps dying, render on main.
  function onWorkerCrash(){
    if(!everRendered || workerFailures >= 2){ switchToMain(); return; }
    workerFailures++;
    console.warn("render worker crashed, restarting (" + workerFailures + ")");
    try{ worker && worker.terminate(); }catch(_){}
    worker = null;
    initWorker();
    if(mode === "worker") engineLost();
  }
  // A new engine holds none of the documents: the visible tab is reloaded now, the
  // others when they are selected, and opens that were in flight start again.
  function engineLost(){
    for(const t of tabs) t.loaded = false;
    const lost = [...pendings.values()].filter(p => !p.tabId);
    pendings.clear();
    const t = activeTab();
    if(t) reopenTab(t);
    for(const p of lost) readSource(p).then(b => { if(b) loadBytes(b, p.label, p.source); });
  }
  function switchToMain(){
    if(mode === "main") return;
    console.warn("Worker non disponibile: rendering sul thread principale.");
    mode = "main";
    try{ worker && worker.terminate(); }catch(_){}
    worker = null;
    engineLost();
  }

  // ---------- engine: main-thread fallback ----------
  let motore = null;
  function loadMotore(){
    if(!motore) motore = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "motore.js";
      s.onload = () => self.ViewPDFMotore ? res(self.ViewPDFMotore.PDFiumLibrary) : rej(new Error("motore.js vuoto"));
      s.onerror = () => { motore = null; rej(new Error("motore.js non caricato")); };
      document.head.appendChild(s);
    });
    return motore;
  }
  async function ensureMainLib(){
    if(!mLib){
      const [PDFiumLibrary, w] = await Promise.all([loadMotore(), getWasm()]);
      mLib = await PDFiumLibrary.init({ wasmBinary: w.slice(0) });
    }
    return mLib;
  }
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
  async function openMain(u8, id){
    try{
      await ensureMainLib();
      closeMain(id);
      const doc = await mLib.loadDocument(u8 instanceof Uint8Array ? u8 : new Uint8Array(u8));
      const pc = doc.getPageCount();
      const sizes = readPageSizes(mLib.module, doc.documentIdx, pc);
      let hasForm = false;
      try{ hasForm = mLib.module._FPDF_GetFormType(doc.documentIdx) > 0 && !!doc.initializeFormFields(); }catch(_){ hasForm = false; }
      mDocs.set(id, { doc, hasForm });
      handleOpened(id, pc, sizes);
    }catch(err){ console.error("openMain failed:", err); handleOpenFailed(id, String((err && err.message) || err)); }
  }
  function closeMain(id){
    const e = mDocs.get(id);
    if(e){ try{ e.doc.destroy(); }catch(_){} mDocs.delete(id); }
  }
  async function renderMain(i, target, rscale, g, full){
    try{
      const ent = mDocs.get(activeId);
      if(!ent) return;
      // getPage on every render: the wrapper closes the native page handle after
      // each render(), so a cached PDFiumPage would point at freed memory.
      const pg = ent.doc.getPage(i);
      const r = await pg.render({ scale: rscale, renderFormFields: ent.hasForm });
      if(g !== gen) return;
      const p = pages[i];
      if(!p){ return; }
      if(scale !== target){ p.requestedScale = 0; p.requestedFull = false; return; }
      ensureCanvas(p);
      if(p.ctx2d){
        p.canvas.width = r.width; p.canvas.height = r.height;
        p.ctx2d.putImageData(new ImageData(new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.width * r.height * 4), r.width, r.height), 0, 0);
      }
      onDrawn(i, g, target, full, r.originalWidth, r.originalHeight);
    }catch(err){ console.error("renderMain", i, err); }
  }

  // ---------- progress bar (visible feedback while a PDF opens) ----------
  const prog = (function(){
    const wrap = document.getElementById("progress");
    const bar  = document.getElementById("progressBar");
    let val = 0, creep = null, startedAt = 0, run = 0;
    const MIN_VISIBLE = 600;     // keep the bar on screen at least this long, even on fast opens
    function set(p){ val = Math.max(val, Math.min(100, p)); bar.style.width = val + "%"; }
    function start(){
      stopCreep(); val = 0; startedAt = Date.now(); run++;
      bar.style.transition = "none"; bar.style.width = "0%"; void bar.offsetWidth;
      bar.style.transition = "width .2s ease";
      wrap.classList.add("show"); set(8);
      creep = setInterval(() => { if(val < 14) set(val + 1); }, 180);
    }
    function stopCreep(){ if(creep){ clearInterval(creep); creep = null; } }
    function opened(){ stopCreep(); set(15); }
    function build(frac){ set(15 + 78 * frac); }
    function done(){
      stopCreep(); set(100);
      const hold = Math.max(0, MIN_VISIBLE - (Date.now() - startedAt)), mine = run;
      setTimeout(() => {
        if(mine !== run) return;
        wrap.classList.remove("show");
        setTimeout(() => { if(mine === run){ bar.style.width = "0"; val = 0; } }, 250);
      }, hold + 150);
    }
    function fail(){ stopCreep(); run++; wrap.classList.remove("show"); bar.style.width = "0"; val = 0; }
    return { start, opened, build, done, fail };
  })();

  // ---------- load ----------
  // `bytes` is the whole file, or (Tauri) { pieces: { url, len, token } }: the file is
  // then read piece by piece by the engine (src/pezzi.js), and the token is given back
  // to the bridge when the tab goes.
  function loadBytes(bytes, label, source){
    const pieces = bytes && bytes.pieces ? bytes.pieces : null;
    try{
      const u8 = pieces ? null : (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
      const size = pieces ? pieces.len : u8.byteLength;
      if(toastEl) toastEl.classList.remove("show");   // a notice about the previous attempt does not belong to this document
      if(size > MAX_BYTES){
        releasePieces(pieces);
        showToast(`File troppo grande: ${mb(size)} MB (massimo ${mb(MAX_BYTES)} MB).`, true);
        return;
      }
      if(size > WARN_BYTES && !pieces){   // piece by piece a big file opens as fast as a small one
        showToast(`File grande (${mb(size)} MB): l'apertura potrebbe richiedere più tempo.`);
      }
      // the same file again: show its tab instead of opening a second copy
      const key = sourceKey(source);
      const same = key && tabs.find(t => t.key === key);
      if(same){
        releasePieces(pieces);
        if(ipcOpening){ ipcOpening = false; prog.fail(); }
        switchTab(same.id);
        return;
      }
      // already on its way (opened twice in a row): the tab arrives once
      if(key && [...pendings.values()].some(p => sourceKey(p.source) === key)){
        releasePieces(pieces);
        if(ipcOpening){ ipcOpening = false; prog.fail(); }
        return;
      }
      const id = ++tabSeq;
      latestOpen = id;
      pendings.set(id, { label: label || "", source: source || null, tabId: 0, pieces });
      // the document being read stays on screen while the new one opens
      engineOpen(id, pieces ? { pieces } : u8);
    }catch(err){ releasePieces(pieces); console.error("loadBytes failed:", err); }
  }
  function releasePieces(pc){ if(pc && api.closePieces) api.closePieces(pc.token); }
  function sourceKey(s){ return s && s.kind === "ipc" && s.path ? "p:" + s.path.toLowerCase() : null; }
  function engineOpen(id, u8){
    if(!tabs.length) everRendered = false;
    openT0 = performance.now();
    if(!ipcOpening) prog.start();
    ipcOpening = false;
    showHud();
    if(u8 && u8.pieces){
      const pc = u8.pieces;
      if(mode === "worker" && worker){ worker.postMessage({ type:"open", docId: id, pieces: { url: pc.url, len: pc.len } }); return; }
      // the main-thread engine can't wait for pieces: it gets the whole file
      fetch(pc.url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error("HTTP " + r.status)))
        .then(b => openMain(new Uint8Array(b), id), err => handleOpenFailed(id, "PEZZI: " + ((err && err.message) || err)));
      return;
    }
    if(mode === "worker" && worker){
      // Transfer the buffer instead of copying it: the renderer keeps nothing
      // (a slice is only needed when the view doesn't own its whole buffer).
      const exact = (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength) ? u8 : u8.slice();
      worker.postMessage({ type:"open", docId: id, bytes: exact.buffer }, [exact.buffer]);
    }else{
      openMain(u8, id);
    }
  }
  function engineClose(id){
    if(mode === "worker" && worker) worker.postMessage({ type:"close", key: id });
    else closeMain(id);
  }

  let openT0 = 0, ipcOpening = false;   // ipcOpening: the bar already runs, main is reading the file
  function activeTab(){ return tabs.find(t => t.id === activeId) || null; }

  function handleOpened(id, pageCount, sizes){
    const p = pendings.get(id);
    if(!p){ engineClose(id); return; }                 // its tab was closed while it opened
    if(!pageCount){ handleOpenFailed(id, "no pages"); return; }
    pendings.delete(id);
    console.info(`ViewPDF: documento aperto, ${pageCount} pagine (${mode}) in ${Math.round(performance.now() - openT0)}ms`);
    if(p.tabId){                                       // a tab reloaded after an engine restart
      const t = tabs.find(x => x.id === p.tabId);
      if(!t){ engineClose(id); return; }
      t.pageCount = pageCount; t.sizes = sizes; t.loaded = true;
      if(t.id === activeId) showTab(t, true);
      return;
    }
    const t = { id, label: p.label, source: p.source, key: sourceKey(p.source), pageCount, sizes, view: null, loaded: true, pieces: p.pieces || null };
    tabs.push(t);
    // several files opened together: the last one asked for is the one shown
    // (the first one goes on screen at once only if nothing else is coming)
    if(id === latestOpen || (!activeId && !pendings.has(latestOpen))){ saveView(); showTab(t, true); showHud(); }
    else renderTabs();
  }

  // Lays out a tab's pages. With a saved view, zoom and position come back as they were.
  function showTab(t, withProgress){
    activeId = t.id;
    if(!t.loaded){ destroyPages(); renderTabs(); reopenTab(t); return; }
    bumpGen();                                         // the renders of the tab we leave are stale
    const pageCount = t.pageCount, sizes = t.sizes;
    // Every page arrives with its real size, so the fit and the scrollbar are right
    // from the first frame; a page whose size could not be read uses the first one's.
    const sw = (i) => (sizes && sizes[2 * i] > 0 && sizes[2 * i + 1] > 0) ? sizes[2 * i] : 0;
    estW = sw(0) || 595; estH = sw(0) ? sizes[1] : 842;
    maxW0 = estW;
    for(let i = 1; i < pageCount; i++){ const w = sw(i); if(w > maxW0) maxW0 = w; }
    if(withProgress) prog.opened();
    destroyPages();
    pages = [];
    for(let i = 0; i < pageCount; i++){
      const w = sw(i);
      pages.push({ idx:i, w0: w || estW, h0: w ? sizes[2 * i + 1] : estH, measured: !!w, div:null, canvas:null, ctx2d:null, attached:false, ph:null, renderedScale:0, requestedScale:0, full:false, requestedFull:false, cid:0, win:null, winReq:null });
    }
    document.title = t.label ? t.label + " · ViewPDF" : "ViewPDF";
    empty.classList.add("hide");
    renderTabs();
    buildPages(t.view, withProgress);   // chunked: streams page slots in, keeps UI responsive
  }

  function saveView(){
    const t = activeTab();
    if(!t || !hasDoc || !builtCount) return;
    t.view = { scale, fitMode, anchor: anchorAt(viewer.clientWidth / 2, 0) };
  }
  function switchTab(id){
    const t = tabs.find(x => x.id === id);
    if(!t || id === activeId) return;
    saveView();
    showTab(t, false);
    showHud();
  }
  function cycleTab(dir){
    if(tabs.length < 2) return;
    const i = tabs.findIndex(t => t.id === activeId);
    switchTab(tabs[(i + dir + tabs.length) % tabs.length].id);
  }
  function reopenTab(t){
    t.loaded = false;
    if(t.pieces){ releasePieces(t.pieces); t.pieces = null; }   // read whole: the safe way after a restart
    readSource(t).then(b => {
      if(!tabs.includes(t)) return;
      if(!b){
        closeTab(t.id);
        showToast(`Non riesco a rileggere «${t.label}»: il file è stato spostato o cancellato.`, true);
        return;
      }
      pendings.set(t.id, { label: t.label, source: t.source, tabId: t.id });
      engineOpen(t.id, b);
    });
  }
  function closeTab(id){
    const i = tabs.findIndex(t => t.id === id);
    if(i < 0) return;
    releasePieces(tabs[i].pieces);
    tabs.splice(i, 1);
    engineClose(id);
    for(const [k, p] of pendings) if(p.tabId === id) pendings.delete(k);
    if(id === activeId){
      activeId = 0;
      if(tabs.length) showTab(tabs[Math.min(i, tabs.length - 1)], false);
      else goEmpty();
    }else renderTabs();
  }
  function goEmpty(){
    destroyPages();
    activeId = 0;
    hasDoc = false; enable(false);
    document.body.classList.remove("has-doc");
    document.title = "ViewPDF";
    pageChip.textContent = "";
    empty.classList.remove("hide");
    renderTabs();
    showHud();
  }

  // The tab strip lives in the glass bar: name, close button, the open one marked.
  const CLOSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  function renderTabs(){
    const els = tabs.map(t => {
      const el = document.createElement("div");
      const on = t.id === activeId;
      el.className = "tab"; el.dataset.id = t.id;
      el.setAttribute("role", "tab");
      el.setAttribute("aria-selected", on ? "true" : "false");
      el.tabIndex = on ? 0 : -1;
      el.title = t.label;
      const n = document.createElement("span");
      n.className = "tab-name"; n.textContent = t.label || "Documento";
      const x = document.createElement("button");
      x.type = "button"; x.className = "tab-close"; x.tabIndex = -1;
      x.setAttribute("aria-label", "Chiudi " + (t.label || "il documento"));
      x.title = "Chiudi (Ctrl W)";
      x.innerHTML = CLOSE_SVG;
      el.append(n, x);
      return el;
    });
    tabsEl.replaceChildren(...els);
    requestAnimationFrame(revealActiveTab);   // after the bar has its final layout (the first tab shows it)
  }
  // More tabs than room: the strip scrolls, and the open tab is always in sight.
  function revealActiveTab(){
    const a = tabsEl.querySelector('[aria-selected="true"]');
    if(!a) return;
    const s = tabsEl.getBoundingClientRect(), r = a.getBoundingClientRect();
    if(r.left < s.left) tabsEl.scrollLeft -= s.left - r.left + 28;
    else if(r.right > s.right) tabsEl.scrollLeft += r.right - s.right + 28;
    markTabEdges();
  }
  function markTabEdges(){
    const max = tabsEl.scrollWidth - tabsEl.clientWidth;
    tabsEl.classList.toggle("more-l", max > 1 && tabsEl.scrollLeft > 1);
    tabsEl.classList.toggle("more-r", max > 1 && tabsEl.scrollLeft < max - 1);
  }
  tabsEl.addEventListener("scroll", markTabEdges, { passive: true });
  window.addEventListener("resize", revealActiveTab);
  // the mouse wheel scrolls the strip sideways
  tabsEl.addEventListener("wheel", e => {
    if(tabsEl.scrollWidth <= tabsEl.clientWidth || e.ctrlKey) return;
    e.preventDefault();
    tabsEl.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  }, { passive: false });
  tabsEl.addEventListener("click", e => {
    const tab = e.target.closest(".tab");
    if(!tab) return;
    const id = +tab.dataset.id;
    if(e.target.closest(".tab-close")) closeTab(id); else switchTab(id);
    if(hasDoc && !keyboardNav) viewer.focus({ preventScroll: true });
  });
  // middle click closes, as in a browser
  tabsEl.addEventListener("mousedown", e => { if(e.button === 1) e.preventDefault(); });
  tabsEl.addEventListener("auxclick", e => {
    const tab = e.target.closest(".tab");
    if(e.button === 1 && tab){ e.preventDefault(); closeTab(+tab.dataset.id); }
  });
  tabsEl.addEventListener("keydown", e => {
    const tab = e.target.closest(".tab");
    if(!tab) return;
    if(e.key === "ArrowRight" || e.key === "ArrowLeft"){
      e.preventDefault(); cycleTab(e.key === "ArrowRight" ? 1 : -1);
      const a = tabsEl.querySelector('[aria-selected="true"]'); if(a) a.focus();
    }else if(e.key === "Delete"){ e.preventDefault(); closeTab(+tab.dataset.id); }
  });

  // The tabs already open stay as they are: say what went wrong and how to recover.
  function handleOpenFailed(id, message){
    const p = pendings.get(id);
    if(p && p.pieces && /^PEZZI:/.test(String(message))){
      // reading piece by piece did not work for this file: read it whole, as before
      console.warn("Lettura a pezzi non riuscita, apro il file intero:", message);
      releasePieces(p.pieces); p.pieces = null;
      engineClose(id);
      readSource(p).then(b => {
        if(pendings.get(id) !== p) return;
        if(b) engineOpen(id, b); else handleOpenFailed(id, "File not found or could not be opened");
      });
      return;
    }
    if(p) releasePieces(p.pieces);
    pendings.delete(id);
    engineClose(id);
    console.error("open failed:", message);
    const label = p ? p.label : "";
    const name = label ? "«" + label + "»" : "Il file";
    let text = name + " non si apre. Prova ad aprirne un'altra copia.";
    if(/password/i.test(message)) text = name + " è protetto da password: ViewPDF non apre ancora questi file. Apri una copia senza password.";
    else if(/format|corrupt/i.test(message)) text = name + " non è un PDF valido o è danneggiato. Prova ad aprirne un'altra copia.";
    else if(/no pages/i.test(message)) text = name + " non contiene pagine.";
    else if(/security/i.test(message)) text = name + " usa una protezione che ViewPDF non supporta. Apri una copia senza protezione.";
    prog.fail();
    if(p && p.tabId) closeTab(p.tabId);                // a tab that could not be reloaded goes away
    if(!tabs.length) goEmpty();
    else if(!activeId) showTab(tabs[tabs.length - 1], true);   // the file asked last failed: show one that opened
    showHud();
    showToast(text, true);
  }

  function destroyPages(){
    if(io){ io.disconnect(); io = null; }
    if(mode === "worker" && worker) worker.postMessage({ type:"reset" });
    buildToken++;
    live.clear();
    visibleSet.clear();
    pages = [];
    builtCount = 0;
    pagesEl.innerHTML = "";
  }

  // ---------- layout ----------
  function pageDims(p){ return { w: Math.round((p.w0 || estW) * scale), h: Math.round((p.h0 || estH) * scale) }; }
  function sizePage(p){
    if(!p.div) return;
    const d = pageDims(p);
    p.div.style.width = d.w + "px"; p.div.style.height = d.h + "px";
    if(p.canvas && p.renderedScale){
      const f = scale / p.renderedScale;
      p.canvas.style.transform = (Math.abs(f - 1) < 0.001) ? "none" : "scale(" + f + ")";
    }
    if(p.win && p.win.el){
      const f = scale / p.win.scale;
      p.win.el.style.transform = `translate(${p.win.wx * f}px, ${p.win.wy * f}px) scale(${f})`;
    }
  }
  function sizeAll(){ pages.forEach(sizePage); }

  function buildPages(view, withProgress){
    io = new IntersectionObserver(onIntersect, { root: viewer, rootMargin: "400px 0px" });
    const myToken = ++buildToken;
    const CHUNK = 100;
    let i = 0, firstChunk = true;
    function step(){
      if(myToken !== buildToken) return;               // a newer document started
      const frag = document.createDocumentFragment();
      // with a saved position the first chunk reaches its page, so it can be restored at once
      const first = firstChunk && view && view.anchor ? Math.max(CHUNK, view.anchor.i + 1) : CHUNK;
      const start = i, end = Math.min(i + first, pages.length);
      for(; i < end; i++){
        const p = pages[i];
        const div = document.createElement("div");
        div.className = "page"; div.dataset.idx = p.idx;
        const ph = document.createElement("div");
        ph.className = "ph"; ph.textContent = (p.idx + 1);
        div.appendChild(ph);
        p.div = div; p.ph = ph; p.canvas = null; p.ctx2d = null; p.attached = false; p.renderedScale = 0; p.requestedScale = 0; p.full = false; p.requestedFull = false; p.cid = 0; p.win = null; p.winReq = null;
        const d = pageDims(p);
        div.style.width = d.w + "px"; div.style.height = d.h + "px";
        frag.appendChild(div);
      }
      pagesEl.appendChild(frag);
      builtCount = i;
      for(let k = start; k < end; k++) io.observe(pages[k].div);
      if(withProgress) prog.build(pages.length ? i / pages.length : 1);

      if(firstChunk){
        firstChunk = false;
        hasDoc = true; enable(true);
        document.body.classList.add("has-doc");
        viewer.scrollTop = 0; viewer.scrollLeft = 0;
        setKeyboardNav(false);
        viewer.focus({ preventScroll: true });   // PgDn, arrows and Space scroll straight away
        if(view && !view.fitMode){
          scale = Math.min(MAXZ, Math.max(minScale(), view.scale)); fitMode = false;
          sizeAll(); syncZoom();
        }else applyFit(false);     // fit + size built pages
        if(view) restoreAnchor(view.anchor);
        updatePageChip();
        showHud();
        renderVisible();     // show the first page(s) immediately
        scheduleIdle();      // refine + prefetch once visible
      }
      if(i < pages.length) requestAnimationFrame(step);
      else if(withProgress) prog.done();
    }
    step();   // first chunk right now: waiting for a frame cost ~300ms at window startup
  }

  function onIntersect(entries){
    for(const e of entries){
      const idx = +e.target.dataset.idx;
      if(e.isIntersecting){ visibleSet.add(idx); if(pages[idx]) renderPage(idx, false, 0); }
      else visibleSet.delete(idx);
    }
  }
  // Binary search the first page near the viewport instead of measuring every
  // page: O(log n + visibili) invece di O(n) letture di layout per rerender.
  function renderVisible(){
    const n = builtCount;
    if(!n) return;
    const top = viewer.scrollTop - 400, bottom = viewer.scrollTop + viewer.clientHeight + 400;
    let lo = 0, hi = n - 1, first = n;
    while(lo <= hi){
      const mid = (lo + hi) >> 1, d = pages[mid].div;
      if(d.offsetTop + d.offsetHeight >= top){ first = mid; hi = mid - 1; }
      else lo = mid + 1;
    }
    const near = [];
    for(let i = first; i < n; i++){
      const d = pages[i].div;
      if(d.offsetTop > bottom) break;
      near.push(i);
    }
    // the worker serves the latest request first: ask for the page at the centre last
    const mid = viewer.scrollTop + viewer.clientHeight / 2;
    const dist = (i) => { const d = pages[i].div; return Math.abs(d.offsetTop + d.offsetHeight / 2 - mid); };
    near.sort((a, b) => dist(b) - dist(a));
    for(const i of near) renderPage(i, false, 0);
  }

  // ---------- request a render (progressive: quick 1x first, then full QUALITY) ----------
  // prio: 0 = on screen now, 1 = sharpen what is on screen, 2 = prefetch
  function renderPage(i, full, prio){
    const p = pages[i];
    if(!p || !hasDoc || !p.div) return;
    prio = prio | 0;
    const target = scale;
    const cssW = Math.round((p.w0 || estW) * target), cssH = Math.round((p.h0 || estH) * target);
    // Beyond the full-page budget switch to windowed mode: render only the part
    // of the page around the viewport, at full quality, with RAM bounded by the
    // viewport instead of the page (a whole A4 at 600% would be ~18MP ≈ 72MB).
    const osWant = Math.max(DPR, QUALITY);
    if(mode === "worker" && worker && cssW * osWant * cssH * osWant > MAXPIX * 1.2){
      if(!tiledActive) console.info(`ViewPDF: rendering a finestra attivo (zoom ${Math.round(target * 100)}%)`);
      tiledActive = true;
      renderWindowed(p, target, cssW, cssH);
      return;
    }
    full = !!full;
    if(p.renderedScale === target && p.canvas && (p.full || !full)) return;   // already good enough
    if(p.requestedScale === target && (p.requestedFull || !full)) return;     // request in flight covers the need
    const cap = (v) => { if(cssW * v * cssH * v > MAXPIX) v = Math.sqrt(MAXPIX / (cssW * cssH)); return Math.max(v, 1); };
    const osQ = cap(Math.max(DPR, 1)), osF = cap(Math.max(DPR, QUALITY));
    // On HiDPI (DPR ≥ QUALITY) the quick pass already renders at full resolution:
    // mark it full so the idle refine doesn't redraw an identical bitmap.
    if(!full && osQ >= osF - 0.001) full = true;
    const os = full ? osF : osQ;
    p.requestedScale = target; p.requestedFull = full;
    ensureCanvas(p);
    if(mode === "worker" && worker) worker.postMessage({ type:"render", key: activeId, cid:p.cid, index:i, gen, scale:target, rscale:target * os, full, prio });
    else renderMain(i, target, target * os, gen, full);
  }

  // ---------- windowed (tiled) rendering at high zoom ----------
  // One viewport-sized canvas per page, repositioned/re-rendered as you pan.
  // The previous full-page canvas (lower zoom) stays underneath as a backdrop.
  function winCovers(w, target, x0, y0, x1, y1){
    return !!w && w.scale === target && w.wx <= x0 && w.wy <= y0 && w.wx + w.ww >= x1 && w.wy + w.wh >= y1;
  }
  function discardWin(w){
    if(!w) return;
    if(worker){ try{ worker.postMessage({ type:"detach", cid: w.cid }); }catch(_){} }
    if(w.el) w.el.remove();
  }
  function renderWindowed(p, target, cssW, cssH){
    const d = p.div;
    const pl = d.offsetLeft, pt = d.offsetTop;
    const sl = viewer.scrollLeft, st = viewer.scrollTop;
    const vw = viewer.clientWidth, vh = viewer.clientHeight;
    // window: viewport ∩ page, expanded by WIN_MARGIN
    const wx = Math.max(0, Math.floor(sl - WIN_MARGIN - pl)), wy = Math.max(0, Math.floor(st - WIN_MARGIN - pt));
    const wx1 = Math.min(cssW, Math.ceil(sl + vw + WIN_MARGIN - pl)), wy1 = Math.min(cssH, Math.ceil(st + vh + WIN_MARGIN - pt));
    const ww = wx1 - wx, wh = wy1 - wy;
    if(ww <= 0 || wh <= 0) return;                       // page not actually near the viewport
    // needed area (viewport + guard): skip if the shown or pending window covers it
    const nx0 = Math.max(0, sl - WIN_GUARD - pl), ny0 = Math.max(0, st - WIN_GUARD - pt);
    const nx1 = Math.min(cssW, sl + vw + WIN_GUARD - pl), ny1 = Math.min(cssH, st + vh + WIN_GUARD - pt);
    if(winCovers(p.win, target, nx0, ny0, nx1, ny1) || winCovers(p.winReq, target, nx0, ny0, nx1, ny1)) return;
    let os = Math.max(DPR, QUALITY);
    if(ww * os * wh * os > WINPIX) os = Math.max(1, Math.sqrt(WINPIX / (ww * wh)));
    const c = document.createElement("canvas");
    c.style.position = "absolute"; c.style.left = "0"; c.style.top = "0"; c.style.transformOrigin = "0 0";
    c.style.width = ww + "px"; c.style.height = wh + "px";
    c.style.transform = `translate(${wx}px, ${wy}px)`;
    let off;
    try{ off = c.transferControlToOffscreen(); }catch(_){ return; }
    const cid = ++cidSeq;
    worker.postMessage({ type:"attach", cid, off }, [off]);
    if(p.winReq) discardWin(p.winReq);                   // supersede the in-flight one
    p.winReq = { cid, el:c, wx, wy, ww, wh, scale: target };
    live.add(p.idx);
    worker.postMessage({ type:"render", key: activeId, cid, index: p.idx, gen, scale: target, prio: 0, tile:{
      sx: Math.round(wx * os), sy: Math.round(wy * os),
      sw: Math.max(1, Math.round(ww * os)), sh: Math.max(1, Math.round(wh * os)),
      pw: Math.max(1, Math.round(cssW * os)), ph: Math.max(1, Math.round(cssH * os)), os
    }});
  }
  function onWinDrawn(p, cid, g){
    const req = p.winReq;
    if(!req || req.cid !== cid){ if(worker){ try{ worker.postMessage({ type:"detach", cid }); }catch(_){} } return; }
    p.winReq = null;
    if(g !== gen || req.scale !== scale){ discardWin(req); return; }   // stale: a newer zoom is on its way
    p.div.appendChild(req.el);                            // shown only once drawn: no blank flash
    if(p.win) discardWin(p.win);
    p.win = req;
    everRendered = true;
    live.add(p.idx);
    if(p.ph){ p.ph.remove(); p.ph = null; }
  }

  // creates the page's canvas; in worker mode hands the drawing surface to the worker (OffscreenCanvas)
  function ensureCanvas(p){
    if(p.canvas) return;
    const c = document.createElement("canvas");
    c.style.position = "absolute"; c.style.top = "0"; c.style.left = "0"; c.style.transformOrigin = "0 0";
    c.style.width = Math.round((p.w0 || estW) * scale) + "px";
    c.style.height = Math.round((p.h0 || estH) * scale) + "px";
    p.div.appendChild(c); p.canvas = c;
    live.add(p.idx);
    if(mode === "worker" && worker && canOffscreen){
      try{
        const off = c.transferControlToOffscreen();
        p.cid = ++cidSeq;
        worker.postMessage({ type:"attach", cid:p.cid, off }, [off]);
        p.attached = true;
      }catch(_){ p.ctx2d = c.getContext("2d", { alpha: false }); }
    }else{
      p.ctx2d = c.getContext("2d", { alpha: false });
    }
  }

  // ---------- a page finished drawing (no pixels cross threads in worker mode) ----------
  function onDrawn(index, g, sc, full, ow, oh, cid){
    const p = pages[index];
    if(!p) return;
    if(g !== gen) return;
    // the ack of a surface that has since been freed or replaced says nothing about the current one
    if(!p.canvas || (cid !== undefined && cid !== p.cid)) return;
    if(sc !== scale){ p.requestedScale = 0; p.requestedFull = false; return; }
    if(!everRendered) console.info(`ViewPDF: prima pagina disegnata in ${Math.round(performance.now() - openT0)}ms`);
    everRendered = true;
    if(!p.measured && ow){
      p.w0 = ow; p.h0 = oh; p.measured = true; sizePage(p);
      if(ow > maxW0 + 0.5){ maxW0 = ow; refitForWidth(); }   // a wider page appeared (e.g. landscape) → refit
    }
    const cssW = Math.round((p.w0 || estW) * sc), cssH = Math.round((p.h0 || estH) * sc);
    if(p.canvas){
      p.canvas.style.width = cssW + "px"; p.canvas.style.height = cssH + "px";
      p.canvas.style.transform = "none";
    }
    p.renderedScale = sc; p.full = full; p.requestedScale = 0; p.requestedFull = false;
    live.add(index);
    if(p.ph){ p.ph.remove(); p.ph = null; }
    // back below the full-page budget (zoom out): the fresh full render replaces
    // any leftover window canvas from tiled mode
    if(p.win){ discardWin(p.win); p.win = null; }
    if(p.winReq){ discardWin(p.winReq); p.winReq = null; }
  }

  // ---------- free canvases far from the viewport (keep RAM bounded) ----------
  function freeCanvas(p){
    if(p.canvas){
      if(p.attached && mode === "worker" && worker){ try{ worker.postMessage({ type:"detach", cid:p.cid }); }catch(_){} }
      p.canvas.remove(); p.canvas = null;
    }
    if(p.win){ discardWin(p.win); p.win = null; }
    if(p.winReq){ discardWin(p.winReq); p.winReq = null; }
    p.ctx2d = null; p.attached = false; p.cid = 0;
    p.renderedScale = 0; p.requestedScale = 0; p.full = false; p.requestedFull = false;
    if(!p.ph){
      const ph = document.createElement("div");
      ph.className = "ph"; ph.textContent = (p.idx + 1);
      p.div.appendChild(ph); p.ph = ph;
    }
  }
  function recycle(){
    if(!live.size) return;
    const vr = viewer.getBoundingClientRect();
    const keep = Math.max(vr.height * KEEP_SCREENS, 1000);   // > render margin (400px) => no thrash
    for(const idx of [...live]){
      const p = pages[idx];
      if(!p || (!p.canvas && !p.win && !p.winReq)){ live.delete(idx); continue; }
      const r = p.div.getBoundingClientRect();
      if(r.bottom < vr.top - keep || r.top > vr.bottom + keep){
        freeCanvas(p);
        live.delete(idx);
      }
    }
  }

  function scheduleRerender(){ clearTimeout(rerenderTimer); rerenderTimer = setTimeout(() => { renderVisible(); recycle(); scheduleIdle(); }, 120); }

  // ---------- idle work: sharpen visible pages to full quality, then prefetch ahead ----------
  function refineVisible(){
    if(!hasDoc) return;
    for(const i of visibleSet){
      const p = pages[i];
      if(p && p.renderedScale === scale && p.canvas && !p.full) renderPage(i, true, 1);
    }
  }
  function prefetch(){
    if(!hasDoc || visibleSet.size === 0) return;
    let lo = Infinity, hi = -Infinity;
    for(const i of visibleSet){ if(i < lo) lo = i; if(i > hi) hi = i; }
    const vr = viewer.getBoundingClientRect();
    const keep = Math.max(vr.height * KEEP_SCREENS, 1000);   // stay inside the recycle window
    let budget = 2;                                          // cap work per idle slice (low CPU/RAM)
    const stepIdx = scrollDir >= 0 ? 1 : -1;
    let i = (scrollDir >= 0 ? hi : lo) + stepIdx;
    while(budget > 0 && i >= 0 && i < pages.length){
      const p = pages[i];
      if(!p || !p.div) break;
      const r = p.div.getBoundingClientRect();
      if(r.top > vr.bottom + keep || r.bottom < vr.top - keep) break;   // past the keep window
      if(!(p.renderedScale === scale && p.canvas) && p.requestedScale !== scale){ renderPage(i, false, 2); budget--; }
      i += stepIdx;
    }
  }
  function scheduleIdle(){
    if(idleHandle) cancelIdle(idleHandle);
    idleHandle = requestIdle(() => { idleHandle = null; refineVisible(); prefetch(); });
  }

  // ---------- zoom ----------
  function bumpGen(){
    gen++;
    tiledActive = false;   // re-decided at the new scale by the next renderPage
    for(const p of pages){ p.requestedScale = 0; p.requestedFull = false; }
    if(mode === "worker" && worker) worker.postMessage({ type:"gen", gen });
  }
  function fitTarget(){ return Math.min(MAXZ, Math.max(0.01, fitScale())); }
  function minScale(){ return Math.min(MINZ, fitTarget()); }
  function fitScale(){
    const cs = getComputedStyle(pagesEl);
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    return (viewer.clientWidth - pad - 1) / (maxW0 || estW);   // -1: page sizes are rounded to whole px
  }
  // The point of the document at viewport offset (px, py), as page + fraction inside
  // the page. Scaling the scroll offsets instead drifts: the gaps between pages do
  // not scale, so at page 250 one zoom step moved the reading point by a third of a page.
  function anchorAt(px, py){
    const n = builtCount;
    if(!n) return null;
    const y = viewer.scrollTop + py;
    let lo = 0, hi = n - 1, i = n - 1;
    while(lo <= hi){
      const m = (lo + hi) >> 1, d = pages[m].div;
      if(d.offsetTop + d.offsetHeight >= y){ i = m; hi = m - 1; } else lo = m + 1;
    }
    const d = pages[i].div;
    return { i, px, py, fx: (viewer.scrollLeft + px - d.offsetLeft) / (d.offsetWidth || 1), fy: (y - d.offsetTop) / (d.offsetHeight || 1) };
  }
  function restoreAnchor(a){
    const p = a && pages[a.i];
    if(!p || !p.div) return;
    viewer.scrollLeft = p.div.offsetLeft + a.fx * p.div.offsetWidth - a.px;
    viewer.scrollTop  = p.div.offsetTop + a.fy * p.div.offsetHeight - a.py;
  }

  function refitForWidth(){
    if(!fitMode) return;
    const next = fitTarget();
    if(Math.abs(next - scale) < 0.005) return;
    const a = anchorAt(viewer.clientWidth / 2, 0);
    scale = next; bumpGen(); sizeAll();
    restoreAnchor(a);
    syncZoom();
    scheduleRerender();
  }

  function setScale(next, cx, cy){
    if(!hasDoc) return;
    next = Math.min(MAXZ, Math.max(minScale(), next));
    if(next === scale) return;
    const rect = viewer.getBoundingClientRect();
    if(cx == null) cx = rect.left + rect.width / 2;
    if(cy == null) cy = rect.top + rect.height / 2;
    const a = anchorAt(cx - rect.left, cy - rect.top);
    scale = next; fitMode = false;
    bumpGen();
    sizeAll();
    restoreAnchor(a);
    syncZoom();
    showHud();               // the new value must be visible
    updatePageChip();
    scheduleRerender();
  }
  function zoomStep(dir, cx, cy){ setScale(scale * (dir > 0 ? STEP : 1 / STEP), cx, cy); }

  // Fit to width without losing the place: the line at the top of the window stays
  // at the top (also when the window is resized or maximised).
  function applyFit(rerender){
    if(!pages.length) return;
    const a = rerender !== false ? anchorAt(viewer.clientWidth / 2, 0) : null;
    const next = fitTarget();
    const changed = next !== scale;
    scale = next; fitMode = true;
    if(changed) bumpGen();
    sizeAll();
    restoreAnchor(a);
    syncZoom();
    if(rerender !== false){ showHud(); updatePageChip(); scheduleRerender(); }
  }

  // ---------- controls ----------
  btnIn .addEventListener("click", () => zoomStep(1));
  btnOut.addEventListener("click", () => zoomStep(-1));
  btnFit.addEventListener("click", () => applyFit(true));
  zoomVal.addEventListener("click", () => applyFit(true));

  document.getElementById("openBtn").addEventListener("click", () => api.openDialog && api.openDialog());
  // Otherwise PgDn stops scrolling and Space presses the same button again.
  document.addEventListener("click", e => {
    if(hasDoc && !keyboardNav && e.target.closest && e.target.closest("button")) viewer.focus({ preventScroll: true });
  });
  const emptyOpen = document.getElementById("emptyOpen");
  if(emptyOpen) emptyOpen.addEventListener("click", () => api.openDialog && api.openDialog());
  window.addEventListener("keydown", e => {
    if(!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if(k === "o"){ e.preventDefault(); api.openDialog && api.openDialog(); }
    else if(k === "=" || k === "+"){ e.preventDefault(); zoomStep(1); }
    else if(k === "-"){ e.preventDefault(); zoomStep(-1); }
    else if(k === "0"){ e.preventDefault(); applyFit(true); }
    else if(e.key === "Tab"){ e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); }
    else if(/^[1-9]$/.test(e.key)){
      e.preventDefault();
      const t = e.key === "9" ? tabs[tabs.length - 1] : tabs[+e.key - 1];   // Ctrl+9 = last tab, as in browsers
      if(t) switchTab(t.id);
    }
  });

  viewer.addEventListener("wheel", e => {
    if(e.ctrlKey || e.metaKey){ e.preventDefault(); setScale(scale * Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY); }
  }, { passive: false });

  const ptrs = new Map(); let pinch = null;
  viewer.addEventListener("pointerdown", e => {
    if(e.pointerType === "mouse") return;
    ptrs.set(e.pointerId, e);
    if(ptrs.size === 2){ const a = [...ptrs.values()]; pinch = { d: dist(a[0], a[1]), s: scale }; }
  });
  viewer.addEventListener("pointermove", e => {
    if(!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, e);
    if(ptrs.size === 2 && pinch){
      e.preventDefault();
      const a = [...ptrs.values()];
      const cx = (a[0].clientX + a[1].clientX) / 2, cy = (a[0].clientY + a[1].clientY) / 2;
      setScale(pinch.s * (dist(a[0], a[1]) / pinch.d), cx, cy);
    }
  }, { passive: false });
  function endPtr(e){ ptrs.delete(e.pointerId); if(ptrs.size < 2) pinch = null; }
  viewer.addEventListener("pointerup", endPtr);
  viewer.addEventListener("pointercancel", endPtr);
  function dist(a, b){ return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }

  viewer.addEventListener("dblclick", e => {
    if(!hasDoc) return;
    if(fitMode) setScale(Math.max(2, fitScale() * 2), e.clientX, e.clientY); else applyFit(true);
  });

  let rsz = null;
  window.addEventListener("resize", () => {
    clearTimeout(rsz);
    rsz = setTimeout(() => { if(fitMode) applyFit(true); else { sizeAll(); scheduleRerender(); } }, 120);
  });

  // Re-render at the right density when the window moves to a monitor with a
  // different scale factor (devicePixelRatio changes don't fire "resize").
  function setHair(){ document.documentElement.style.setProperty("--hair", (1 / (window.devicePixelRatio || 1)) + "px"); }
  setHair();
  (function watchDPR(){
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener("change", () => {
      setHair();
      const next = Math.min(window.devicePixelRatio || 1, 2);
      if(next !== DPR){ DPR = next; bumpGen(); scheduleRerender(); }
      watchDPR();
    }, { once: true });
  })();

  viewer.addEventListener("scroll", () => {
    const st = viewer.scrollTop;
    scrollDir = (st >= lastScrollTop) ? 1 : -1;
    lastScrollTop = st;
    if(scrollTick) return;
    scrollTick = requestAnimationFrame(() => {
      scrollTick = null;
      // in windowed mode panning must re-render the window as it leaves coverage
      if(tiledActive) for(const i of visibleSet) renderPage(i);
      updatePageChip();
      if(hasDoc) wakeChip();
      recycle(); scheduleIdle();
    });
  }, { passive: true });

  // ---------- drag & drop ----------
  ["dragenter","dragover"].forEach(ev => window.addEventListener(ev, e => { e.preventDefault(); document.body.classList.add("dragging"); }));
  window.addEventListener("dragleave", e => { if(!e.relatedTarget) document.body.classList.remove("dragging"); });
  window.addEventListener("drop", async e => {
    e.preventDefault(); document.body.classList.remove("dragging");
    const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
    const pdfs = files.filter(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    for(const f of pdfs){
      if(f.size > MAX_BYTES){ showToast(`File troppo grande: ${mb(f.size)} MB (massimo ${mb(MAX_BYTES)} MB).`, true); continue; }
      try{
        const buf = await f.arrayBuffer(); loadBytes(buf, f.name, { kind: "file", file: f });
      }catch(_){ showToast(`Non riesco a leggere «${f.name}». Controlla che il file esista ancora.`, true); }
    }
    if(files.length && !pdfs.length){
      showToast(files.length === 1 ? `«${files[0].name}» non è un PDF: ViewPDF apre solo file .pdf.` : "Nessuno di questi file è un PDF: ViewPDF apre solo file .pdf.", true);
    }
  });

  // ---------- current page reading ----------
  const pageChip = document.getElementById("pageChip");
  function updatePageChip(){
    if(!pageChip) return;
    const n = builtCount, total = pages.length;
    if(!n || total < 2){ pageChip.textContent = ""; return; }
    const mid = viewer.scrollTop + viewer.clientHeight / 2;
    let lo = 0, hi = n - 1, cur = n - 1;
    while(lo <= hi){
      const m = (lo + hi) >> 1, d = pages[m].div;
      if(d.offsetTop + d.offsetHeight >= mid){ cur = m; hi = m - 1; } else lo = m + 1;
    }
    const c = document.createElement("b");
    c.textContent = cur + 1;
    c.style.minWidth = String(total).length + "ch";   // fixed cell: the reading doesn't shift while paging
    const b = document.createElement("span");
    b.textContent = "/ " + total;
    pageChip.replaceChildren(c, b);
  }

  // ---------- HUD: the controls retract while you read ----------
  // After HUD_IDLE ms without pointer movement the bar shrinks to a thread of glass.
  // Reading gestures (wheel, PgDn, arrows) never bring it back; moving the pointer,
  // touching the screen or any other key does.
  const HUD_IDLE = 2000, HUD_MOVE = 6;   // px of real movement: a resting hand doesn't count
  const READING_KEYS = new Set(["PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", " "]);
  const barEl = document.getElementById("bar");
  let hudTimer = null, hudOff = false;
  let keyboardNav = false;     // true from a Tab until the next pointer press
  let anchorX = 0, anchorY = 0, movedAt = 0;  // where the current pointer gesture started
  function setKeyboardNav(on){
    keyboardNav = on;
    document.body.classList.toggle("kbd-nav", on);
  }
  function hudMayRetract(){
    const b = document.body.classList;
    return hasDoc && !b.contains("dragging") && !b.contains("hud-hold")
      && !barEl.matches(":hover") && !(keyboardNav && barEl.contains(document.activeElement));
  }
  function armHud(){
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      if(hudMayRetract()){ hudOff = true; document.body.classList.add("hud-off"); }
      else armHud();
    }, HUD_IDLE);
  }
  // While paging with the bar away, only the page reading wakes up.
  let chipTimer = null;
  function wakeChip(){
    document.body.classList.add("chip-awake");
    clearTimeout(chipTimer);
    chipTimer = setTimeout(() => document.body.classList.remove("chip-awake"), 1200);
  }
  function showHud(){
    if(hudOff){ hudOff = false; document.body.classList.remove("hud-off"); }
    armHud();
  }
  window.addEventListener("pointermove", e => {
    if(e.pointerType === "mouse" && hudOff){
      if(e.timeStamp - movedAt > 400){ anchorX = e.clientX; anchorY = e.clientY; }
      movedAt = e.timeStamp;
      if(Math.hypot(e.clientX - anchorX, e.clientY - anchorY) < HUD_MOVE) return;
    }
    showHud();
  }, { passive: true });
  window.addEventListener("pointerdown", e => {
    setKeyboardNav(false);
    if(e.pointerType !== "mouse") showHud();
  }, { passive: true });
  window.addEventListener("keydown", e => {
    if(e.key === "Tab" && !e.ctrlKey) setKeyboardNav(true);
    if(e.key === "Escape"){
      setKeyboardNav(false);
      if(barEl.contains(document.activeElement)) viewer.focus({ preventScroll: true });
    }
    if(e.ctrlKey || e.metaKey || !READING_KEYS.has(e.key)) showHud();
  });
  window.addEventListener("dragenter", showHud);

  // hidden hook for automated checks: adds classes to <body> (hud-hold, dragging, ...)
  if(api.testClass) api.testClass.split(/\s+/).filter(Boolean).forEach(c => document.body.classList.add(c));
  if(api.testClass !== null && api.testClass !== undefined) setTimeout(() => console.info(`ViewPDF test: larghezza contenuto ${viewer.scrollWidth}, finestra ${viewer.clientWidth}`), 4000);

  // hidden hook for automated smoke tests: PDFVIEW_TEST_ZOOM=<scale> zooms in
  // after open and pans around, exercising the windowed-rendering path
  if(api.testZoom){
    const z = parseFloat(api.testZoom);
    if(z > 0) setTimeout(() => {
      setScale(z);
      setTimeout(() => {
        let n = 0;
        const t = setInterval(() => {
          viewer.scrollTop += 260; viewer.scrollLeft += 140;
          if(++n > 12){ clearInterval(t); console.info("ViewPDF: test pan completato"); }
        }, 150);
      }, 1200);
    }, 1500);
  }

  // ---------- from main process ----------
  if(api.onPdfBytes) api.onPdfBytes((name, bytes, filePath) => loadBytes(bytes, name, { kind: "ipc", path: filePath }));
  // Ctrl+W closes the tab; on the last one, the window
  if(api.onCloseTab) api.onCloseTab(() => { const t = activeTab(); if(t) closeTab(t.id); else if(api.closeWindow) api.closeWindow(); });
  if(api.onPdfOpening) api.onPdfOpening(() => { ipcOpening = true; prog.start(); });
  if(api.onPdfError) api.onPdfError(msg => { if(ipcOpening){ ipcOpening = false; prog.fail(); } showToast(msg, true); });

  // ---------- default PDF app ----------
  // Windows reserves the choice for the user: the button opens ViewPDF's page in
  // Settings, and when the window gets focus back the state is read again.
  const defaultText = document.getElementById("defaultText");
  const emptyDefault = document.getElementById("emptyDefault");
  const ASK_TEXT = "Vuoi aprire sempre i PDF con ViewPDF?";
  let settingsOpenedAt = 0, defaultKnown = false, defaultCheckedAt = -1e9;
  async function refreshDefault(){
    if(!api.defaultStatus || defaultKnown) return;
    if(!settingsOpenedAt && performance.now() - defaultCheckedAt < 2000) return;
    defaultCheckedAt = performance.now();
    const st = await api.defaultStatus();
    if(!st.supported){ defaultKnown = true; return; }
    if(st.isDefault) defaultKnown = true;
    emptyDefault.hidden = st.isDefault;
    const wasWaiting = settingsOpenedAt > 0;
    if(st.isDefault){
      document.body.classList.remove("has-prompt");
      settingsOpenedAt = 0;
      if(wasWaiting) showToast("Fatto: ora i PDF si aprono con ViewPDF.");
      return;
    }
    if(wasWaiting && performance.now() - settingsOpenedAt < 1500) return;   // Settings is still opening
    settingsOpenedAt = 0;
    if(wasWaiting || !st.snoozed){
      defaultText.textContent = ASK_TEXT;
      document.body.classList.add("has-prompt");
    }
  }
  function openDefaultSettings(){
    settingsOpenedAt = performance.now();
    defaultText.textContent = "Nelle Impostazioni clicca su .pdf, scegli ViewPDF e conferma.";
    document.body.classList.add("has-prompt");
    api.defaultOpen();
  }
  document.getElementById("defaultSet").addEventListener("click", openDefaultSettings);
  emptyDefault.addEventListener("click", openDefaultSettings);
  document.getElementById("defaultLater").addEventListener("click", () => {
    settingsOpenedAt = 0;
    document.body.classList.remove("has-prompt");
    api.defaultSnooze();
  });
  window.addEventListener("focus", refreshDefault);
  refreshDefault();

  initWorker();
})();
