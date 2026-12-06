# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Persone a cui ViewPDF viene distribuito come installer Windows: colleghi, clienti, pubblico generico. Situazione tipica: doppio clic su un `.pdf` da Esplora file o da un allegato, o trascinamento di un file nella finestra. Il lavoro è leggere il documento (schede tecniche, manuali, disegni, contratti), scorrerlo e ingrandirlo. Nessuna formazione: l'app deve spiegarsi da sola alla prima apertura.

## Product Purpose

Visualizzatore PDF per Windows che si apre all'istante e non si mette mai in mezzo: il documento è lì al doppio clic, lo scroll è fluido, lo zoom è sempre nitido. Successo = l'utente non si accorge di usare un'app; apre, legge, chiude. Alternativa al visualizzatore del browser e ai lettori pesanti.

## Positioning

Stesso motore di Chrome (PDFium) compilato in WebAssembly e incluso nell'app, con rendering in un thread separato e "a finestra" ad alto zoom: compatibilità totale con qualsiasi PDF, interfaccia che non si blocca mai, memoria che resta costante anche al 600%. Zero dipendenze a runtime, un unico installer da 115 MB.

## Operating Context

- Windows 10/11, finestra ridimensionabile (min 480×360), mouse, tastiera, touch (pinch) e Ctrl+rotella.
- Entra quasi sempre con un file già da aprire (argv/associazione `.pdf`, istanza singola); lo stato vuoto si vede solo aprendo l'app dal menu Start.
- Documenti reali: manuali multipagina, schede tecniche A4 verticali e disegni orizzontali, scansioni pesanti (fino a 500 MB, avviso sopra 200 MB).
- Tema del sistema chiaro o scuro, monitor a densità diversa (DPR 1–2), spostamento della finestra fra monitor.

## Capabilities and Constraints

- Electron 44, renderer sandboxato con contextIsolation, pagina servita da `file://` con CSP stretta (`connect-src 'none'`, niente font o risorse remote: i font devono essere di sistema o inclusi nel pacchetto).
- Rendering: worker con PDFium, OffscreenCanvas per pagina, bundle `renderer.js` ~290 KB; `pdfium.wasm` esterno letto dal main.
- Funzioni: apri (dialogo, Ctrl+O, drag&drop, associazione), zoom − / % / + e Adatta (Ctrl+0), pinch, rotella, progress bar all'apertura, toast per errori e file grandi.
- Non esistono ancora: selezione testo, ricerca, miniature, stampa, annotazioni, navigazione per pagina. Qualsiasi controllo per queste funzioni sarebbe una promessa non mantenuta.
- Terminologia in italiano: "Apri", "Adatta", "Riduci", "Ingrandisci".
- `backgroundColor` della finestra impostato dal main in base al tema di sistema.

## Brand Commitments

- Nome: **ViewPDF** (unico elemento intoccabile, confermato il 4/11/2026). Logo, colori e look sono liberi di cambiare.
- Vincolo visivo dichiarato dall'utente: stile **vetro / glassmorphism** (superfici traslucide, sfocature, profondità, nella famiglia macOS / Windows 11 Mica).
- Voce: diretta, asciutta, in italiano.

## Evidence on Hand

- Cinque proposte di marchio precedenti in `branding/01-vela.svg … 05-occhio.svg` e la board `branding/logo-board.html`; il marchio "Occhio" era quello in uso fino al 4/11/2026 (ora da sostituire).
- Screenshot reali dell'app nel README e nella board; nessuna testimonianza, benchmark pubblico o cliente da citare: non inventarli.

## Product Principles

1. Il documento è il protagonista: l'interfaccia occupa il minimo e sparisce appena possibile.
2. Mai una promessa non mantenuta: solo i controlli delle funzioni che esistono davvero.
3. Deve reggere sia il tema chiaro sia quello scuro del sistema con la stessa cura.
4. Ogni azione è raggiungibile da tastiera e capibile senza manuale.
5. Niente dipendenze di rete: tutto ciò che si vede è dentro il pacchetto.
