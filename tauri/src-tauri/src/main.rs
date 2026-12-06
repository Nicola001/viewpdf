// ViewPDF on Tauri: what main.js does in the Electron build. The page (renderer.js,
// worker.js, PDFium in WebAssembly) is the same; WebView2 replaces Chromium.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::ipc::Response;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

const MAX_BYTES: u64 = 500 * 1024 * 1024; // hard limit: don't even read bigger files
const SNOOZE_MS: u128 = 30 * 24 * 60 * 60 * 1000; // "Non ora" stays quiet for 30 days
// The names this build registers in Windows. They differ from the Electron build's
// (ViewPDF.File / ViewPDF), so the two can be installed together without one
// removing the other's registration.
const PROGID: &str = "ViewPDFTauri.File";
const REGISTERED_APP: &str = "ViewPDFTauri";

#[derive(Default)]
struct Stato {
    pronta: bool,             // the page listens for documents
    in_attesa: Vec<String>,   // files that arrived before it did
    aperti: HashSet<String>,  // files the page may read: only those this window was given
    pezzi: HashMap<String, (Arc<File>, u64)>, // documents read piece by piece: token -> open file, size
}
struct Condiviso(Mutex<Stato>);

fn chiave(p: &str) -> String {
    std::path::absolute(p).map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_else(|_| p.to_lowercase())
}

fn pdf_da_argv(argv: &[String], cwd: Option<&Path>) -> Vec<String> {
    argv.iter()
        .skip(1)
        .filter(|a| a.to_lowercase().ends_with(".pdf"))
        .map(|a| {
            let p = PathBuf::from(a);
            // a relative path belongs to the process that received it
            let p = if p.is_absolute() { p } else if let Some(c) = cwd { c.join(p) } else { std::path::absolute(&p).unwrap_or(p) };
            p.to_string_lossy().into_owned()
        })
        .collect()
}

// Allows the files and hands them to the page, or keeps them until it is ready.
fn apri(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let stato = app.state::<Condiviso>();
    let mut s = stato.0.lock().unwrap();
    for p in &paths {
        s.aperti.insert(chiave(p));
    }
    if s.pronta {
        drop(s);
        let _ = app.emit("apri", paths);
    } else {
        s.in_attesa.extend(paths);
    }
}

#[tauri::command]
fn pronta(stato: State<Condiviso>, ascolto: Option<bool>, window: WebviewWindow) -> Vec<String> {
    // a page that is ready behind a hidden window (quick start) is put to sleep
    if ascolto == Some(true) && !window.is_visible().unwrap_or(true) {
        parcheggia(&window);
    }
    let mut s = stato.0.lock().unwrap();
    // the page asks twice: at once for the files given at start, then again when its
    // listener for "apri" is in place; only from then on files are sent as events
    if ascolto.unwrap_or(true) {
        s.pronta = true;
    }
    std::mem::take(&mut s.in_attesa)
}

fn illeggibile(path: &str) -> String {
    let nome = Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_owned());
    format!("Non riesco a leggere «{nome}». Controlla che il file esista e non sia aperto altrove.")
}
// Only files this window was given, and not too big. Returns the size.
fn controlla(path: &str, stato: &Condiviso) -> Result<u64, String> {
    if !stato.0.lock().unwrap().aperti.contains(&chiave(path)) {
        return Err(illeggibile(path));
    }
    let len = std::fs::metadata(path).map_err(|_| illeggibile(path))?.len();
    if len > MAX_BYTES {
        let mb = |b: u64| (b as f64 / 1048576.0).round() as u64;
        return Err(format!("File troppo grande: {} MB (massimo {} MB).", mb(len), mb(MAX_BYTES)));
    }
    Ok(len)
}

// The bytes travel as a raw buffer, not JSON. Async: the read must not stop the window.
// It works everywhere, but Tauri's IPC moves about 100 MB/s: the page uses
// leggi_pdf_condiviso first and comes here only when that one is not available.
#[tauri::command]
async fn leggi_pdf(path: String, stato: State<'_, Condiviso>) -> Result<Response, String> {
    controlla(&path, &stato)?;
    std::fs::read(&path).map(Response::new).map_err(|_| illeggibile(&path))
}

