# ViewPDF — tutte le modifiche dall'inizio

Le modifiche sono in ordine di data, una per riga. Dove c'è stata una misura, il numero è riportato accanto.

## 30/08/2026 — Recupero e primo giro di ottimizzazioni (Electron)
1. Recuperato il progetto dagli zip delle chat; build e avvio verificati.
2. Scelto PDFium come motore invece di MuPDF, per la licenza: Apache invece di AGPL.
3. Il motore `pdfium.wasm` non è più incorporato in base64 ma è un file a parte: i file dell'app passano da 5,6 + 5,6 MB a 280 + 260 KB.
4. Corretto un errore di memoria grave: le pagine del motore venivano riusate dopo essere state liberate.
5. Tolto un disegno doppio identico sugli schermi ad alta densità.
6. Ricerca delle pagine visibili molto più veloce, con una ricerca binaria invece di scorrerle tutte.
7. Il worker grafico riparte da solo se si blocca, fino a 2 volte; poi entra in funzione il motore di riserva.
8. Tolta una copia superflua dei pixel nel worker.
9. Disegno "a finestra" a zoom alto: si disegna solo la zona visibile, così la memoria resta costante.
10. Il PDF non resta più copiato in RAM: in caso di errore si rilegge dal disco.
11. Il motore viene letto in anticipo, già all'avvio.
12. Electron aggiornato dalla 33 alla 44.

## 02/09/2026 — Primo restyle
13. Tema chiaro o scuro automatico, barra a pillola, schermata vuota con le scorciatoie.
14. Nome "ViewPDF" e primo logo ("Occhio").

## 04/11/2026 — Vetro HUD
15. Nuovo stile Vetro HUD: il documento occupa tutta la finestra e la barra di vetro si ritira dopo 2 s.
16. Logo nuovo a V, fatto di due fogli di vetro.
17. Font Manrope incluso nell'app.
18. Prima pagina pronta in ~230 ms invece di ~400.
19. Un file rotto non blocca più il motore.
20. Avviso "Imposta come predefinita", registrazione tra le app predefinite di Windows, installazione per tutti gli utenti.

## 19/11/2026 — Debug profondo (14 difetti corretti)
21. Ogni apertura perdeva 0,4 MB di memoria: corretto.
22. I campi compilati dei moduli ora si vedono.
23. L'annullamento dei disegni superati ora funziona davvero: il worker esegue un disegno per volta, con priorità.
24. All'apertura si leggono le misure di tutte le pagine, così lo zoom non salta più.
25. Con zoom, Adatta e ridimensionamento della finestra la posizione di lettura resta ferma.
26. Corretti anche:
    - doppio clic bloccato;
    - tasti che smettevano di rispondere;
    - Ctrl+R che ricaricava la finestra;
    - scorrimento orizzontale col tocco;
    - Adatta che usciva di 12 px;
    - PDF senza pagine.

## 21/11/2026
27. Nell'app solo le lingue italiano e inglese: installer da 111 a 102 MB.
28. Corretto il nome lungo che compariva in "Apri con".

## 05/12/2026 — Schede e nascita della versione Tauri
29. Schede: ogni PDF ha la sua e ricorda zoom e punto di lettura. Scorciatoie Ctrl+Tab, Ctrl+1…9 e Ctrl+W.
30. Aggiornati Electron (45) ed electron-builder (26), più gli aggiornamenti di sicurezza degli strumenti di build.
31. Nuova versione Tauri: installer da 3 MB contro i 110 MB di Electron.
32. La × delle schede è ora rosso mattone tenue.
33. Rust e Tauri aggiornati all'ultima versione.
34. Debug completo della Tauri con 59 controlli. Corretti:
    - download che erano possibili;
    - finestra che non si apriva centrata;
    - F11 che non funzionava dopo l'uscita dallo schermo intero.
35. **PDF passati in memoria condivisa** invece che sul canale di Tauri: 150 MB in **0,17 s** invece di 1,4 s.
36. **Disabilitata l'accelerazione grafica hardware (`--disable-gpu`)**: con un PDF la RAM scende da 302 a **189 MB**, con la stessa fluidità.
37. **Memoria bassa con la finestra ridotta a icona**: in Gestione attività da ~270–450 a **7–57 MB**.
38. **Lettura a pezzi dei PDF**, come fa Acrobat. Con 3 PDF, di cui uno da 150 MB, la RAM scende da 511 a **188 MB**; il file da 150 MB si apre in 135 ms.

