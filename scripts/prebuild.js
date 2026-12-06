// Copies the runtime assets that come from npm packages next to the app.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const pkg = (p) => path.join(root, "node_modules", p);

// pdfium.wasm is copied with one change: its function table may grow. The build of
// @hyzyla/pdfium fixes the table's maximum to its initial size, so JavaScript cannot
// add the one function PDFium needs to read a document piece by piece
// (FPDF_LoadCustomDocument's m_GetBlock, see src/worker.js). Only the table's limits
// change, nothing else in the module: the code and data sections are copied as they are.
function growableTable(buf){
  const leb = (b, i) => { let r = 0, s = 0, x; do { x = b[i++]; r |= (x & 0x7f) << s; s += 7; } while(x & 0x80); return [r >>> 0, i]; };
  const enc = (n) => { const o = []; do { let x = n & 0x7f; n >>>= 7; if(n) x |= 0x80; o.push(x); } while(n); return Buffer.from(o); };
  if(buf.readUInt32LE(0) !== 0x6d736100) throw new Error("pdfium.wasm: non è un modulo WebAssembly");
  const out = [buf.subarray(0, 8)];
  let i = 8, patched = 0;
  while(i < buf.length){
    const id = buf[i];
    const [size, p] = leb(buf, i + 1);
    const end = p + size;
    if(id === 4){                                   // table section
      let [count, j] = leb(buf, p);
      const parts = [enc(count)];
      for(let k = 0; k < count; k++){
        const reftype = buf[j++];
        const flag = buf[j++];
        let min, max; [min, j] = leb(buf, j);
        if(flag & 1) [max, j] = leb(buf, j);
        parts.push(Buffer.from([reftype, 0x00]), enc(min));   // no maximum
        if(flag & 1) patched++;
      }
      if(j !== end) throw new Error("pdfium.wasm: sezione tabelle inattesa");
      const body = Buffer.concat(parts);
      out.push(Buffer.from([id]), enc(body.length), body);
    }else{
      out.push(buf.subarray(i, end));
    }
    i = end;
  }
  return { wasm: Buffer.concat(out), patched };
}
const original = fs.readFileSync(pkg("@hyzyla/pdfium/dist/pdfium.wasm"));
const { wasm, patched } = growableTable(original);
if(!WebAssembly.validate(wasm)) throw new Error("pdfium.wasm: il modulo corretto non è valido");
fs.writeFileSync(path.join(root, "pdfium.wasm"), wasm);
console.log(`pdfium.wasm: ${patched} tabella/e rese estendibili (${original.length} -> ${wasm.length} byte)`);

fs.mkdirSync(path.join(root, "fonts"), { recursive: true });
fs.copyFileSync(pkg("@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2"), path.join(root, "fonts/manrope-latin-wght-normal.woff2"));
fs.copyFileSync(pkg("@fontsource-variable/manrope/LICENSE"), path.join(root, "fonts/OFL.txt"));