// ---------- PDF bytes through WebView2 shared memory ----------
// The file is read straight into memory the page can see (PostSharedBufferToScript):
// 150 MB arrive in a fraction of a second instead of 1.4 s through the IPC.
// The page gets the buffer in a "sharedbufferreceived" event tagged with `id`.
// An error starting with this mark means "use leggi_pdf this time"; two marks mean
// "this WebView2 cannot do it": the page then stops asking.
const RIPIEGO: &str = "§";
const NON_DISPONIBILE: &str = "§§";

mod condiviso {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment12, ICoreWebView2SharedBuffer, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
    };
    use windows_core::{Interface, HSTRING};

    // WebView2 objects belong to the window's thread: they wait here between the steps
    thread_local! {
        static BUFFERS: RefCell<HashMap<u32, ICoreWebView2SharedBuffer>> = RefCell::new(HashMap::new());
    }
    // Window thread: makes the buffer, returns where to write.
    pub fn crea(pw: &tauri::webview::PlatformWebview, id: u32, len: u64) -> Result<usize, String> {
        unsafe {
            let env: ICoreWebView2Environment12 = pw.environment().cast().map_err(|e| e.to_string())?;
            let buf = env.CreateSharedBuffer(len).map_err(|e| e.to_string())?;
            let mut p: *mut u8 = std::ptr::null_mut();
            buf.Buffer(&mut p).map_err(|e| e.to_string())?;
            if p.is_null() {
                let _ = buf.Close();
                return Err("buffer nullo".into());
            }
            BUFFERS.with(|b| b.borrow_mut().insert(id, buf));
            Ok(p as usize)
        }
    }
    // Window thread: hands the filled buffer to the page and lets go of it.
    pub fn invia(pw: &tauri::webview::PlatformWebview, id: u32) -> Result<(), String> {
        let buf = BUFFERS.with(|b| b.borrow_mut().remove(&id)).ok_or("buffer sparito")?;
        unsafe {
            let r = (|| -> windows_core::Result<()> {
                let core: ICoreWebView2_17 = pw.controller().CoreWebView2()?.cast()?;
                let dati = HSTRING::from(format!("{{\"id\":{id}}}"));
                core.PostSharedBufferToScript(&buf, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, &dati)
            })();
            let _ = buf.Close(); // the page keeps its view until it releases it
            r.map_err(|e| e.to_string())
        }
    }
    pub fn butta(id: u32) {
        if let Some(buf) = BUFFERS.with(|b| b.borrow_mut().remove(&id)) {
            unsafe {
                let _ = buf.Close();
            }
        }
    }
}

#[tauri::command]
async fn leggi_pdf_condiviso(path: String, id: u32, window: WebviewWindow, stato: State<'_, Condiviso>) -> Result<(), String> {
    let len = controlla(&path, &stato)?;
    if len == 0 {
        return Err(format!("{RIPIEGO}file vuoto")); // nothing to share: leggi_pdf reports it
    }
    let non_disp = |e: String| format!("{NON_DISPONIBILE}{e}");
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |pw| { let _ = tx.send(condiviso::crea(&pw, id, len)); }).map_err(|e| non_disp(e.to_string()))?;
    let ptr = rx.recv().map_err(|e| non_disp(e.to_string()))?.map_err(non_disp)?;
    // read straight into the shared memory, off the window's thread
    let letto = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::open(&path)?;
        // SAFETY: the buffer is `len` bytes long and stays alive in BUFFERS until invia/butta
        let dest = unsafe { std::slice::from_raw_parts_mut(ptr as *mut u8, len as usize) };
        std::io::Read::read_exact(&mut f, dest)
    })();
    if letto.is_err() {
        let _ = window.with_webview(move |_| condiviso::butta(id));
        return Err(illeggibile(&path));
    }
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |pw| { let _ = tx.send(condiviso::invia(&pw, id)); }).map_err(|e| non_disp(e.to_string()))?;
    rx.recv().map_err(|e| non_disp(e.to_string()))?.map_err(non_disp)
}

