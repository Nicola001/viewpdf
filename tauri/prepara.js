// Assembles tauri/dist from the page the Electron build uses (built first with
// `npm run build` in the project root), so both versions show the same app.
// Changes made here: the bridge and tauri.css are added, and the CSP moves from the
// <meta> tag to tauri.conf.json, where Tauri adds what its own IPC needs.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const out = path.join(__dirname, "dist");

const need = ["renderer.js", "worker.js", "motore.js", "styles.css", "logo.svg", "icon-192.png", "pdfium.wasm", "viewer.html",
  "fonts/manrope-latin-wght-normal.woff2", "fonts/OFL.txt"];
for(const f of need){
  if(!fs.existsSync(path.join(root, f))) throw new Error(`manca ${f}: esegui prima "npm run build" nella cartella del progetto`);
}
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "fonts"), { recursive: true });
for(const f of need) if(f !== "viewer.html") fs.copyFileSync(path.join(root, f), path.join(out, f));
for(const f of ["bridge.js", "tauri.css"]) fs.copyFileSync(path.join(__dirname, f), path.join(out, f));

let html = fs.readFileSync(path.join(root, "viewer.html"), "utf8");
const once = (re, to, what) => {
  const n = (html.match(new RegExp(re.source, "g")) || []).length;
  if(n !== 1) throw new Error(`viewer.html: ${what} trovato ${n} volte invece di 1`);
  html = html.replace(re, to);
};
once(/<meta http-equiv="Content-Security-Policy"[^>]*>\r?\n/, "", "il CSP");
once(/(<link rel="stylesheet" href="styles.css">)/, '$1\n<link rel="stylesheet" href="tauri.css">', "styles.css");
// bridge.js first of all, before the stylesheets: it starts the render worker, the
// download and compile of pdfium.wasm and the opening of the files given at start, and
// these then go on while the page is laid out (the first layout, fonts included, takes
// WebView2 some 50 ms at a cold start). Everything of the page it touches waits for
// DOMContentLoaded. Manrope is preloaded so it is there for the first layout, which
// otherwise loads the system fallback fonts to lay the text out in the meantime.
once(/(<title>ViewPDF<\/title>)/, '$1\n<script src="bridge.js"></script>\n<link rel="preload" href="fonts/manrope-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>', "il titolo");
fs.writeFileSync(path.join(out, "viewer.html"), html);
console.log("tauri/dist pronto");
