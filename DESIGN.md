---
name: ViewPDF
description: Visualizzatore PDF per Windows in cui il documento è il mondo e i comandi sono letture su vetro che si ritirano.
colors:
  accent-light: "#0B66BF"
  accent-hover-light: "#0A5AA9"
  accent-ink-light: "#FFFFFF"
  accent-dark: "#7CC4FF"
  accent-hover-dark: "#9AD2FF"
  accent-ink-dark: "#08111C"
  n1: "#F5F7FA"
  n2: "#E9EDF3"
  n3: "#D6DCE6"
  n4: "#B4BDCB"
  n5: "#8C97A8"
  n6: "#667184"
  n7: "#4A5364"
  n8: "#2C3341"
  n9: "#161A23"
  n10: "#0B0D12"
  page-paper: "#FFFFFF"
  ground-light: "#DDE3EC"
  ground-a-light: "#EEF2F7"
  ground-b-light: "#D3DBE6"
  beam-light: "rgba(255,255,255,.55)"
  ground-dark: "#0B0D12"
  ground-a-dark: "#141B2A"
  ground-b-dark: "#0B0D12"
  beam-dark: "rgba(124,196,255,.09)"
  glass-light: "rgba(245,247,250,.74)"
  glass-solid-light: "#F5F7FA"
  ink-light: "#0B0D12"
  muted-light: "#3A4252"
  hover-light: "rgba(11,13,18,.08)"
  press-light: "rgba(11,13,18,.14)"
  edge-light: "rgba(11,13,18,.18)"
  sheen-light: "rgba(255,255,255,.75)"
  shadow-light: "rgba(30,40,60,.3)"
  thumb-light: "rgba(11,13,18,.32)"
  thumb-hover-light: "rgba(11,13,18,.5)"
  kbd-fill-light: "rgba(11,13,18,.07)"
  filo-light: "rgba(44,51,65,.78)"
  filo-edge-light: "rgba(255,255,255,.75)"
  err-glass-light: "rgba(254,236,233,.92)"
  err-ink-light: "#8A1C12"
  glass-dark: "rgba(17,21,29,.7)"
  glass-solid-dark: "#161A23"
  ink-dark: "#F5F7FA"
  muted-dark: "#D6DCE6"
  hover-dark: "rgba(245,247,250,.11)"
  press-dark: "rgba(245,247,250,.18)"
  edge-dark: "rgba(245,247,250,.2)"
  sheen-dark: "rgba(245,247,250,.16)"
  shadow-dark: "rgba(0,0,0,.5)"
  thumb-dark: "rgba(245,247,250,.3)"
  thumb-hover-dark: "rgba(245,247,250,.48)"
  kbd-fill-dark: "rgba(245,247,250,.1)"
  filo-dark: "rgba(17,21,29,.82)"
  filo-edge-dark: "rgba(245,247,250,.4)"
  err-glass-dark: "rgba(66,20,16,.92)"
  err-ink-dark: "#FFD5CF"
typography:
  headline:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.45
  body-lead:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.45
  body:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.45
  brand:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  label:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: 1.45
  readout:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: 1.45
    fontFeature: "tnum"
  caption:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.45
  notice:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
  key:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1
rounded:
  page: "2px"
  thread: "2px"
  key: "5px"
  control: "9px"
  panel: "12px"
  bar: "13px"
  sheet: "16px"
  plate: "18px"
spacing:
  control-gap: "2px"
  bar-top: "4px"
  bar-inset: "4px"
  separator: "6px"
  gutter: "12px"
  toast-x: "16px"
  sheet-pad: "28px"
  bar-h: "40px"
  control-h: "32px"
  titlebar-h: "48px"