## 06/12/2026 — Avvio più rapido
39. Il primo script della pagina fa partire subito il motore e l'apertura dei file.
40. Il motore arriva in memoria condivisa e il worker lo riceve già compilato. Prima, passando dal programma, bloccava i comandi per ~40 ms.
41. Il motore di riserva si carica solo quando serve: la pagina passa da 314 a **51 KB**.
42. **Tolto il font di sistema Segoe UI Variable** (1,85 MB, caricato 3 volte) e Manrope caricato in anticipo: la prima impaginazione scende da 56 a **6,5 ms**.
43. I file della pagina non sono più compressi dentro l'exe: avvio più rapido e installer da 2,8 MB.
44. Risultato: pagina pronta in **80 ms** invece di 135. Tempo di apertura del manuale, del PDF da 300 pagine e del file da 150 MB: da 0,73 / 0,63 / 0,61 s a **0,58 / 0,54 / 0,51 s**.
45. Confronto con Adobe Acrobat:
    - apertura: Acrobat 0,67 / 0,49 / 0,32 s;
    - 3 PDF aperti insieme: ViewPDF 0,73 s, Acrobat 1,11 s;
    - RAM: ViewPDF 167–204 MB, Acrobat 203–335 MB.

## 06/12/2026 — Avvio rapido e vetro senza sfocatura
46. **Avvio rapido residente**, acceso di serie e con interruttore: un PDF aperto da Esplora risorse compare in **120–220 ms** invece di ~510 ms.
47. La X nasconde la finestra invece di chiuderla. Da nascosta usa **68 MB** e la CPU resta a 0%.
48. La scheda vuota non lampeggia più mentre arriva un PDF.
49. **Vetro senza sfocatura**: **−12% di CPU** durante lo scorrimento, con la stessa fluidità.

## 19/12/2026 — Solo Tauri su GitHub
50. Tolta dal repository la versione Electron: il progetto continua solo con Tauri. Le voci e le misure su Electron qui sotto e sopra restano come storia.

---

# Confronti e statistiche

Tutte le misure sono state fatte su questo PC. "RAM" è la memoria privata dei processi dell'app, salvo dove è indicato Gestione attività.

## Confronto con Adobe Acrobat (06/12/2026, 2 giri)
Il tempo va dal lancio dell'app al titolo del documento nella finestra. La RAM è misurata 5 s dopo l'apertura, la CPU a riposo nei 10 s successivi.

