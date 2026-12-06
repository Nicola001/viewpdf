// PDFium on the page's own thread: the fallback app.js loads (as motore.js) only when
// the render worker cannot be used. Kept out of renderer.js so the window starts sooner.
import { PDFiumLibrary } from "@hyzyla/pdfium";
self.ViewPDFMotore = { PDFiumLibrary };
