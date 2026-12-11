// A small vector PDF renderer. Embedded DejaVu fonts keep exports portable and
// preserve Arabic names. All strings are encoded as glyphs, never PDF commands.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const fontRoot = existsSync(fileURLToPath(new URL('./fonts/DejaVuSans.ttf', import.meta.url))) ? fileURLToPath(new URL('./fonts/', import.meta.url)) : join(process.cwd(), 'server', 'fonts');
const forms = JSON.parse(readFileSync(join(fontRoot, 'arabic-forms.json')));
const utf16 = text => { const bytes = Buffer.from(String(text), 'utf16le'); bytes.swap16(); return bytes.toString('hex'); };
const fonts = new Map();
function fontData(bold) {
  if (fonts.has(bold)) return fonts.get(bold);
  const bytes = readFileSync(join(fontRoot, `DejaVuSans${bold ? '-Bold' : ''}.ttf`)), tables = {};
  for (let i = 0; i < bytes.readUInt16BE(4); i++) { const pos = 12 + i * 16; tables[bytes.toString('ascii', pos, pos + 4)] = bytes.readUInt32BE(pos + 8); }
  const units = bytes.readUInt16BE(tables.head + 18), metrics = bytes.readUInt16BE(tables.hhea + 34);
  const cmap = tables.cmap; let offset;
  for (let i = 0; i < bytes.readUInt16BE(cmap + 2); i++) { const p = cmap + 4 + i * 8, o = cmap + bytes.readUInt32BE(p + 4); if (bytes.readUInt16BE(o) === 4) offset = o; }
  if (!offset) throw new Error('PDF font has no Unicode character map.');
  const count = bytes.readUInt16BE(offset + 6) / 2, ends = offset + 14, starts = ends + count * 2 + 2, deltas = starts + count * 2, ranges = deltas + count * 2;
  const glyph = cp => { for (let i = 0; i < count; i++) { if (cp > bytes.readUInt16BE(ends + i * 2)) continue; if (cp < bytes.readUInt16BE(starts + i * 2)) return 0; const delta = bytes.readInt16BE(deltas + i * 2), range = bytes.readUInt16BE(ranges + i * 2); if (!range) return (cp + delta) & 65535; const gid = bytes.readUInt16BE(ranges + i * 2 + range + 2 * (cp - bytes.readUInt16BE(starts + i * 2))); return gid ? (gid + delta) & 65535 : 0; } return 0; };
  const width = gid => bytes.readUInt16BE(tables.hmtx + Math.min(gid, metrics - 1) * 4) * 1000 / units;
  const value = { bytes, glyph, width }; fonts.set(bold, value); return value;
}
function visualText(text) {
  // Shape Arabic letters into contextual presentation forms, then order each
  // Arabic phrase for PDF painting. ActualText retains the original Unicode.
  return String(text).replace(/[\u0600-\u06ff]+(?:[ \t]+[\u0600-\u06ff]+)*/g, phrase => {
    const letters = Array.from(phrase), shaped = letters.map((letter, i) => {
      const f = forms[letter.codePointAt(0)]; if (!f) return letter;
      const before = forms[letters[i - 1]?.codePointAt(0)], after = forms[letters[i + 1]?.codePointAt(0)];
      const left = before?.initial && f.final, right = f.initial && after?.final;
      return String.fromCodePoint(left && right && f.medial ? f.medial : left ? f.final : right ? f.initial : f.isolated);
    }); return shaped.reverse().join('');
  }).replace(/[\r\n\t]/g, ' ');
}
const palette = { ink: '#173b32', green: '#237453', muted: '#65766e', line: '#dce5df', pale: '#f2f6f3', lime: '#d3f7a0', white: '#ffffff' };
const rgb = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

