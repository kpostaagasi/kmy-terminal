// Küçük PDF metin okuyucusu (bağımlılıksız): TCMB anketi gibi Office'ten üretilmiş, şifresiz PDF'ler için. Saf mantık: ağ yok.
// Sayfaları ve sayfaya gömülü çizimleri (form) ayrı ayrı okur; metni konumuna göre satırlara dizer. Taranmış ya da şifreli PDF okunmaz.
import zlib from 'node:zlib';

const MAX = 30 * 1024 * 1024;
const inflate = (b) => zlib.inflateSync(b, { maxOutputLength: MAX, finishFlush: zlib.constants.Z_SYNC_FLUSH });

/** @returns {Map<number, {dict:string, data:Buffer|null}>} */
function objects(buf) {
  const s = buf.toString('latin1'), out = new Map(), re = /(\d+)\s+\d+\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length, end = s.indexOf('endobj', start), st = /stream\r?\n/g;
    st.lastIndex = start;
    const h = st.exec(s);
    if (h && (end < 0 || h.index < end)) {
      const dict = s.slice(start, h.index), from = h.index + h[0].length, len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let to = len ? from + Number(len[1]) : -1;
      if (to < 0 || !/^\s*endstream/.test(s.slice(to, to + 20))) to = s.indexOf('endstream', from);
      if (to < 0) break;
      let data = buf.subarray(from, to);
      if (/\/FlateDecode/.test(dict)) try { data = inflate(data); } catch { data = null; }
      out.set(Number(m[1]), { dict, data });
      if (data && /\/Type\s*\/ObjStm/.test(dict)) {
        const t = data.toString('latin1'), first = Number(/\/First\s+(\d+)/.exec(dict)?.[1]), head = t.slice(0, first).trim().split(/\s+/).map(Number);
        for (let i = 0; i + 1 < head.length; i += 2) out.set(head[i], { dict: t.slice(first + head[i + 1], i + 3 < head.length ? first + head[i + 3] : undefined), data: null });
      }
      re.lastIndex = to;
    } else { if (end < 0) break; out.set(Number(m[1]), { dict: s.slice(start, end), data: null }); re.lastIndex = end; }
  }
  return out;
}

/** Sözlükte bir anahtarın değeri: iç içe sözlük ya da başvuru çözülür. */
function sub(objs, dict, key) {
  const m = new RegExp(`/${key}\\s*(?:(\\d+)\\s+\\d+\\s+R|<<)`).exec(dict);
  if (!m) return null;
  if (m[1]) return objs.get(Number(m[1]))?.dict ?? null;
  let i = m.index + m[0].length, depth = 1;
  const from = i;
  while (i < dict.length && depth) { if (dict.startsWith('<<', i)) { depth++; i += 2; } else if (dict.startsWith('>>', i)) { depth--; i += 2; } else i++; }
  return dict.slice(from, i - 2);
}
const u16 = (hex) => (hex.match(/.{4}/g) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
function cmap(text) {
  const map = new Map();
  for (const [, b] of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const [, a, v] of b.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(a, 16), u16(v));
  for (const [, b] of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const [, a, z, v, arr] of b.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]*)>|\[([^\]]*)\])/g)) {
    const lo = parseInt(a, 16), hi = Math.min(parseInt(z, 16), lo + 65535), list = arr && [...arr.matchAll(/<([0-9A-Fa-f]*)>/g)].map((x) => u16(x[1]));
    for (let c = lo; c <= hi; c++) map.set(c, list ? list[c - lo] ?? '' : u16(v.slice(0, -4)) + String.fromCharCode(parseInt(v.slice(-4), 16) + c - lo));
  }
  return map;
}
function fonts(objs, dict) {
  const res = sub(objs, dict, 'Resources'), list = res && sub(objs, res, 'Font'), out = {};
  for (const [, name, id] of (list || '').matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
    const f = objs.get(Number(id))?.dict || '', u = /\/ToUnicode\s+(\d+)/.exec(f), data = u && objs.get(Number(u[1]))?.data;
    out[name] = { wide: /\/Type0/.test(f), map: data ? cmap(data.toString('latin1')) : null };
  }
  return out;
}

const TOKEN = /\s*(?:(%[^\r\n]*)|(<<|>>)|<([0-9A-Fa-f\s]*)>|\(((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*)\)|(\[)|(\])|\/([^\s/<>[\]()%]*)|([-+]?(?:\d+\.?\d*|\.\d+))(?=[\s/<>[\]()%]|$)|([^\s/<>[\]()%]+))/y;
const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
const literal = (s) => s.replace(/\\(?:([0-7]{1,3})|\r?\n|([\s\S]))/g, (_, o, c) => (o ? String.fromCharCode(parseInt(o, 8)) : c ? ESC[c] ?? c : ''));
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];

