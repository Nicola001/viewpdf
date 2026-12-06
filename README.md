# ViewPDF (Electron + PDFium)

Visualizzatore PDF veloce e minimale. Il rendering usa **PDFium** (lo stesso motore C++ di
Chrome) compilato in **WebAssembly**, disegnato su canvas dall'app stessa: zoom, adatta e
scroll sono completamente sotto il nostro controllo — niente scatola nera.

## Come funziona
- `src/app.js` è il viewer (render pigro pagina-per-pagina, zoom/fit/scroll/pinch).
- `esbuild` impacchetta app e worker; `pdfium.wasm` è un file separato (copiato dal
  pacchetto in `prebuild`) che il main process legge da disco e passa via IPC:
  bundle piccoli (~280KB), niente base64, un'unica copia del motore.
- `main.js` apre la finestra, gestisce associazione `.pdf` / istanza singola, legge i byte
  del file e li manda al renderer; il drag&drop è letto direttamente nel renderer.

## Prerequisiti
Solo **Node.js** (LTS).

## Sviluppo / prova
```
npm install
npm start          # builda il renderer e avvia l'app
```

## Installer Windows
```
npm run dist       # builda il renderer e crea dist\ViewPDF Setup 1.0.0.exe
```

## Versione Tauri (cartella `tauri/`)
Seconda versione dello stesso programma, con **Tauri 2** al posto di Electron: usa
WebView2 (già presente in Windows 10/11) invece di portarsi dietro Chromium.
La pagina è **la stessa** (renderer.js, worker.js, styles.css, viewer.html, PDFium):
nessun file dell'interfaccia è duplicato. Cambia solo il guscio:
- `tauri/bridge.js` prende il posto di `preload.js` (definisce `window.pdfview`), disegna
  i pulsanti della finestra (niente cornice di sistema) e gestisce F11, Esc, Ctrl+W;
  blocca le scorciatoie del browser (ricarica, stampa, cerca, avanti/indietro).
- **Lettura a pezzi** (dal 05/12/2026, solo Tauri): PDFium apre il documento con
  `FPDF_LoadCustomDocument` e chiede i blocchi che gli servono (`src/pezzi.js`, blocchi da
  256 KB, cache comune di 48 MB); il worker li prende con richieste `Range` sincrone da
  `http://vpdf.localhost/<gettone>`, servite da Rust (`apri_a_pezzi`, `servi_pezzo`). Il file
  resta aperto in lettura finché la sua scheda è aperta: si può rinominare o cancellare,
  non sovrascrivere (come Acrobat). Con 3 PDF di cui uno da 150 MB: 511 → 188 MB.
  `scripts/prebuild.js` rende estendibile la tabella delle funzioni di `pdfium.wasm` (solo i
  limiti della tabella), per poterci mettere la funzione dei blocchi.
  **Per tornare indietro:** `"aPezzi": false` in `%APPDATA%\it.viewpdf.tauri\prefs.json`
  rimette la lettura intera; se la lettura a pezzi fallisce l'app legge il file intero da
  sola; i sorgenti di prima sono in `backup-prima-dei-pezzi` e l'installer di prima in
  `dist-tauri\ViewPDF Tauri Setup 1.0.0 - prima dei pezzi.exe`.
- **Byte dei PDF in memoria condivisa** (`leggi_pdf_condiviso`): Rust legge il file direttamente in
  un buffer WebView2 (`PostSharedBufferToScript`) che la pagina riceve con `sharedbufferreceived`:
  150 MB in ~0,17 s contro 1,4 s del canale IPC di Tauri (~100 MB/s). Se non è disponibile
  (errore che inizia con «§§») la pagina torna da sola a `leggi_pdf`.