// pdfium.wasm for the page at start, through the same shared memory: what the app's own
// addresses answer is read by WebView2 through the window's thread, and those 4 MB held
// every command of the page up for ~40 ms. The page compiles it and hands it to the worker.
#[tauri::command]
async fn motore_condiviso(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    const ID: u32 = 0; // the PDFs read whole count from 1
    let wasm = app.asset_resolver().get("pdfium.wasm".into()).ok_or("pdfium.wasm mancante")?.bytes;
    let len = wasm.len();
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |pw| { let _ = tx.send(condiviso::crea(&pw, ID, len as u64)); }).map_err(|e| e.to_string())?;
    let ptr = rx.recv().map_err(|e| e.to_string())??;
    // SAFETY: the buffer is `len` bytes long and stays alive in BUFFERS until invia
    unsafe { std::ptr::copy_nonoverlapping(wasm.as_ptr(), ptr as *mut u8, len) };
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |pw| { let _ = tx.send(condiviso::invia(&pw, ID)); }).map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

// ---------- PDF read piece by piece ----------
// The render engine asks for the parts of the file it needs (src/pezzi.js) at
// http://vpdf.localhost/<token>, with an HTTP Range: only those bytes are read and
// sent. The file stays open for the life of its tab, shared for reading and deleting
// but not for writing: what PDFium reads can't change under it (Acrobat does the same).
// "aPezzi": false in prefs.json brings back the whole-file reading.

fn gettone() -> String {
    use std::hash::{BuildHasher, Hasher};
    static CONTA: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = CONTA.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let parte = |salt: u64| {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(n ^ salt);
        h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        h.finish()
    };
    format!("{:016x}{:016x}", parte(0x9e37_79b9_7f4a_7c15), parte(0xc2b2_ae3d_27d4_eb4f))
}

#[tauri::command]
fn a_pezzi_attivo(app: AppHandle) -> bool {
    leggi_prefs(&app).get("aPezzi").and_then(|v| v.as_bool()).unwrap_or(true)
}

// Opens the file for reading in pieces. An error starting with RIPIEGO means "read it
// whole this time" (empty file, or another program holds it open for writing).
#[tauri::command]
async fn apri_a_pezzi(path: String, stato: State<'_, Condiviso>) -> Result<serde_json::Value, String> {
    use std::os::windows::fs::OpenOptionsExt;
    let len = controlla(&path, &stato)?;
    if len == 0 {
        return Err(format!("{RIPIEGO}file vuoto"));
    }
    const FILE_SHARE_READ: u32 = 0x1;
    const FILE_SHARE_DELETE: u32 = 0x4;
    let f = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
        .open(&path)
        .map_err(|e| format!("{RIPIEGO}{e}"))?;
    let token = gettone();
    stato.0.lock().unwrap().pezzi.insert(token.clone(), (Arc::new(f), len));
    Ok(serde_json::json!({ "url": format!("http://vpdf.localhost/{token}"), "len": len, "token": token }))
}

#[tauri::command]
fn chiudi_a_pezzi(token: String, stato: State<Condiviso>) {
    stato.0.lock().unwrap().pezzi.remove(&token); // the file is closed with its last reference
}

fn servi_pezzo(app: &AppHandle, req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use std::os::windows::fs::FileExt;
    let risposta = |status: u16, body: Vec<u8>, range: Option<String>| {
        let mut b = tauri::http::Response::builder()
            .status(status)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Headers", "Range")
            .header("Access-Control-Expose-Headers", "Content-Range")
            .header("Cache-Control", "no-store") // the browser keeps no copy: the point is to hold less
            .header("Content-Type", "application/octet-stream");
        if let Some(r) = range {
            b = b.header("Content-Range", r);
        }
        b.body(body).unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
    };
    if req.method() == tauri::http::Method::OPTIONS {
        return risposta(204, Vec::new(), None);
    }
    #[cfg(feature = "prove")]
    if std::env::var("PDFVIEW_TEST_PEZZI_ROTTI").is_ok() {
        return risposta(500, Vec::new(), None); // test: every piece fails, the page must read the file whole
    }
    let token = req.uri().path().trim_start_matches('/').to_owned();
    let voce = app.state::<Condiviso>().0.lock().unwrap().pezzi.get(&token).cloned();
    let Some((file, len)) = voce else { return risposta(404, Vec::new(), None) };
    // "bytes=a-b" (inclusive); none means the whole file
    let (inizio, fine, parziale) = match req.headers().get("range").and_then(|v| v.to_str().ok()) {
        Some(r) => {
            let Some((a, b)) = r.trim().strip_prefix("bytes=").and_then(|x| x.split_once('-')) else {
                return risposta(416, Vec::new(), None);
            };
            let a: u64 = match a.trim().parse() { Ok(v) => v, Err(_) => return risposta(416, Vec::new(), None) };
            let b: u64 = if b.trim().is_empty() { len - 1 } else { match b.trim().parse() { Ok(v) => v, Err(_) => return risposta(416, Vec::new(), None) } };
            (a, b.min(len - 1), true)
        }
        None => (0, len - 1, false),
    };
    if inizio > fine || inizio >= len {
        return risposta(416, Vec::new(), Some(format!("bytes */{len}")));
    }
    let mut buf = vec![0u8; (fine - inizio + 1) as usize];
    let mut letti = 0usize;
    while letti < buf.len() {
        match file.seek_read(&mut buf[letti..], inizio + letti as u64) {
            Ok(0) => return risposta(500, Vec::new(), None), // the file got shorter
            Ok(n) => letti += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return risposta(500, Vec::new(), None),
        }
    }
    if parziale {
        risposta(206, buf, Some(format!("bytes {inizio}-{fine}/{len}")))
    } else {
        risposta(200, buf, None)
    }
}