| Caso | ViewPDF prima dei ritocchi | ViewPDF attuale | Adobe Acrobat |
|---|---|---|---|
| Manuale 1,2 MB, apertura | 0,81 / 0,65 s | **0,60 / 0,56 s** | 1,65 / 0,67 s |
| PDF 300 pagine, apertura | 0,66 / 0,60 s | **0,52 / 0,56 s** | 0,51 / 0,47 s |
| PDF 150 MB, apertura | 0,62 / 0,60 s | **0,49 / 0,52 s** | 0,32 / 0,32 s |
| Tutti e 3 insieme (con 1,5 s di pausa fra un file e l'altro) | 3,83 / 3,76 s | **3,77 / 3,69 s** | 4,10 / 4,12 s |
| RAM, manuale | 185–187 MB | 181–186 MB | 233–243 MB |
| RAM, 300 pagine | 178 MB | **167 MB** | 270–272 MB |
| RAM, 150 MB | 178–179 MB | **171–172 MB** | 203–205 MB |
| RAM, tutti e 3 | 193–217 MB | **201–204 MB** | 327–335 MB |
| CPU a riposo | 0,2–6 % | **0–2,5 %** | 4–21 % |
| Processi | 7 | 7 | 1–2 |

Nel caso "tutti e 3 insieme", tolte le pause, il tempo vero è 0,73 s per ViewPDF e 1,11 s per Acrobat.

Con l'avvio rapido acceso (lo stato normale) l'apertura da Esplora risorse scende a **0,12–0,22 s**: più veloce di Acrobat in tutti i casi.

## Primo confronto RAM con Acrobat (05/12/2026, prima delle ottimizzazioni)
| | 1 PDF | 3 PDF |
|---|---|---|
| ViewPDF Tauri all'inizio | 302 MB | 606 MB |
| Dopo `--disable-gpu` | 189 MB | 356 MB |
| Dopo la lettura a pezzi | — | **188 MB** (con il file da 150 MB) |
| Adobe Acrobat | 234 MB | 340 MB |

All'epoca Acrobat partiva in 0,74 s e apriva il file da 150 MB in 0,11 s.

## Velocità di lettura dei file
| Metodo | 150 MB |
|---|---|
| Canale normale di Tauri (~100 MB/s) | 1,4 s |
| Memoria condivisa | 0,17 s |
| Lettura a pezzi (si legge solo quello che serve) | **0,135 s** |

## Avvio (tempi interni della pagina)
| Fase | Prima | Dopo |
|---|---|---|
| WebView2 prima che esista la pagina | ~380 ms | ~380 ms (non si può toccare senza l'avvio rapido) |
| Pagina pronta | ~135 ms | **~80 ms** |
| Prima impaginazione (font) | 56 ms | **6,5 ms** |
| Comandi fermi mentre arriva il motore | ~40 ms | **0** |
| File della pagina (`renderer.js`) | 314 KB | **51 KB** |
| Exe | 5,5 MB | 8 MB (file non compressi, più veloce da leggere) |
| Installer | 3,1 MB | **2,8 MB** |

## Avvio rapido (verificato sulla versione installata, lanciando da Esplora risorse)
| | Valore |
|---|---|
| Apertura PDF con l'app residente | **0,12–0,22 s** (tempo interno della pagina 64–110 ms) |
| Apertura senza avvio rapido | ~0,51 s |
| Primo avvio a freddo | 0,66 s |
| Memoria da nascosta, in Gestione attività | 67–71 MB |
| Memoria privata da nascosta | 109–118 MB |
| CPU da nascosta | 0 % |

## Finestra ridotta a icona
| | Gestione attività |
|---|---|
| Prima | 270–450 MB |
| Con il livello di memoria basso | **7–57 MB** (si riprende in 3 ms) |

## CPU durante lo scorrimento
- Senza scheda video (`--disable-gpu`) la CPU è circa +75% rispetto a prima, ma la fluidità è uguale e la RAM ben più bassa.
- Il vetro senza sfocatura recupera **−12%** (6 giri: da 14,8 a 13,0 s di CPU).
- Peso della grafica personalizzata: solo la sfocatura costava qualcosa (~11%). I font e il resto non hanno un costo misurabile.

### Scorrimento e zoom (manuale, 10.000 px in 5 s, 3 giri)
| Zoom | CPU per il tratto | Uso medio | Scatti |
|---|---|---|---|
| 113% | 2,1 s | ~0,4 core | 0 |
| 234% (adatta alla larghezza) | 3,6 s | ~0,7 core | 0 |
| 486% | 7,6 s | ~1,5 core | 0–1 |
| 600% (massimo) | 7,9 s | ~1,6 core | 0–1 |

Più zoom vuol dire più CPU, per tre motivi:
- ci sono più pixel da disegnare;
- oltre ~5 milioni di pixel per pagina si passa al disegno "a finestra", che si rifà mentre si scorre;
- le pagine già viste vengono ridisegnate.

## Dimensioni
| | Electron | Tauri |
|---|---|---|
| Installer | 110 MB (102 MB con solo italiano e inglese) | **2,8 MB** |
| Exe | 239 MB | **7,7 MB** |

## Vie di riserva
Ce ne sono quattro (motore sul thread della pagina, worker che scarica da sé il motore, lettura intera invece che a pezzi, canale IPC invece della memoria condivisa). Nell'uso normale **non se ne attiva nessuna** e non pesano: vengono caricate solo in caso di guasto.

## Collaudi superati
| Collaudo | Esito |
|---|---|
| Prove base (schede, PDF colorati) | 35/35 |
| Lettura a pezzi | 13/13 |
| Debug completo | 59/59 |
| Avvio rapido | 17/18 (la "sospensione" non si può verificare con gli strumenti di prova collegati; CPU 0% da nascosta) |
| Electron | 33/33 |

---

# Dove trovare i file .exe

| Cosa | Percorso |
|---|---|
| **ViewPDF Tauri installato** (quello in uso) | `C:\Program Files\ViewPDF\Tauri\ViewPDF.exe` |
| Installer Tauri attuale | `C:\Users\ngiov\OneDrive\Documenti\viewpdf\dist-tauri\ViewPDF Tauri Setup 1.0.0.exe` |
| Installer Tauri di prima (backup) | stessa cartella `dist-tauri`, file `... - prima dei pezzi.exe`, `... - prima dei ritocchi di avvio.exe`, `... - prima dell'avvio rapido.exe` |

---

## Come tornare indietro, se serve
- `"aPezzi": false` in `%APPDATA%\it.viewpdf.tauri\prefs.json` rimette la lettura del file intero.
- `"avvioRapido": false` nello stesso file spegne l'avvio rapido.
- I sorgenti di prima sono in `backup-prima-dei-pezzi` e in `backup-prima-avvio-rapido`.
- Gli installer di prima sono in `dist-tauri`:
  - `... - prima dei pezzi.exe`
  - `... - prima dei ritocchi di avvio.exe`
  - `... - prima dell'avvio rapido.exe`