- **Avvio più rapido** (06/12/2026): dall'avvio del programma al titolo del documento circa
  100 ms in meno (pagina: ~135 → ~80 ms). Cosa è cambiato:
  - `bridge.js` è il primo script della pagina, prima degli stili: avvia subito il worker, chiede
    `pdfium.wasm` e apre i file dati all'avvio mentre la pagina si impagina;
  - `pdfium.wasm` arriva in memoria condivisa (`motore_condiviso`) e la pagina lo compila fuori dal
    thread principale, poi passa il modulo compilato al worker. Da un indirizzo dell'app i 4 MB
    passavano dal thread principale di Rust e tenevano ferme le risposte ai comandi per ~40 ms;
  - il motore di riserva sul thread della pagina è in `motore.js`, caricato solo se il worker non
    va: `renderer.js` passa da 314 a 51 KB;
  - Manrope è precaricato e tra i font di riserva non c'è più Segoe UI Variable: la prima
    impaginazione caricava quel font di sistema da 1,85 MB tre volte (~27 ms; ora 6 ms in tutto);
  - `pronta` si chiede due volte: subito, per i file dati all'avvio, e di nuovo quando l'ascolto
    dei file successivi è pronto (solo allora Rust li manda come eventi);
  - le risorse della pagina non sono più compresse dentro l'exe (Tauri senza `compression`:
    exe 5,5 → 8 MB, installer 3,1 → 2,8 MB).
  Se qualcosa non va: se la memoria condivisa manca il worker scarica il wasm da sé, se il modulo
  non parte il worker lo segnala e la pagina passa al motore di riserva. Installer di prima:
  `dist-tauri\ViewPDF Tauri Setup 1.0.0 - prima dei ritocchi di avvio.exe`.
- **Avvio rapido** (06/12/2026, acceso di serie): all'accesso a Windows parte
  `ViewPDF.exe --sfondo` (voce «ViewPDF Tauri» in `HKCU\...\CurrentVersion\Run`, visibile anche in
  Gestione attività > App di avvio) con la finestra nascosta e la pagina e PDFium già pronti; la
  pagina pronta viene sospesa (`parcheggia`: `SetIsVisible(false)`, livello di memoria basso,
  `TrySuspend`). Un PDF aperto da Esplora risorse arriva lì con l'istanza singola: **64–110 ms**
  invece di ~510 ms. Chiudere con la X nasconde la finestra, rilascia i file e fa ripartire la
  pagina da vuota. Costo da nascosta: ~70 MB in Gestione attività (~110 MB di memoria privata),
  CPU 0%. **Interruttore:** `"avvioRapido": false` in `%APPDATA%\it.viewpdf.tauri\prefs.json` → la
  chiusura successiva chiude davvero e la voce di avvio sparisce. La build `-Prove` non scrive
  mai nel registro. La disinstallazione toglie la voce. Sorgenti di prima in
  `backup-prima-avvio-rapido`, installer di prima in
  `dist-tauri\ViewPDF Tauri Setup 1.0.0 - prima dell'avvio rapido.exe`.
- **Vetro senza sfocatura** (06/12/2026, solo Tauri, `tauri.css`): senza scheda video la
  sfocatura dietro la barra la ricalcolava la CPU a ogni fotogramma di scorrimento; ora un fondo
  semitrasparente un po' più coprente: **−12% di CPU durante lo scorrimento** (6 giri: 14,8 → 13,0 s),
  stessa fluidità. Con «Effetti di trasparenza» spenti in Windows resta il fondo pieno.