components:
  hud-bar:
    backgroundColor: "{colors.glass-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.bar}"
    padding: "0 4px 0 10px"
    height: "40px"
  hud-bar-dark:
    backgroundColor: "{colors.glass-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.bar}"
    padding: "0 4px 0 10px"
    height: "40px"
  button-icon:
    backgroundColor: "transparent"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.control}"
    padding: "0 6px"
    height: "32px"
  button-icon-hover:
    backgroundColor: "{colors.hover-light}"
  button-icon-active:
    backgroundColor: "{colors.press-light}"
  button-icon-dark:
    backgroundColor: "transparent"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.control}"
    padding: "0 6px"
    height: "32px"
  button-icon-dark-hover:
    backgroundColor: "{colors.hover-dark}"
  button-icon-dark-active:
    backgroundColor: "{colors.press-dark}"
  zoom-readout:
    backgroundColor: "transparent"
    textColor: "{colors.ink-light}"
    typography: "{typography.readout}"
    rounded: "{rounded.control}"
    height: "32px"
    width: "58px"
  button-primary:
    backgroundColor: "{colors.accent-light}"
    textColor: "{colors.accent-ink-light}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 12px 0 10px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover-light}"
  button-primary-dark:
    backgroundColor: "{colors.accent-dark}"
    textColor: "{colors.accent-ink-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 12px 0 10px"
    height: "32px"
  button-primary-dark-hover:
    backgroundColor: "{colors.accent-hover-dark}"
  button-primary-sheet:
    backgroundColor: "{colors.accent-light}"
    textColor: "{colors.accent-ink-light}"
    rounded: "{rounded.control}"
    padding: "0 16px 0 13px"
    height: "38px"
  thread:
    backgroundColor: "{colors.filo-light}"
    rounded: "{rounded.thread}"
    height: "4px"
    width: "120px"
  thread-dark:
    backgroundColor: "{colors.filo-dark}"
    rounded: "{rounded.thread}"
    height: "4px"
    width: "120px"
  page-chip:
    backgroundColor: "{colors.glass-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.readout}"
    rounded: "{rounded.control}"
    padding: "0 11px"
    height: "30px"
  page-chip-dark:
    backgroundColor: "{colors.glass-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.readout}"
    rounded: "{rounded.control}"
    padding: "0 11px"
    height: "30px"
  empty-sheet:
    backgroundColor: "{colors.glass-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.sheet}"
    padding: "28px"
    width: "400px"
  empty-sheet-dark:
    backgroundColor: "{colors.glass-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.sheet}"
    padding: "28px"
    width: "400px"
  key-cap:
    backgroundColor: "{colors.kbd-fill-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.key}"
    rounded: "{rounded.key}"
    padding: "4px 6px"
  key-cap-dark:
    backgroundColor: "{colors.kbd-fill-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.key}"
    rounded: "{rounded.key}"
    padding: "4px 6px"
  toast:
    backgroundColor: "{colors.glass-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.notice}"
    rounded: "{rounded.panel}"
    padding: "10px 16px"
  toast-dark:
    backgroundColor: "{colors.glass-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.notice}"
    rounded: "{rounded.panel}"
    padding: "10px 16px"
  toast-error:
    backgroundColor: "{colors.err-glass-light}"
    textColor: "{colors.err-ink-light}"
    typography: "{typography.notice}"
    rounded: "{rounded.panel}"
    padding: "10px 16px"
  toast-error-dark:
    backgroundColor: "{colors.err-glass-dark}"
    textColor: "{colors.err-ink-dark}"
    typography: "{typography.notice}"
    rounded: "{rounded.panel}"
    padding: "10px 16px"
---

# Design System: ViewPDF

## Overview

**Creative North Star: "Il vetro che si ritira"**

Il documento è il mondo: occupa la finestra da bordo a bordo, passa sotto una barra del titolo nascosta e non è mai incassato sotto una toolbar. I comandi sono letture proiettate su vetro, come in un head-up display: una barra flottante in alto al centro, i controlli nativi della finestra su un vetro uguale, una lettura di pagina in basso a sinistra. Dopo due secondi di lettura ferma la barra si ritira e lascia soltanto un filo sottile; il movimento reale del puntatore la riporta.

