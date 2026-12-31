// Eski Excel (.xls, BIFF5/8) dosyasının ilk görünür sayfası → hücre tablosu. Bağımlılıksız, salt okunur.
// Garanti BBVA ve İş Bankası hesap hareketlerini bu biçimde verir. Formül çalıştırılmaz; yalnız kayıtlı değer okunur.

const END = 0xfffffffa; // bu ve üstü: zincir sonu / boş sektör

/** OLE2 kabından "Workbook" akışını çıkarır. */
function workbook(buf) {
  if (buf.readUInt32LE(0) !== 0xe011cfd0) throw new Error('OLE değil');
  const size = 1 << buf.readUInt16LE(30), mini = 1 << buf.readUInt16LE(32), cutoff = buf.readUInt32LE(56);
  if (![512, 4096].includes(size) || mini !== 64) throw new Error('sektör');
  const max = Math.ceil(buf.length / size), sector = (n) => buf.subarray((n + 1) * size, (n + 2) * size);
  const difat = Array.from({ length: 109 }, (_, i) => buf.readUInt32LE(76 + i * 4));
  for (let s = buf.readUInt32LE(68), k = 0; s < END && k < max; k++) { const b = sector(s); for (let i = 0; i < size - 4; i += 4) difat.push(b.readUInt32LE(i)); s = b.readUInt32LE(size - 4); }
  const fat = difat.filter((s) => s < END).slice(0, max).flatMap((s) => { const b = sector(s), a = []; for (let i = 0; i + 4 <= b.length; i += 4) a.push(b.readUInt32LE(i)); return a; });
  const chain = (start, table, get, limit) => { const out = []; for (let s = start; s < END; s = table[s]) { if (s === undefined || out.length > limit) throw new Error('zincir'); out.push(get(s)); } return Buffer.concat(out); };
  const read = (s) => chain(s, fat, sector, max);
  const dir = read(buf.readUInt32LE(48)), entries = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) entries.push({ name: dir.toString('utf16le', p, p + Math.max(0, Math.min(64, dir.readUInt16LE(p + 64)) - 2)), type: dir[p + 66], start: dir.readUInt32LE(p + 116), size: dir.readUInt32LE(p + 120) });
  const wb = entries.find((e) => e.type === 2 && /^(workbook|book)$/i.test(e.name)), root = entries.find((e) => e.type === 5);
  if (!wb) throw new Error('çalışma kitabı yok');
  if (wb.size >= cutoff) return read(wb.start).subarray(0, wb.size);
  const small = read(root.start), mf = read(buf.readUInt32LE(60)), table = [];
  for (let i = 0; i + 4 <= mf.length; i += 4) table.push(mf.readUInt32LE(i));
  return chain(wb.start, table, (s) => small.subarray(s * mini, (s + 1) * mini), table.length).subarray(0, wb.size);
}

/** Ortak metin tablosu (SST). Metin bir CONTINUE kaydına taşarsa yeni kayıt kendi sıkıştırma baytıyla başlar. */
function sharedStrings(chunks) {
  let c = 0, p = 8;
  const left = () => chunks[c].length - p;
  const next = () => { if (++c >= chunks.length) throw new Error('metin tablosu'); p = 0; };
  const skip = (n) => { while (n > 0) { if (!left()) next(); const k = Math.min(n, left()); p += k; n -= k; } };
  const total = chunks[0].readUInt32LE(4), out = [];
  while (out.length < total) {
    if (!left()) next();
    let n = chunks[c].readUInt16LE(p), flag = chunks[c][p + 2], s = ''; p += 3;
    const runs = flag & 8 ? chunks[c].readUInt16LE(p) : 0; if (flag & 8) p += 2;
    const ext = flag & 4 ? chunks[c].readUInt32LE(p) : 0; if (flag & 4) p += 4;
    while (n > 0) {
      if (!left()) { next(); flag = chunks[c][p++]; }
      const w = flag & 1 ? 2 : 1, k = Math.min(n, Math.floor(left() / w));
      if (!k) throw new Error('metin');
      s += chunks[c].toString(w === 2 ? 'utf16le' : 'latin1', p, p + k * w); p += k * w; n -= k;
    }
    skip(runs * 4 + ext);
    out.push(s);
  }
  return out;
}

const rk = (v) => { let n; if (v & 2) n = v >> 2; else { const b = Buffer.alloc(8); b.writeInt32LE(v & ~3, 4); n = b.readDoubleLE(0); } return v & 1 ? n / 100 : n; };

/** @returns {any[][]} */
export function xlsRows(file) {
  let locked = false;
  try {
    const b = workbook(file), v8 = b.readUInt16LE(4) === 0x0600, rows = [];
    const str = (d, p) => { const n = d.readUInt16LE(p); return !v8 ? new TextDecoder('windows-1254').decode(d.subarray(p + 2, p + 2 + n)) : d[p + 2] & 1 ? d.toString('utf16le', p + 3, p + 3 + n * 2) : d.toString('latin1', p + 3, p + 3 + n); };
    const put = (r, c, v) => { (rows[r] ??= [])[c] = v; };
    let sst = [], sheet = null;
    const each = (at, fn) => { for (let p = at; p + 4 <= b.length;) { const t = b.readUInt16LE(p), n = b.readUInt16LE(p + 2), d = b.subarray(p + 4, p + 4 + n); if (t === 0x0a) return; fn(t, d, p + 4 + n); p += 4 + n; } };
    each(0, (t, d, after) => {
      if (t === 0x2f) { locked = true; throw new Error('parolalı'); }
      if (t === 0x22 && d.readUInt16LE(0) === 1) throw new Error('1904 tarih düzeni');
      if (t === 0x85 && sheet == null && d[4] === 0 && d[5] === 0) sheet = d.readUInt32LE(0);
      if (t === 0xfc) { const chunks = [d]; for (let p = after; b.readUInt16LE(p) === 0x3c; p += 4 + b.readUInt16LE(p + 2)) chunks.push(b.subarray(p + 4, p + 4 + b.readUInt16LE(p + 2))); sst = sharedStrings(chunks); }
    });
    if (sheet == null) throw new Error('sayfa yok');
    let formula = null;
    each(sheet, (t, d) => {
      if (t === 0xfd) put(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
      else if (t === 0x203) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readDoubleLE(6));
      else if (t === 0x27e) put(d.readUInt16LE(0), d.readUInt16LE(2), rk(d.readInt32LE(6)));
      else if (t === 0xbd) for (let i = 4, c = d.readUInt16LE(2); i + 6 <= d.length - 2; i += 6, c++) put(d.readUInt16LE(0), c, rk(d.readInt32LE(i + 2)));
      else if (t === 0x204) put(d.readUInt16LE(0), d.readUInt16LE(2), str(d, 6));
      else if (t === 0x06) { formula = [d.readUInt16LE(0), d.readUInt16LE(2)]; if (d.readUInt16LE(12) !== 0xffff) put(...formula, d.readDoubleLE(6)); }
      else if (t === 0x207 && formula) put(...formula, str(d, 0));
    });
    return Array.from(rows, (r) => Array.from(r || [], (x) => x ?? ''));
  } catch (e) { throw new Error(locked ? 'Dosya parolalı; Excel’de parolasını kaldırıp yeniden yükle' : 'XLS dosyası okunamadı', { cause: e }); }
}
