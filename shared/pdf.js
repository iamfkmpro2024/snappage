// SnapPage — écriture d'un PDF minimal (une image JPEG par page, DCTDecode). Aucune dépendance.

const enc = new TextEncoder();
const hexText = (s) => {
  let h = '<FEFF';
  const t = String(s);
  for (let i = 0; i < t.length; i++) h += t.charCodeAt(i).toString(16).padStart(4, '0');
  return h + '>';
};

/**
 * pages : [{ jpeg: Uint8Array, w: largeur px de l'image, h: hauteur px, ptW, ptH: taille de la page en points }]
 * Retourne un Blob application/pdf.
 */
export function buildPdf(pages, { title = 'SnapPage', author = 'SnapPage' } = {}) {
  const parts = [];
  let size = 0;
  const offsets = [];
  const push = (d) => {
    const b = typeof d === 'string' ? enc.encode(d) : d;
    parts.push(b);
    size += b.length;
  };
  const begin = (n) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
  };

  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // %PDF-1.4 + octets binaires

  const n = pages.length;
  const kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  begin(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const date = `D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  begin(3);
  push(`<< /Title ${hexText(title)} /Author ${hexText(author)} /Producer (SnapPage) /Creator (SnapPage) /CreationDate (${date}) >>\nendobj\n`);

  pages.forEach((p, i) => {
    const pageN = 4 + i * 3;
    const imgN = pageN + 1;
    const conN = pageN + 2;
    const W = +p.ptW.toFixed(2);
    const H = +p.ptH.toFixed(2);
    begin(pageN);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgN} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${conN} 0 R >>\nendobj\n`);
    begin(imgN);
    push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    push('\nendstream\nendobj\n');
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q\n`;
    begin(conN);
    push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
  });

  const total = 4 + n * 3;
  const xref = size;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** Taille de page en points pour une image : 1 px CSS = 0,75 pt, plafonné à 14 400 pt (limite des lecteurs PDF). */
export function pageSize(wPx, hPx, scale = 1) {
  let ptW = (wPx / scale) * 0.75;
  let ptH = (hPx / scale) * 0.75;
  const m = Math.max(ptW, ptH);
  if (m > 14400) {
    ptW *= 14400 / m;
    ptH *= 14400 / m;
  }
  return { ptW, ptH };
}
