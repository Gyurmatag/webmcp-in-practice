import 'server-only';

/**
 * A tiny, dependency-free PDF writer: Helvetica-Bold headings, Courier body lines.
 * Deterministic output (no timestamps), so the same statement gives the same bytes.
 */
export interface PdfLine {
  text: string;
  bold?: boolean;
  /** Courier-Bold, for table headers over monospace columns */
  monoBold?: boolean;
  size?: number;
  gap?: number;
}

const ascii = (s: string) =>
  s
    .replace(/[−–—]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/([\\()])/g, '\\$1');

export function renderPdf(pages: PdfLine[][]): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add('');
  const pagesObj = add('');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const mono = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const monoBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const kids: number[] = [];

  for (const lines of pages) {
    let y = 800;
    const ops: string[] = ['BT'];
    for (const line of lines) {
      const size = line.size ?? 9;
      y -= (line.gap ?? 0) + size + 3;
      ops.push(`/${line.bold ? 'F1' : line.monoBold ? 'F3' : 'F2'} ${size} Tf 1 0 0 1 48 ${y} Tm (${ascii(line.text)}) Tj`);
    }
    ops.push('ET');
    const stream = ops.join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /Font << /F1 ${bold} 0 R /F2 ${mono} 0 R /F3 ${monoBold} 0 R >> >> >>`),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