export class DocumentPDF {
  constructor(title, subtitle, reference, generated = Date.now()) {
    this.title = title; this.subtitle = subtitle; this.reference = reference; this.generated = generated; this.pages = []; this.used = [new Map(), new Map()]; this.newPage();
  }
  rect(x, y, w, h, color) { this.page.push(`${rgb(color)} rg ${x} ${842 - y - h} ${w} ${h} re f`); }
  width(text, size = 10, bold = false) { const f = fontData(bold); return [...visualText(text)].reduce((sum, c) => sum + f.width(f.glyph(c.codePointAt(0))), 0) * size / 1000; }
  text(text, x, y, size = 10, color = palette.ink, bold = false) {
    const original = String(text ?? ''), f = fontData(bold), face = bold ? 1 : 0;
    const encoded = [...visualText(original)].map(c => { const cp = c.codePointAt(0), gid = f.glyph(cp); this.used[face].set(gid, cp); return gid.toString(16).padStart(4, '0'); }).join('');
    this.page.push(`/Span << /ActualText <feff${utf16(original)}> >> BDC BT /F${face} ${size} Tf ${rgb(color)} rg 1 0 0 1 ${x} ${842 - y - size} Tm <${encoded}> Tj ET EMC`);
  }
  wrap(text, width, size = 10, bold = false) {
    const lines = []; let line = '';
    for (const word of String(text ?? '').split(/\s+/)) {
      if (line && this.width(line + ' ' + word, size, bold) > width) { lines.push(line); line = ''; }
      if (this.width(word, size, bold) > width) { for (const char of word) { if (line && this.width(line + char, size, bold) > width) { lines.push(line); line = ''; } line += char; } }
      else line += (line ? ' ' : '') + word;
    } if (line || !lines.length) lines.push(line); return lines;
  }
  newPage() {
    this.page = []; this.pages.push(this.page);
    this.rect(0, 0, 595, 8, palette.green);
    this.rect(42, 33, 29, 29, palette.ink); this.text('C', 49, 35, 19, palette.lime, true);
    this.text('ChargeSpot', 81, 33, 21, palette.ink, true); this.text('EV CHARGING', 82, 60, 8, palette.muted);
    this.text('CS 1350  /  TEAM 4', 423, 40, 8, palette.muted, true);
    this.rect(42, 91, 511, 1, palette.line);
    this.text(this.title, 42, 112, 24, palette.ink, true);
    this.wrap(this.subtitle, 507, 9).forEach((line, i) => this.text(line, 43, 149 + i * 14, 9, palette.muted));
    this.y = 186;
  }
  ensure(height) { if (this.y + height > 766) { this.newPage(); return true; } return false; }
  note(text) { const lines = this.wrap(text, 481, 9); this.ensure(lines.length * 14 + 30); this.rect(42, this.y, 511, lines.length * 14 + 26, palette.pale); lines.forEach((line, i) => this.text(line, 57, this.y + 12 + i * 14, 9, palette.muted)); this.y += lines.length * 14 + 43; }
  section(title) { this.ensure(40); this.text(title, 42, this.y, 12, palette.ink, true); this.y += 28; }
  details(items) { for (const [label, value] of items) { const lines = this.wrap(value, 330, 10); this.ensure(Math.max(27, lines.length * 15 + 10)); this.text(label.toUpperCase(), 43, this.y + 1, 8, palette.muted); lines.forEach((line, i) => this.text(line, 204, this.y + i * 15, 10)); this.y += Math.max(27, lines.length * 15 + 10); } this.y += 12; }
  table(columns, rows, widths) {
    const drawHeader = () => { this.rect(42, this.y, 511, 29, palette.ink); let x = 49; columns.forEach((name, i) => { this.text(name, x, this.y + 9, 8, palette.white, true); x += widths[i]; }); this.y += 29; };
    this.ensure(60); drawHeader();
    for (let index = 0; index < rows.length; index++) {
      const cells = rows[index].map((cell, i) => this.wrap(cell, widths[i] - 15, 8));
      const height = Math.max(32, Math.max(...cells.map(c => c.length)) * 12 + 17);
      if (this.ensure(height + 2)) drawHeader();
      if (index % 2 === 0) this.rect(42, this.y, 511, height, palette.pale);
      let x = 49; cells.forEach((lines, i) => { lines.forEach((line, k) => this.text(line, x, this.y + 9 + k * 12, 8)); x += widths[i]; });
      this.y += height; this.rect(42, this.y - 1, 511, 0.5, palette.line);
    } this.y += 22;
  }
  total(label, amount) { this.ensure(79); this.rect(42, this.y, 511, 66, palette.ink); this.text(label, 59, this.y + 13, 9, palette.lime, true); this.text(amount, 59, this.y + 29, 22, palette.white, true); this.y += 86; }
  bytes() {
    const objects = [null]; const add = data => { objects.push(data); return objects.length - 1; };
    const stream = (data, dict = '') => { const zipped = deflateSync(data); return Buffer.concat([Buffer.from(`<< /Length ${zipped.length} /Filter /FlateDecode ${dict} >>\nstream\n`), zipped, Buffer.from('\nendstream')]); };
    const catalog = add(''), pageTree = add('');
    this.pages.forEach((commands, index) => {
      this.page = commands; this.rect(42, 791, 511, 1, palette.line);
      this.text(this.reference, 43, 803, 7, palette.muted);
      this.text(`Page ${index + 1} of ${this.pages.length}`, 476, 803, 7, palette.muted);
    });
    const fontRefs = [false, true].map((bold, face) => {
      const font = fontData(bold), name = bold ? 'DejaVuSans-Bold' : 'DejaVuSans';
      const file = add(stream(font.bytes, `/Length1 ${font.bytes.length}`));
      const descriptor = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [-1100 -500 2200 1500] /ItalicAngle 0 /Ascent 928 /Descent -236 /CapHeight 729 /StemV 80 /FontFile2 ${file} 0 R >>`);
      const widths = [...this.used[face].keys()].sort((a, b) => a - b).map(gid => `${gid} [${font.width(gid).toFixed(2)}]`).join(' ');
      const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity /DW 600 /W [${widths}] >>`);
      const mappings = [...this.used[face]].filter(([gid]) => gid).map(([gid, cp]) => `<${gid.toString(16).padStart(4, '0')}> <${utf16(String.fromCodePoint(cp))}>`);
      let cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n';
      for (let i = 0; i < mappings.length; i += 100) { const group = mappings.slice(i, i + 100); cmap += `${group.length} beginbfchar\n${group.join('\n')}\nendbfchar\n`; }
      cmap += 'endcmap CMapName currentdict /CMap defineresource pop end end';
      const unicode = add(stream(Buffer.from(cmap)));
      return add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${unicode} 0 R >>`);
    });
    const pages = this.pages.map((commands, index) => {
      const content = add(stream(Buffer.from(commands.join('\n'))));
      return add(`<< /Type /Page /Parent ${pageTree} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F0 ${fontRefs[0]} 0 R /F1 ${fontRefs[1]} 0 R >> >> /Contents ${content} 0 R >>`);
    });
    objects[catalog] = `<< /Type /Catalog /Pages ${pageTree} 0 R >>`; objects[pageTree] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(p => p + ' 0 R').join(' ')}] >>`;
    const info = add(`<< /Title <feff${utf16(this.title)}> /Author (ChargeSpot - CS 1350 Team 4) /Creator (ChargeSpot PDF export) >>`);
    const chunks = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets = [0]; let length = chunks[0].length;
    for (let i = 1; i < objects.length; i++) { offsets[i] = length; const chunk = Buffer.concat([Buffer.from(`${i} 0 obj\n`), Buffer.isBuffer(objects[i]) ? objects[i] : Buffer.from(objects[i]), Buffer.from('\nendobj\n')]); chunks.push(chunk); length += chunk.length; }
    chunks.push(Buffer.from(`xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${length}\n%%EOF\n`));
    return Buffer.concat(chunks);
  }
}

export const pdfDate = value => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) + ' (Riyadh)';
export function receiptPDF(payment, session, charger, user) {
  const pdf = new DocumentPDF('Payment receipt', 'SIMULATED TRANSACTION  /  No real money was transferred.', payment.id, payment.created_at);
  pdf.note('PAID - Payment confirmed in the ChargeSpot course prototype. This document is a demonstration receipt, not a tax invoice.');
  pdf.section('Transaction details');
  pdf.details([['Receipt number', payment.id], ['Payment date', pdfDate(payment.created_at)], ['Customer', user.name], ['Email', user.email], ['Station', charger.station_name], ['Location', charger.address], ['Charger', charger.label + ' / ' + charger.connector], ['Session', session.id], ['Charging window', pdfDate(session.start_at) + ' - ' + pdfDate(session.end_at)], ['Test payment method', 'Ending ' + payment.last4]]);
  pdf.table(['Description', 'Energy', 'Rate', 'Amount'], [['EV charging session', session.energy.toFixed(3) + ' kWh', 'SAR ' + (session.tariff / 100).toFixed(2), 'SAR ' + (payment.amount / 100).toFixed(2)]], [232, 90, 88, 101]);
  pdf.total('TOTAL PAID', 'SAR ' + (payment.amount / 100).toFixed(2));
  return pdf.bytes();
}

export function reportPDF(report) {
  const pdf = new DocumentPDF('Network usage report', `${report.period.toUpperCase()}  /  ${pdfDate(report.start)} - ${pdfDate(report.end)}`, 'ChargeSpot / Operations report');
  pdf.details([['Charging sessions', report.totals.sessions], ['Energy delivered', report.totals.kwh.toFixed(3) + ' kWh'], ['Collected revenue', 'SAR ' + report.totals.revenue.toFixed(2)]]);
  pdf.section('Station and charger performance');
  pdf.table(['Station / charger', 'Sessions', 'Energy (kWh)', 'Use (%)', 'Revenue (SAR)'], report.rows.map(r => [r.station + ' / ' + r.charger, r.sessions, r.kwh.toFixed(3), r.utilization.toFixed(1), r.revenue.toFixed(2)]), [203, 53, 86, 61, 108]);
  pdf.note(report.definition); pdf.note('All charging and payments in this course prototype are simulated. Revenue includes successful payments only.'); return pdf.bytes();
}