/** İçerik akışındaki metin parçaları: { x, y, size, text } */
function runs(data, fnt) {
  const s = data.toString('latin1'), out = [], stack = [], I = [1, 0, 0, 1, 0, 0];
  let ctm = I, tm = I, line = I, font = null, size = 0, lead = 0, args = [], arr = null, m;
  const decode = (v) => {
    const raw = v.hex != null ? v.hex.replace(/\s/g, '') : Buffer.from(v.str, 'latin1').toString('hex'), w = font?.wide ? 4 : 2;
    return (raw.match(new RegExp(`.{${w}}`, 'g')) || []).map((h) => { const c = parseInt(h, 16); return font?.map?.get(c) ?? (font?.wide ? '' : String.fromCharCode(c)); }).join('');
  };
  const show = (parts) => {
    const text = parts.map((p) => (typeof p === 'number' ? (p < -200 ? ' ' : '') : decode(p))).join(''), p = mul(tm, ctm);
    if (text) out.push({ x: p[4], y: p[5], size: Math.abs(size * (p[3] || p[1])) || 1, text });
  };
  const move = (x, y) => { line = mul([1, 0, 0, 1, x, y], line); tm = line; };
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length && (m = TOKEN.exec(s))) {
    const [, , , hex, str, open, close, name, numb, op] = m, val = hex != null ? { hex } : str != null ? { str: literal(str) } : numb != null ? Number(numb) : name != null ? { name } : null;
    if (open) { arr = []; continue; }
    if (close) { args.push(arr || []); arr = null; continue; }
    if (val != null) { (arr || args).push(val); continue; }
    if (!op) continue;
    const n = args.filter((x) => typeof x === 'number');
    if (op === 'q') stack.push(ctm); else if (op === 'Q') ctm = stack.pop() || ctm;
    else if (op === 'cm' && n.length === 6) ctm = mul(n, ctm);
    else if (op === 'BT') { tm = I; line = I; } else if (op === 'Tf') { font = fnt[args[0]?.name] || null; size = n[0] || 0; }
    else if (op === 'Tm' && n.length === 6) { line = n; tm = n; } else if (op === 'Td') move(n[0], n[1]);
    else if (op === 'TD') { lead = -n[1]; move(n[0], n[1]); } else if (op === 'TL') lead = n[0]; else if (op === 'T*') move(0, -lead);
    else if (op === 'Tj') show(args.slice(-1)); else if (op === 'TJ') show(args.at(-1) || []);
    else if (op === "'" || op === '"') { move(0, -lead); show(args.slice(-1)); }
    args = [];
  }
  return out;
}
/** Aynı yükseklikteki parçalar bir satırdır; soldan sağa dizilir. Parçalar boşlukla ayrılır; yalnız bitişik rakam parçaları ("2" + "9,93") birleştirilir. */
function lines(rs) {
  const rows = [];
  for (const r of rs) { const row = rows.find((w) => Math.abs(w.y - r.y) < Math.min(w.size, r.size) * 0.4); if (row) row.runs.push(r); else rows.push({ y: r.y, size: r.size, runs: [r] }); }
  return rows.sort((a, b) => b.y - a.y).map((w) => w.runs.sort((a, b) => a.x - b.x).reduce((s, r, i, a) => { const p = a[i - 1]; const joined = p && /[\d,]$/.test(p.text) && /^[\d,]/.test(r.text) && r.x - p.x < (p.text.length * 0.65 + 0.1) * p.size; return s + (p && !joined ? ' ' : '') + r.text; }, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** @param {Buffer} buf @returns {string[][]} her sayfa ve gömülü çizim için satırlar */
export function pdfLines(buf) {
  if (buf.length > MAX || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('PDF okunamadı');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(buf.toString('latin1'))) throw new Error('Şifreli PDF okunamaz');
  const objs = objects(buf), out = [];
  for (const [, o] of objs) {
    let data = null;
    if (/\/Type\s*\/Page(?![a-zA-Z])/.test(o.dict)) {
      const c = /\/Contents\s*(?:\[([^\]]*)\]|(\d+)\s+\d+\s+R)/.exec(o.dict), ids = c ? (c[2] ? [c[2]] : [...c[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((x) => x[1])) : [];
      data = Buffer.concat(ids.flatMap((i) => { const d = objs.get(Number(i))?.data; return d ? [d, Buffer.from('\n')] : []; }));
    } else if (/\/Subtype\s*\/Form/.test(o.dict)) data = o.data;
    if (!data?.length) continue;
    const l = lines(runs(data, fonts(objs, o.dict)));
    if (l.length) out.push(l);
  }
  return out;
}