Il materiale è uno solo e cambia aria con il tema del sistema: vetro fumé sullo scuro, vetro nebbia sul chiaro, sopra un fondo attraversato da una luce radente. Una scala neutra a dieci passi con una lieve deriva blu regge tutto, e un solo accento color ghiaccio segna l'azione. La densità è quella di uno strumento: comandi da 32 px, testo piccolo e pesante, cifre in cella fissa, fili a un pixel fisico.

La carta del documento non appartiene al sistema: resta bianca anche nel tema scuro. Tutto il resto esiste per sparire davanti a lei, e deve reggere con la stessa cura sia il tema chiaro sia quello scuro.

**Key Characteristics:**
- Documento a tutta finestra, nessuna toolbar a tutta larghezza.
- Un solo materiale di vetro, in due climi che seguono il tema del sistema.
- Ritiro della barra dopo 2 s fermi, con un filo d'inchiostro come traccia.
- Una sola regola di movimento: 220 ms, uscita esponenziale.
- Fili a un pixel fisico e cifre tabulari in cella fissa.
- Manrope inclusa nel pacchetto, nessuna risorsa di rete.

## Colors

Una scala neutra fredda, due climi di vetro e un unico accento di ghiaccio: nel tema chiaro un blu profondo, nel tema scuro la sua versione luminosa.

