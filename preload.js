const { contextBridge, ipcRenderer } = require('electron');

// Development-only values: main passes them only when the app isn't packaged.
const testArg = (name) => {
  const a = process.argv.find(x => x.startsWith('--' + name + '='));
  return a ? a.slice(name.length + 3) : null;
};

contextBridge.exposeInMainWorld('pdfview', {
  openDialog: () => ipcRenderer.invoke('open-dialog'),
  getWasm: () => ipcRenderer.invoke('get-wasm'),
  rereadPdf: (p) => ipcRenderer.invoke('reread-pdf', p),
  closeWindow: () => ipcRenderer.send('close-window'),
  onCloseTab: (cb) => ipcRenderer.on('close-tab', () => cb()),
  defaultStatus: () => ipcRenderer.invoke('default-status'),
  defaultOpen: () => ipcRenderer.invoke('default-open'),
  defaultSnooze: () => ipcRenderer.invoke('default-snooze'),
  testZoom: testArg('vp-test-zoom'),
  testClass: testArg('vp-test-class'),
  onPdfOpening: (cb) => ipcRenderer.on('pdf-opening', (_e, name) => cb(name)),
  onPdfBytes: (cb) => ipcRenderer.on('pdf-bytes', (_e, name, bytes, filePath) => cb(name, bytes, filePath)),
  onPdfError: (cb) => ipcRenderer.on('pdf-error', (_e, msg) => cb(msg))
});