#[tauri::command]
async fn apri_dialogo(app: AppHandle, window: WebviewWindow) -> Vec<String> {
    let scelti = app.dialog().file().add_filter("PDF", &["pdf"]).set_parent(&window).blocking_pick_files();
    let paths: Vec<String> = scelti
        .unwrap_or_default()
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let stato = app.state::<Condiviso>();
    let mut s = stato.0.lock().unwrap();
    for p in &paths {
        s.aperti.insert(chiave(p));
    }
    paths
}

// ---------- default PDF app ----------
// Windows lets only the user choose a default app. Like a browser, ViewPDF reads the
// current choice and opens its own page in Settings, where the user confirms it.
fn valore(radice: &RegKey, chiave: &str, nome: &str) -> Option<String> {
    radice.open_subkey(chiave).ok()?.get_value::<String, _>(nome).ok()
}
fn progid_pdf() -> Option<String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let base = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\";
    valore(&hkcu, &format!("{base}UserChoiceLatest\\ProgId"), "ProgId").or_else(|| valore(&hkcu, &format!("{base}UserChoice"), "ProgId"))
}
fn prefs_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("prefs.json"))
}
fn leggi_prefs(app: &AppHandle) -> serde_json::Value {
    prefs_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}
fn adesso_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

#[tauri::command]
fn stato_predefinita(app: AppHandle) -> serde_json::Value {
    // test builds answer only when asked to, so the prompt doesn't get in the way
    #[cfg(feature = "prove")]
    let prova = std::env::var("PDFVIEW_TEST_DEFAULT").ok();
    #[cfg(not(feature = "prove"))]
    let prova: Option<String> = None;
    if cfg!(feature = "prove") && prova.is_none() {
        return serde_json::json!({ "supported": false, "isDefault": false, "snoozed": false });
    }
    let is_default = match &prova {
        Some(v) => v == "yes",
        None => progid_pdf().map(|p| p.eq_ignore_ascii_case(PROGID)).unwrap_or(false),
    };
    let snoozed_at = leggi_prefs(&app).get("defaultSnoozedAt").and_then(|v| v.as_u64()).unwrap_or(0) as u128;
    serde_json::json!({ "supported": true, "isDefault": is_default, "snoozed": adesso_ms().saturating_sub(snoozed_at) < SNOOZE_MS })
}

#[tauri::command]
fn apri_predefinite() {
    let registrata = |radice| valore(&RegKey::predef(radice), r"Software\RegisteredApplications", REGISTERED_APP).is_some();
    let param = if registrata(HKEY_LOCAL_MACHINE) {
        format!("?registeredAppMachine={REGISTERED_APP}")
    } else if registrata(HKEY_CURRENT_USER) {
        format!("?registeredAppUser={REGISTERED_APP}")
    } else {
        String::new()
    };
    let _ = std::process::Command::new("explorer.exe").arg(format!("ms-settings:defaultapps{param}")).spawn();
}