### Primary
- **Blu Ghiaccio Profondo** (#0B66BF, hover #0A5AA9, inchiostro #FFFFFF): accento del tema chiaro. Riempie il pulsante d'azione, la barra di avanzamento, l'anello di focus, la selezione e il bordo della zona di rilascio.
- **Ghiaccio** (#7CC4FF, hover #9AD2FF, inchiostro #08111C): lo stesso ruolo nel tema scuro. L'hover scurisce sul chiaro e schiarisce sullo scuro, così il pulsante si stacca sempre di più dal fondo. Il testo sul ghiaccio è quasi nero, mai bianco.

### Neutral
- **Scala Neutra Blu** (`n1` #F5F7FA … `n10` #0B0D12): i dieci passi dichiarati nel foglio di stile. Da `n1`, `n3` e `n10` derivano inchiostro, testo attenuato e tinte di stato; `n8` e `n9` compaiono come valori letterali nel filo chiaro e nel vetro pieno scuro; `n6` colora il segnaposto di pagina. `n2`, `n4`, `n5` e `n7` sono passi di riserva, oggi senza consumatori: una nuova superficie li prende da qui prima di inventare un grigio.
- **Carta** (#FFFFFF): lo sfondo della pagina durante il caricamento, identico in entrambi i temi.
- **Fondo Nebbia** (#EEF2F7 → #D3DBE6 → #DDE3EC, luce rgba(255,255,255,.55)): il fondo chiaro, due gradienti a 115° di cui uno è la lama di luce radente.
- **Fondo Fumé** (#141B2A → #0B0D12, luce rgba(124,196,255,.09)): il fondo scuro, con la stessa geometria e una luce appena tinta di ghiaccio. `#DDE3EC` e `#0B0D12` sono anche il `backgroundColor` della finestra nativa.
- **Vetro Nebbia** (rgba(245,247,250,.74), pieno #F5F7FA) e **Vetro Fumé** (rgba(17,21,29,.7), pieno #161A23): il riempimento del materiale e il suo sostituto opaco quando il sistema chiede meno trasparenza.
- **Inchiostro e Attenuato** (chiaro #0B0D12 e #3A4252, scuro #F5F7FA e #D6DCE6): testo principale e testo secondario. L'attenuato chiaro è un valore proprio, più scuro di `n7`, per restare leggibile sul vetro chiaro.
- **Tinte di stato** (`hover`, `press`, `kbd-fill`): inchiostro in trasparenza a .08, .14, .07 sul chiaro; a .11, .18, .10 sullo scuro. Scala di trasparenza, mai un secondo colore.
- **Fili** (`edge`, `sheen`): il bordo a un pixel e il riflesso interno superiore di ogni lastra di vetro.
- **Errore** (chiaro rgba(254,236,233,.92) con #8A1C12, scuro rgba(66,20,16,.92) con #FFD5CF): vetro rosso quasi opaco, solo per l'avviso di errore.
- **Chiudi scheda** (chiaro #B23A2C, scuro #F48E80; al passaggio fondo rgba(190,48,32,.12) / rgba(255,120,100,.16) e inchiostro dell'errore): la × delle schede, rosso mattone tenue, piena sulla scheda aperta e su quella sotto il puntatore, al 72% sulle altre.

### Named Rules
**The One Filled Button Rule.** Ogni vista ha un solo pulsante pieno d'accento: Apri nella barra oppure Scegli un file nella lastra vuota, mai entrambi visibili. Tutti gli altri comandi restano trasparenti fino all'hover.

**The Untouched Paper Rule.** Il tema non tocca mai il documento: la pagina resta bianca anche sul fondo fumé e nessun filtro la inverte o la tinge.

## Typography

**Display Font:** Manrope variabile, peso 200–800, inclusa nel pacchetto (con Segoe UI Variable Text, Segoe UI, system-ui come ripiego)
**Body Font:** Manrope, la stessa
**Label/Mono Font:** nessun secondo carattere: le cifre usano Manrope con `tabular-nums`

**Character:** Una sola famiglia geometrica e calda, usata da strumento: dimensioni piccole, pesi alti, nessun contrasto fra caratteri. La gerarchia nasce dal peso e dal colore, non dalla grandezza.

### Hierarchy
- **Headline** (800, 1.75rem, 1.15, -0.025em): il titolo della lastra vuota, "Apri un PDF", con `text-wrap: balance`. È l'unico testo grande dell'app.
- **Title** (700, 1rem, 1.45): il messaggio della zona di rilascio e il nome accanto al marchio sulla lastra, che aggiunge -0.01em.
- **Body Lead** (500, 0.9375rem, 1.45): la frase sotto il titolo della lastra.
- **Body** (500, 0.875rem, 1.45): base del documento e testo del pulsante della lastra, che sale a 700.
- **Brand** (700, 0.875rem, -0.01em): il nome ViewPDF nella barra.
- **Label** (700, 0.8125rem): il testo dei pulsanti.
- **Readout** (700, 0.8125rem, `tabular-nums`): percentuale di zoom e numero di pagina. Il totale accanto scende a 500 in colore attenuato.
- **Caption** (500, 0.8125rem): nome del file, descrizioni delle scorciatoie, segnaposto di pagina.
- **Notice** (600, 0.8125rem, 1.4): gli avvisi, con `text-wrap: pretty`.
- **Key** (700, 0.6875rem, 1): i tasti delle scorciatoie.

### Named Rules
**The Fixed Cell Rule.** Una cifra che cambia non sposta mai nulla: lo zoom vive in una cella fissa da 58 px, il numero di pagina in una cella larga quanto le cifre del totale, entrambi tabulari.

**The Bundled Type Rule.** Ogni carattere arriva dal pacchetto: la CSP vieta le risorse remote e Segoe è soltanto il ripiego di caricamento.

## Layout

Il documento è fisso sull'intera finestra e scorre da solo; tutto il resto galleggia sopra di lui. Le pagine sono centrate in colonna con spazio di 12 px (`gutter`) fra loro e sui lati e sotto, ma con zero in alto: la prima pagina passa sotto la barra. Il calcolo di Adatta legge lo stesso `gutter`, quindi la pagina adattata non sfora mai. La pista della barra di scorrimento verticale parte sotto l'area dei controlli finestra (48 px).

La barra sta in alto al centro, a 4 px dal bordo e alta 40 px: è centrata sull'overlay nativo da 48 px, così comandi e controlli finestra stanno sulla stessa linea. Il vetro dei controlli finestra è ancorato in alto a destra, alto e largo quanto l'area riportata da `titlebar-area`. La lettura di pagina è a 12 px dall'angolo in basso a sinistra, l'avviso in basso al centro a 16 px. La zona di trascinamento della finestra è alta 48 px con la barra visibile e si riduce a 8 px quando è ritirata.

La lastra vuota è una colonna larga fino a 400 px in formato pagina (1:1.414), centrata con 48 px sopra e 72 px sotto: marchio in alto, testo e azione in basso, separati da spazio elastico.

Risposta alla finestra, partendo da un minimo di 480×360:
- **Sotto 860 px di larghezza:** il nome del file sparisce.
- **Sotto 680 px di larghezza:** la barra si ancora a sinistra, a 8 px; il marchio perde il nome, Apri diventa una sola icona e i separatori si stringono; i comandi di zoom restano.
- **Sotto 600 px di altezza:** la lastra perde il formato pagina e le scorciatoie.
- **Sotto 440 px di altezza:** la lastra perde il marchio e il padding scende a 18 px, mentre la barra compare a portare il marchio. Sopra questa soglia, senza documento, la barra è nascosta.

## Elevation & Depth

La profondità è ottica: un vetro sfocato su un fondo che si muove. Ogni superficie flottante è la stessa ricetta, cioè riempimento traslucido, `backdrop-filter: blur(18px) saturate(150%)`, bordo a un pixel fisico, riflesso interno in alto e un'ombra morbida che pende verso il basso. Non esiste una scala di elevazioni: l'ordine di sovrapposizione è dato dallo strato, e il documento ha una sua ombra da foglio. Le lastre colorate dietro la lastra vuota sono l'unico gradiente su superficie e riprendono i colori del marchio; il loro blu traspare attraverso il vetro.

**Variante Tauri (06/12/2026).** La versione Tauri disegna senza scheda video, quindi la sfocatura la ricalcolerebbe il processore a ogni fotogramma di scorrimento (misurato: il 12% della CPU dello scorrimento). Lì il vetro è senza `backdrop-filter`, con un riempimento più coprente (`rgba(245,247,250,.9)` chiaro, `rgba(17,21,29,.88)` scuro, in `tauri/tauri.css`); bordo, riflesso e ombra restano uguali. La versione Electron tiene la ricetta con sfocatura.

### Shadow Vocabulary
- **Vetro** (`box-shadow: inset 0 var(--hair) 0 var(--sheen), 0 10px 26px -12px var(--shadow)`): tutte le lastre, una sola ricetta.
- **Foglio chiaro** (`box-shadow: 0 1px 2px rgba(30,40,60,.22), 0 14px 34px -14px rgba(30,40,60,.42)`): la pagina nel tema chiaro.
- **Foglio scuro** (`box-shadow: 0 1px 2px rgba(0,0,0,.6), 0 18px 44px -14px rgba(0,0,0,.85)`): la pagina nel tema scuro.
- **Alone del filo** (`box-shadow: 0 0 0 var(--hair) var(--filo-edge)`): un solo pixel fisico chiaro attorno al filo, che lo stacca dalle pagine scure.

### Named Rules
**The One Glass Rule.** Esiste un solo materiale di vetro: barra, controlli finestra, lettura di pagina, lastra, avviso e zona di rilascio lo condividono. Un'eccezione ha bisogno di una misura che la giustifichi, come il filo.

**The Ink Thread Rule.** La barra ritirata è inchiostro pieno, non vetro. Il vetro con sfocatura è stato misurato su pagina bianca e nel tema chiaro restava a circa 1,05:1, cioè invisibile, perché il vetro prende il colore di ciò che ha dietro. Il filo è quindi una traccia semitrasparente senza `backdrop-filter`, a circa 6,3:1 sul chiaro e 10,5:1 sullo scuro misurati sul bianco.

**The Hair Rule.** Bordi, separatori e riflessi sono larghi un pixel fisico, non un pixel CSS: `--hair` vale 1/`devicePixelRatio` e si aggiorna quando la finestra cambia monitor. Fanno eccezione soltanto l'anello di focus da 2 px e il bordo da 1 px dei colori forzati.

## Shapes

Gli angoli crescono con la superficie: carta 2 px, filo 2 px, tasti 5 px, comandi e lettura di pagina 9 px, avviso e angolo inferiore sinistro del vetro finestra 12 px, barra 13 px, lastra 16 px, lastre di fondo 18 px. La carta resta quasi squadrata, perché è un foglio. Le lastre di fondo escono dal marchio: due rettangoli arrotondati ruotati di ±22° attorno al piede, la stessa V del logo ingrandita. Le icone sono SVG inline con griglia 24, tratto 1.9, estremità arrotondate e colore corrente, a 16–17 px nei comandi e 22 px nella zona di rilascio.

**The Concentric Corner Rule.** Un comando dentro la barra ha il raggio della barra meno il suo margine: 13 − 4 = 9 px. Cambiando uno dei tre valori si ricalcola il raggio interno.

## Components

Il carattere è quello di una strumentazione: piccoli, precisi, silenziosi finché non servono. Ogni transizione usa la stessa coppia: 220 ms e `cubic-bezier(.16,1,.3,1)`.

### Buttons
- **Shape:** angoli da strumento (9 px), alti 32 px.
- **Primary:** riempimento d'accento, testo Label, icona da 16 px con spazio 7 px. Sulla lastra sale a 38 px e testo da 0.875rem. Sotto 680 px si riduce a una sola icona quadrata da 32 px.
- **Icona:** trasparente, minimo 32×32 con icona da 17 px. Hover con tinta `hover`, pressione con tinta `press`, disabilitato a opacità .4.
- **Hover / Focus:** cambia solo il colore di sfondo. Il focus da tastiera è un anello d'accento da 2 px con 2 px di distacco, ovunque.

### Hud Bar
- **Style:** vetro flottante alto 40 px con raggio da 13 px. Contiene marchio da 22 px, nome ViewPDF, nome del file attenuato (massimo 300 px, con ellissi), un separatore, meno, percentuale, più, Adatta, un separatore, Apri.
- **Separatori:** un pixel fisico alti 20 px, colore `edge`, 6 px di margine (3 px sotto i 680 px di larghezza).
- **Senza documento:** i comandi di zoom e Apri spariscono, resta solo il marchio.
- **Trascinamento:** la barra stessa trascina la finestra; i comandi no.

### Thread
- **Style:** un filo orizzontale da 120×4 px con raggio da 2 px, a 5 px dal bordo superiore, centrato nella finestra, di inchiostro semitrasparente con alone a un pixel fisico. Decorativo: non riceve clic ed è nascosto ai lettori di schermo.
- **Comportamento:** dopo 2 s fermi la barra sale oltre il bordo (`translateY(calc(-100% - 8px))`, opacità 0) e il filo compare in dissolvenza.
- **Trattenuta:** la barra non si ritira senza documento, durante un trascinamento di file, con il puntatore sopra o con il focus da tastiera dentro. Esc riporta il focus al documento e la libera.
- **Nota:** con `prefers-reduced-transparency` il fallback comune sostituisce anche il riempimento del filo con il vetro pieno, che nel tema chiaro su pagina bianca scende a circa 1,07:1. È un difetto da correggere, non una regola: il filo resta inchiostro.

**The Reading Doesn't Wake Rule.** Leggere non riporta la barra. Rotella, PgSu, PgGiù, frecce, Home, Fine e Spazio la lasciano ritirata; la riportano un movimento reale del puntatore (almeno 6 px, così una mano ferma non conta), un tocco, qualsiasi altro tasto o una combinazione con Ctrl. La direzione diceva "alla tastiera": la build è più precisa e prevale.

### Page Chip
- **Style:** vetro alto 30 px con raggio da 9 px, numero corrente in Readout e "/ totale" attenuato. Non riceve clic e non compare per documenti di una sola pagina.
- **Comportamento:** si spegne con la barra; quando si sfoglia a barra ritirata si riaccende da solo per 1200 ms, senza riportare la barra.

### Empty Sheet
- **Corner Style:** 16 px sulla lastra, 18 px sulle lastre di fondo.
- **Background:** il vetro comune, sopra due lastre ruotate di ±22° riempite con i gradienti `--plate-back` e `--plate-front`, che escono di 6 px sotto il piede e riprendono i colori del marchio.
- **Border:** un pixel fisico `edge` con riflesso `sheen`, anche sulle lastre di fondo.
- **Internal Padding:** 28 px; marchio da 36 px, titolo, frase, pulsante e un elenco di scorciatoie separato da un filo.

### Key Cap
- **Style:** tasto da 22 px minimi, riempimento `kbd-fill`, bordo a un pixel fisico, raggio da 5 px, testo Key. Elenco a due colonne con descrizione a sinistra e tasti a destra, 3 px fra un tasto e l'altro.

### Toast
- **Style:** vetro in basso al centro, massimo 560 px, raggio da 12 px, testo Notice. Sale di 8 px mentre compare.
- **Error:** vetro rosso e inchiostro rosso.

### Drop Zone
- **Style:** l'intera finestra diventa vetro, con un contorno d'accento da 2 px all'interno, un'icona d'accento da 22 px e il messaggio in Title al centro. Non si annuncia in altro modo: compare con il primo file trascinato.

### Progress
- **Style:** un filo pieno d'accento da 2 px sul bordo superiore, sopra tutto, con estremità destra arrotondata e visibile almeno 600 ms.
- **Nota:** oggi il riempimento usa da `src/app.js` una transizione propria (`width .2s ease`) fuori dalla regola di movimento: è una deriva della build, non una seconda regola.

### Scrollbar
- **Style:** pollice di inchiostro in trasparenza (`thumb`, `thumb-hover`) con 3 px di bordo trasparente e raggio da 6 px, su una pista trasparente da 12 px.

## Do's and Don'ts

### Do:
- **Do** lascia il documento da bordo a bordo: ogni comando nuovo galleggia su vetro sopra di lui, senza spingerlo.
- **Do** copri ogni superficie flottante con la ricetta unica di vetro: stesso riempimento, sfocatura 18 px, saturazione 150%, bordo a un pixel fisico. Nella versione Tauri la stessa ricetta senza sfocatura e con il riempimento più coprente.
- **Do** usa `--t` (220 ms) e `--ease` (`cubic-bezier(.16,1,.3,1)`) per ogni transizione e rispetta `prefers-reduced-motion`, che le azzera.
- **Do** disegna ogni nuova superficie in entrambi i temi e con i fallback di `prefers-reduced-transparency` e `forced-colors`.
- **Do** verifica ogni superficie di vetro sopra una pagina bianca, il caso più sfavorevole per il vetro chiaro, e misura il contrasto prima di approvarla.
- **Do** tieni il filo a inchiostro pieno, con l'alone a un pixel fisico che lo stacca dalle pagine scure.
- **Do** metti i numeri che cambiano in una cella fissa con `tabular-nums`.
- **Do** ricava i grigi nuovi dalla scala `n1`–`n10`, e i colori delle lastre dal marchio.

### Don't:
- **Don't** riportare una toolbar piena a tutta larghezza con il documento incassato sotto: è il modello che questo mondo rifiuta.
- **Don't** rimettere vetro con sfocatura sul filo ritirato: su pagina bianca sparisce.
- **Don't** riportare la barra con i gesti di lettura: rotella e tasti di scorrimento accendono al massimo la lettura di pagina.
- **Don't** colorare, invertire o scurire la pagina del documento per seguire il tema.
- **Don't** aggiungere una seconda durata o una seconda curva di movimento.
- **Don't** riempire d'accento un secondo pulsante nella stessa vista.
- **Don't** caricare font o altre risorse dalla rete: la CSP le blocca e il prodotto le esclude.
