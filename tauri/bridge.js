// ViewPDF on Tauri. The page is the same one the Electron build shows; this file
// stands in for preload.js and for what main.js did in the page's name: it defines
// window.pdfview before renderer.js runs, draws the window buttons, and handles the
// keys Electron's menu used to handle (F11, Esc, Ctrl+W).
(() => {
  "use strict";
  const T = window.__TAURI__;
  const invoke = T.core.invoke;
  const win = T.window.getCurrentWindow();
  const cb = { opening: null, bytes: null, error: null, closeTab: null };

  // ---------- documents from the system ----------
  // Files arrive one after the other, so their tabs keep the order they were given in.
  let chain = Promise.resolve();
  function openPaths(paths){
    if(paths && paths.length) arriving();
    for(const p of paths || []) chain = chain.then(() => openOne(p));
  }
  // While a document is on its way the empty-state card stays hidden (tauri.css), so it
  // doesn't flash up for a moment first; after 3 s it is back if nothing came of it.
  let arrivingTimer = 0;
  function arriving(){
    pageReady.then(() => {
      document.body.classList.add("in-arrivo");
      clearTimeout(arrivingTimer);
      arrivingTimer = setTimeout(() => document.body.classList.remove("in-arrivo"), 3000);
    });
  }
  // The read starts at once, also while the page is still loading (the files given at
  // start); renderer.js hears about it when its callbacks exist.
  const pageReady = new Promise(r => {
    if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", r, { once: true });
    else r();
  });
  async function openOne(p){
    const name = p.split(/[\\/]/).pop();
    const reading = piecesOn().then(on => on ? openPieces(p) : readPdf(p));
    reading.catch(() => {});
    await pageReady;
    try{
      if(cb.opening) cb.opening(name);   // the progress bar starts before the read ends
      const data = await reading;
      if(cb.bytes) cb.bytes(name, data, p);
    }catch(e){
      document.body.classList.remove("in-arrivo");
      if(cb.error) cb.error(String(e));
    }
  }

  // The bytes come through WebView2 shared memory when it can (main.rs reads the file
  // straight into it); otherwise, or if anything goes wrong, through Tauri's IPC.
  const wv = window.chrome && window.chrome.webview;
  let useShared = !!(wv && wv.addEventListener && wv.releaseBuffer);
  let sharedSeq = 0;
  const sharedWaiting = new Map();   // id -> resolve
  if(useShared) wv.addEventListener("sharedbufferreceived", e => {
    const buf = e.getBuffer();
    const id = e.additionalData && e.additionalData.id;
    const done = sharedWaiting.get(id);
    sharedWaiting.delete(id);
    // a copy the page owns: it can be handed to the render worker, and the shared
    // memory goes back at once
    const own = done ? new Uint8Array(buf).slice() : null;
    wv.releaseBuffer(buf);
    if(done) done(own);
  });
  // Piece by piece (main.rs serves the parts the engine asks for): on unless prefs.json
  // says "aPezzi": false. A file that can't be read that way (empty, held open for
  // writing by another program) is read whole; a failure later falls back too (app.js).
  let pieces = null;
  function piecesOn(){
    if(pieces === null) pieces = invoke("a_pezzi_attivo").catch(() => false);
    return pieces;
  }
  async function openPieces(p){
    try{ return { pieces: await invoke("apri_a_pezzi", { path: p }) }; }
    catch(e){
      if(!String(e).startsWith("§")) throw e;   // a real problem with the file
      return readPdf(p);
    }
  }

  async function readPdf(p){
    if(useShared){
      const id = ++sharedSeq;
      const arrived = new Promise(res => sharedWaiting.set(id, res));
      let fallback = false;
      try{ await invoke("leggi_pdf_condiviso", { path: p, id }); }
      catch(e){
        sharedWaiting.delete(id);
        const m = String(e);
        if(!m.startsWith("§")) throw e;                 // a real problem with the file
        if(m.startsWith("§§")) useShared = false;      // this WebView2 can't: stop asking
        fallback = true;
      }
      if(!fallback){
        const got = await Promise.race([arrived, new Promise(res => setTimeout(() => res(null), 15000))]);
        if(got) return got;
        sharedWaiting.delete(id);
        useShared = false;                             // posted but never arrived
      }
    }
    return new Uint8Array(await invoke("leggi_pdf", { path: p }));
  }
  // The files given at start are asked for now, without waiting for the listener of the
  // later ones (its answer is slow while the page is laid out). main.rs keeps queueing
  // until the listener is in place ("ascolto": true): only from then on it sends files
  // as events, so none can get lost in between.
  invoke("pronta", { ascolto: false }).then(openPaths);
  T.event.listen("apri", e => openPaths(e.payload)).then(() => invoke("pronta", { ascolto: true })).then(openPaths);
  piecesOn();

  // ---------- render worker ----------
  // Started here, before renderer.js loads, so it compiles pdfium.wasm while it downloads
  // (and while the rest of the page loads); app.js takes it over with takeWorker(),
  // together with anything it said meanwhile.
  let early = null;
  if(typeof HTMLCanvasElement !== "undefined" && HTMLCanvasElement.prototype.transferControlToOffscreen){
    try{
      const w = new Worker("worker.js");
      const e = { worker: w, messages: [], failed: false };
      w.onmessage = (m) => e.messages.push(m);
      w.onerror = () => { e.failed = true; };
      // pdfium.wasm comes now through WebView2 shared memory (main.rs, motore_condiviso:
      // through the app's own address the 4 MB would hold up every command of the page
      // for ~40 ms) and is compiled off this thread; the worker gets the compiled module.
      // If any of that can't be done, the worker fetches it from the address itself.
      const url = new URL("pdfium.wasm", location.href).href;
      const shared = !useShared ? Promise.reject(new Error("no shared memory")) : new Promise((res, rej) => {
        const t = setTimeout(() => { sharedWaiting.delete(0); rej(new Error("timeout")); }, 5000);
        sharedWaiting.set(0, (b) => { clearTimeout(t); res(b); });
        invoke("motore_condiviso").catch(err => { clearTimeout(t); sharedWaiting.delete(0); rej(err); });
      });
      shared.then(bytes => WebAssembly.compile(bytes))
        .then(module => w.postMessage({ type: "warmup", module }), () => w.postMessage({ type: "warmup", url }));
      early = e;
    }catch(_){ early = null; }
  }

  const test = window.__VIEWPDF_TEST__ || {};
  window.pdfview = {
    openDialog: () => invoke("apri_dialogo").then(openPaths),
    takeWorker: () => { const e = early; early = null; return e; },
    getWasm: () => fetch("pdfium.wasm").then(r => {
      if(!r.ok) throw new Error("pdfium.wasm " + r.status);
      return r.arrayBuffer();
    }),
    rereadPdf: (p) => readPdf(p).catch(() => null),
    closeWindow: () => win.close(),
    onCloseTab: (f) => { cb.closeTab = f; },
    closePieces: (token) => { invoke("chiudi_a_pezzi", { token }).catch(() => {}); },
    defaultStatus: () => invoke("stato_predefinita"),
    defaultOpen: () => invoke("apri_predefinite"),
    defaultSnooze: () => invoke("rimanda_predefinita"),
    testZoom: test.zoom || null,
    testClass: test.cls == null ? null : test.cls,
    onPdfOpening: (f) => { cb.opening = f; },
    onPdfBytes: (f) => { cb.bytes = f; },
    onPdfError: (f) => { cb.error = f; }
  };

  // ---------- keys ----------
  // WebView2 brings browser shortcuts a viewer must not have (reload, print, find,
  // a new window, back and forward). The page's own shortcuts still go through.
  let fullscreen = false;
  async function setFullscreen(on){
    fullscreen = on;
    document.body.classList.toggle("fs", on);
    await win.setFullscreen(on);
  }
  const BLOCK_CTRL = new Set(["r", "p", "f", "g", "u", "j", "h", "s", "n", "t", "l", "d", "e", "k"]);
  window.addEventListener("keydown", e => {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if(k === "F11"){ e.preventDefault(); setFullscreen(!fullscreen); return; }
    if(k === "Escape" && fullscreen){
      e.preventDefault(); e.stopImmediatePropagation();   // as in Electron: Esc only leaves full screen
      setFullscreen(false);
      return;
    }
    if(ctrl && !e.altKey && k.toLowerCase() === "w"){
      e.preventDefault();
      if(cb.closeTab) cb.closeTab();
      return;
    }
    if(k === "F5" || k === "F3" || k === "F7" || k === "BrowserBack" || k === "BrowserForward" ||
       (ctrl && BLOCK_CTRL.has(k.toLowerCase())) || (e.altKey && (k === "ArrowLeft" || k === "ArrowRight" || k === "Home"))){
      e.preventDefault();
    }
  }, true);
  // Electron shows no context menu; WebView2 would show the browser's
  window.addEventListener("contextmenu", e => e.preventDefault());
  // the mouse's side buttons would go back and forward
  window.addEventListener("mouseup", e => { if(e.button === 3 || e.button === 4) e.preventDefault(); });

  // ---------- window frame ----------
  // The window has no system frame: the buttons sit on the same pane of glass that
  // Electron's title bar overlay used, and the empty parts of the top move the window.
  const ICON = { min: "", max: "", restore: "", close: "" };
  function frame(){
    const glass = document.getElementById("winGlass");
    glass.removeAttribute("aria-hidden");
    const box = document.createElement("div");
    box.className = "wc";
    const mk = (cls, label, glyph, act) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = cls; b.tabIndex = -1;
      b.title = label; b.setAttribute("aria-label", label);
      b.textContent = glyph;
      b.addEventListener("click", act);
      box.appendChild(b);
      return b;
    };
    mk("wc-min", "Riduci a icona", ICON.min, () => win.minimize());
    const max = mk("wc-max", "Ingrandisci", ICON.max, () => win.toggleMaximize());
    mk("wc-close", "Chiudi", ICON.close, () => win.close());
    glass.appendChild(box);
    const sync = async () => {
      const m = await win.isMaximized();
      max.textContent = m ? ICON.restore : ICON.max;
      max.title = m ? "Ripristina" : "Ingrandisci";
      max.setAttribute("aria-label", max.title);
      document.body.classList.toggle("maximized", m);
    };
    // full screen can also end outside F11/Esc (Windows, another program): follow it,
    // or the next F11 would only switch off what is already off
    const syncFs = async () => {
      const f = await win.isFullscreen();
      if(f !== fullscreen){ fullscreen = f; document.body.classList.toggle("fs", f); }
    };
    win.onResized(() => { sync(); syncFs(); });
    sync();
    // the taskbar shows the window title: Electron took it from the page, here it is copied
    const title = document.querySelector("title");
    new MutationObserver(() => win.setTitle(document.title || "ViewPDF")).observe(title, { childList: true, characterData: true, subtree: true });
    // what Electron marked -webkit-app-region:drag (buttons and tabs stay clickable)
    for(const sel of ["#dragStrip", "#winGlass", "#bar", "#bar .brand", "#bar .brand img", "#bar .brand span", "#bar .doc-controls", "#bar .sep"]){
      document.querySelectorAll(sel).forEach(el => el.setAttribute("data-tauri-drag-region", ""));
    }
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", frame);
  else frame();
})();
