import {cpSync,mkdirSync} from "node:fs";
mkdirSync("public/pdfjs",{recursive:true});
const s="node_modules/pdfjs-dist/";
cpSync(s+"build/pdf.worker.min.mjs","public/pdfjs/pdf.worker.min.mjs");
for(const d of ["cmaps","standard_fonts"]) cpSync(s+d,"public/pdfjs/"+d,{recursive:true});