- `tauri/src-tauri/src/main.rs` fa quello che fa `main.js`: istanza singola, file dalla
  riga di comando, finestra Apri con più file, lettura dei PDF (solo quelli aperti
  dall'utente), app predefinita, tema.
- `tauri/prepara.js` copia la pagina in `tauri/dist`, aggiunge bridge e `tauri.css` e
  sposta il CSP in `tauri.conf.json` (Tauri ci aggiunge ciò che serve al suo IPC).
- Nomi nel registro diversi (`ViewPDFTauri.File`, `ViewPDFTauri`): le due versioni
  possono stare installate insieme senza togliersi a vicenda la registrazione.
- Installer (`tauri/src-tauri/installer.nsi`, generato da `tauri/modello-installer.js` partendo dal
  modello del tauri-bundler usato dalla CLI: dopo ogni aggiornamento di `cargo tauri` va rigenerato):
  cartella `C:\Program Files\ViewPDF\Tauri` (accanto a `App` della versione Electron) e
  collegamenti / voce in Programmi chiamati "ViewPDF Tauri", così non sostituiscono quelli
  "ViewPDF" della versione Electron.
- Sicurezza (collaudata il 05/12/2026): la pagina legge solo i file aperti dall'utente, non può
  navigare altrove, aprire finestre, scaricare file (`on_download` → no) né usare comandi di
  finestra non elencati in `capabilities/default.json`; niente DevTools né porta di debug fuori
  dalla build `-Prove`.
- Prerequisiti in più: Rust e `cargo install tauri-cli`. Compilare con
  `tauri\compila.ps1` (installer) o `tauri\compila.ps1 -Prove` (exe con gli agganci di
  prova e il debug remoto sulla porta 9333: mai distribuirlo).

## Funzioni
- **Schede**: ogni PDF aperto è una scheda nella barra di vetro (riga di comando, doppio
  clic, "Apri" con più file selezionati, trascinamento di più file). Ogni scheda ricorda
  zoom e punto di lettura; riaprire un file già aperto porta alla sua scheda.
  Ctrl+Tab / Ctrl+Maiusc+Tab per scorrerle, Ctrl+1…8 per sceglierle, Ctrl+9 l'ultima,
  Ctrl+W o clic centrale per chiuderle (Ctrl+W sull'ultima vuota chiude la finestra).
  Sulla scheda col focus: frecce ← → e Canc. Troppe schede: la fila scorre con la
  rotella e la scheda aperta resta sempre in vista.
- **Zoom** − / % / + e **Adatta** (centrati in barra), tastiera Ctrl + / − / 0.
- **Pinch** (touch) e **Ctrl+rotella** per lo zoom su tutti i dispositivi.
- Rendering nitido a ogni livello (re-render nativo, nessuna cucitura, nessun blur).
- **Zoom alto a memoria costante**: oltre il budget pagina-intera si passa al rendering
  "a finestra" (solo la zona attorno al viewport, via `FPDF_RenderPageBitmap` con
  offset), col vecchio render come sfondo — mai bitmap da 70MB per pagina.
- Apertura istantanea: rende solo le pagine visibili; il resto al volo durante lo scroll.
- Nessuna copia del PDF trattenuta in RAM: in caso di crash/fallback i byte vengono
  riletti dalla sorgente (percorso file via IPC, o il File del drag&drop).
- Associazione `.pdf` + istanza singola (doppio click / "Apri con").
- **Moduli compilati**: i valori dei campi (AcroForm) vengono disegnati, anche ad alto zoom.
- **Posizione stabile**: zoom, Adatta e ridimensionamento della finestra tengono fermo il
  punto del documento che si sta leggendo, a qualsiasi pagina.
- Doppio clic: alterna fra "adatta alla larghezza" e il doppio, sul punto cliccato.
- F11 schermo intero (Esc per uscire), Ctrl+W chiude la scheda. Il menu predefinito di Electron è
  rimosso: Ctrl+R non ricarica più la finestra perdendo il documento.
- Tocco: un dito scorre in entrambe le direzioni, due dita ingrandiscono.


## Architettura del rendering (worker)
PDFium gira in un **Web Worker** dedicato (`src/worker.js` → `worker.js`): il thread UI
resta sempre fluido durante scroll e zoom. Il worker rende le pagine e rimanda i bitmap
RGBA al thread principale come *transferable* (zero-copy). Un sistema di "generazioni"
scarta i render obsoleti quando cambi zoom o scheda.
Il worker tiene **aperto un documento per scheda** (mappa id scheda → documento PDFium):
passare da una scheda all'altra non rilegge né riapre il file. Ogni richiesta di render
porta la chiave della scheda; il messaggio `reset` svuota le superfici quando si
ricostruisce la vista, `close` libera il documento di una scheda chiusa.
Se il worker non fosse disponibile, l'app fa **fallback automatico** sul rendering nel
thread principale (stesso motore PDFium), così non smette mai di funzionare.

Se il worker crasha dopo il primo render, viene **riavviato automaticamente** (max 2
volte) ricaricando la scheda in vista (le altre si ricaricano quando le apri); solo se continua a fallire si passa al main thread.

## Note tecniche
- Le dimensioni di tutte le pagine si leggono all'apertura (`FPDF_GetPageSizeByIndexF`,
  circa 8 µs a pagina, senza caricarle): impaginazione e "adatta" sono esatti dal primo
  fotogramma anche con formati misti.
- Il worker esegue un render per task e sceglie per priorità (visibile, rifinitura,
  precaricamento): i messaggi in attesa (nuova generazione, detach) passano prima, quindi
  il lavoro obsoleto viene scartato invece di essere eseguito.
- Mai lasciare aperta una pagina nativa: `getPage()` senza `render()` non la chiude e
  perde memoria a ogni apertura di documento.
- Lo spazio della barra di scorrimento è sempre riservato (`scrollbar-gutter: stable`),
  così la larghezza utile non dipende dalla presenza della barra.
- PDFium è solo una dipendenza di build: `pdfium.wasm` viene copiato accanto all'app,
  quindi a runtime non ci sono dipendenze npm (niente node_modules nel pacchetto).
- Il wrapper chiude la pagina nativa dopo ogni `render()`: mai cachare gli oggetti
  `PDFiumPage` (use-after-free) — si richiama `getPage()` a ogni render.
- DPR limitato a 2 e budget pixel per canvas: nitidezza alta senza tele enormi.
- Sicurezza: sandbox, contextIsolation, niente node nel renderer, popup negati, navigazioni
  esterne bloccate, CSP con `wasm-unsafe-eval` (necessario per il WebAssembly di PDFium).

## Interfaccia
- Il documento occupa tutta la finestra; i comandi stanno su una barra di vetro che si ritira a un filo dopo 2 s senza movimenti e torna al movimento del mouse, al tocco o alla tastiera. I tasti di lettura (PagSu/PagGiù, frecce, Spazio) e la rotella non la richiamano.
- Tema chiaro o scuro dal sistema. Il sistema visivo è descritto in `DESIGN.md`, il prodotto in `PRODUCT.md`.
- Font incluso nel pacchetto: Manrope (licenza OFL, `fonts/OFL.txt`). Marchio: `logo.svg`; le icone in `build/` si generano da lì.

## App predefinita per i PDF
Windows consente solo all'utente di scegliere l'app predefinita. Se ViewPDF non lo è, mostra un avviso che apre la sua pagina nelle Impostazioni di Windows; lì si clicca su `.pdf` e si sceglie ViewPDF. `build/installer.nsh` registra l'app in `RegisteredApplications`. L'installazione è per tutti gli utenti (`perMachine`): su Windows build 26300 la registrazione per singolo utente non compare nelle Impostazioni.

## Variabili di prova (solo sviluppo)
`PDFVIEW_TEST_DEFAULT=no|yes` (stato simulato dell'app predefinita), `PDFVIEW_TEST_THEME=dark|light`, `PDFVIEW_TEST_CLASS=hud-hold dragging` (tiene ferma la barra, mostra l'overlay), `PDFVIEW_TEST_ZOOM=5` (zoom e panoramica automatici). Per provare la versione di sviluppo con l'app installata aperta: `--user-data-dir=%TEMP%\viewpdf-dev`.