#[tauri::command]
fn rimanda_predefinita(app: AppHandle) {
    let mut prefs = leggi_prefs(&app);
    prefs["defaultSnoozedAt"] = serde_json::json!(adesso_ms() as u64);
    if let Some(p) = prefs_path(&app) {
        if let Some(d) = p.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(p, prefs.to_string());
    }
}

// ---------- window ----------
fn tema_scuro() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|k| k.get_value::<u32, _>("AppsUseLightTheme"))
        .map(|v| v == 0)
        .unwrap_or(false)
}
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-gpu";

// the colour under the page while it loads or the window grows
fn fondo(scuro: bool) -> Color {
    if scuro { Color(0x0B, 0x0D, 0x12, 255) } else { Color(0xDD, 0xE3, 0xEC, 255) }
}

fn crea_finestra(app: &AppHandle, visibile: bool) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("viewer.html".into()))
        .title("ViewPDF")
        .visible(visibile) // hidden when started for the quick start (--sfondo)
        .inner_size(1100.0, 800.0)
        .min_inner_size(480.0, 360.0)
        .center() // as Electron does
        .decorations(false)
        .shadow(true)
        .background_color(fondo(tema_scuro()))
        // files dropped on the window reach the page as in a browser
        .disable_drag_drop_handler()
        // only the app's own pages, never a navigation elsewhere
        .on_navigation(|u| u.scheme() == "tauri" || u.host_str() == Some("tauri.localhost"))
        // a viewer saves nothing: WebView2 would otherwise write any download to the
        // Downloads folder without asking
        .on_download(|_, _| false)
        // No GPU: PDFium already draws the pages on the CPU, the GPU process only held
        // copies of them. Measured 05/12/2026 with three PDFs open: 606 -> 355 MB, as
        // smooth when scrolling, at the cost of more CPU while scrolling. Tauri's default
        // flags stay. WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS still overrides all of this.
        .additional_browser_args(BROWSER_ARGS);
    #[cfg(feature = "prove")]
    let builder = {
        let v = |n: &str| std::env::var(n).ok();
        let js = format!(
            "window.__VIEWPDF_TEST__={};",
            serde_json::json!({ "zoom": v("PDFVIEW_TEST_ZOOM"), "cls": v("PDFVIEW_TEST_CLASS") })
        );
        builder
            .initialization_script(js)
            .additional_browser_args(&format!("{BROWSER_ARGS} --remote-debugging-port=9333"))
    };
    let w = builder.build()?;
    if !visibile {
        memoria_bassa(&w, true);
    }
    let w2 = w.clone();
    let ridotta = std::sync::atomic::AtomicBool::new(false);
    w.on_window_event(move |e| match e {
        // quick start on: the window is hidden instead of closed, ready for the next PDF
        WindowEvent::CloseRequested { api, .. } => {
            let acceso = avvio_rapido(w2.app_handle());
            sincronizza_avvio(acceso);
            if acceso {
                api.prevent_close();
                nascondi(&w2);
            }
        }
        WindowEvent::ThemeChanged(t) => {
            let _ = w2.set_background_color(Some(fondo(*t == Theme::Dark)));
        }
        // minimized: WebView2 may give memory back; restored: back to normal
        WindowEvent::Resized(_) => {
            let ora = w2.is_minimized().unwrap_or(false);
            if ridotta.swap(ora, std::sync::atomic::Ordering::Relaxed) != ora {
                memoria_bassa(&w2, ora);
            }
        }
        _ => {}
    });
    Ok(())
}

// ---------- quick start ----------
// The WebView2 start (~380 ms of every opening, before the page even exists) is paid once:
// ViewPDF starts hidden at logon (Run key, "--sfondo") with the page and PDFium ready, and
// closing the window hides it again. A PDF opened from Explorer reaches it through the
// single instance and only the window has to appear. "avvioRapido": false in prefs.json
// turns it off: the next close really closes and the Run key goes away.
#[cfg_attr(feature = "prove", allow(dead_code))]
const VOCE_AVVIO: &str = "ViewPDF Tauri";
const ARG_SFONDO: &str = "--sfondo";

fn avvio_rapido(app: &AppHandle) -> bool {
    leggi_prefs(app).get("avvioRapido").and_then(|v| v.as_bool()).unwrap_or(true)
}

// The Run key follows the switch: written when it is on, removed when it is off. Not in
// the test build, which must never start itself at logon from a build folder.
fn sincronizza_avvio(acceso: bool) {
    #[cfg(not(feature = "prove"))]
    {
        let Ok((run, _)) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run") else { return };
        if acceso {
            if let Ok(exe) = std::env::current_exe() {
                let voce = format!("\"{}\" {ARG_SFONDO}", exe.display());
                if run.get_value::<String, _>(VOCE_AVVIO).ok().as_deref() != Some(voce.as_str()) {
                    let _ = run.set_value(VOCE_AVVIO, &voce);
                }
            }
        } else {
            let _ = run.delete_value(VOCE_AVVIO);
        }
    }
    #[cfg(feature = "prove")]
    let _ = acceso;
}

// Closing with the quick start on: the window goes away at once; the files are let go,
// and the page starts again from empty (so the memory of the closed documents goes back
// too) and waits, with WebView2 asked to keep little memory.
fn nascondi(w: &WebviewWindow) {
    let _ = w.hide();
    {
        let stato = w.app_handle().state::<Condiviso>();
        let mut s = stato.0.lock().unwrap();
        s.pezzi.clear(); // the open files are closed: they can be written again
        s.aperti.clear();
        s.in_attesa.clear();
        s.pronta = false; // the new page asks again
    }
    let _ = w.reload(); // when it is ready again, pronta puts it to sleep (parcheggia)
}

// The hidden page, ready, goes to sleep: WebView2 is told it is not shown, to keep little
// memory, and is suspended (no timers, no drawing). Showing it wakes it up.
fn parcheggia(w: &WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW};
    use webview2_com::TrySuspendCompletedHandler;
    use windows_core::Interface;
    let _ = w.with_webview(|pw| unsafe {
        let c = pw.controller();
        let _ = c.SetIsVisible(false);
        if let Ok(core) = c.CoreWebView2() {
            if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
                let _ = c19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
            }
            if let Ok(c3) = core.cast::<ICoreWebView2_3>() {
                let _ = c3.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(()))));
            }
        }
    });
}

fn mostra(w: &WebviewWindow) {
    // visible again wakes the suspended page up
    let _ = w.with_webview(|pw| unsafe {
        let _ = pw.controller().SetIsVisible(true);
    });
    memoria_bassa(w, false);
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
}

// WebView2's memory target (ICoreWebView2_19): "low" lets it trim its caches while the
// window is not in use. Older WebView2 runtimes don't have it: then nothing happens.
fn memoria_bassa(w: &WebviewWindow, bassa: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let _ = w.with_webview(move |pw| unsafe {
        let livello = if bassa { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
        if let Ok(core) = pw.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_19>()) {
            let _ = core.SetMemoryUsageTargetLevel(livello);
        }
    });
}

fn main() {
    tauri::Builder::default()
        // must come first: a second ViewPDF hands its files to this one and closes
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            // (a second start at logon, "--sfondo", leaves the window as it is)
            if !argv.iter().any(|a| a == ARG_SFONDO) {
                if let Some(w) = app.get_webview_window("main") {
                    mostra(&w);
                }
            }
            apri(app, pdf_da_argv(&argv, Some(Path::new(&cwd))));
        }))
        .plugin(tauri_plugin_dialog::init())
        // the pieces of the PDFs read piece by piece (served off the window's thread)
        .register_asynchronous_uri_scheme_protocol("vpdf", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(servi_pezzo(&app, &req)));
        })
        .manage(Condiviso(Mutex::new(Stato::default())))
        .invoke_handler(tauri::generate_handler![pronta, leggi_pdf, leggi_pdf_condiviso, motore_condiviso, a_pezzi_attivo, apri_a_pezzi, chiudi_a_pezzi, apri_dialogo, stato_predefinita, apri_predefinite, rimanda_predefinita])
        .setup(|app| {
            let h = app.handle().clone();
            let acceso = avvio_rapido(&h);
            sincronizza_avvio(acceso);
            let sfondo = std::env::args().any(|a| a == ARG_SFONDO);
            if sfondo && !acceso {
                std::process::exit(0); // started at logon, but the quick start was turned off
            }
            crea_finestra(&h, !sfondo)?;
            apri(&h, pdf_da_argv(&std::env::args().collect::<Vec<_>>(), None));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("ViewPDF non è riuscito ad avviarsi");
}
