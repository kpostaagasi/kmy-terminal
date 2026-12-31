// Banka/kart ekstresi: CSV, XLS ve XLSX okuma, satırları harcamaya çevirme, kategori önerme. Saf mantık: ağ ve veritabanı yok.
// PDF burada okunmaz; onu sohbet asistanı okur ve satırları import_statement aracıyla gönderir.
import zlib from 'node:zlib';
import { trFold } from './fold.js';
import { maskDigits } from './finans.js';
import { xlsRows } from './xls.js';

export const CATEGORIES = {
  market: 'Market', yemek: 'Yeme-içme', ulasim: 'Ulaşım', ev: 'Kira ve ev', fatura: 'Fatura ve abonelik', saglik: 'Sağlık', giyim: 'Giyim', alisveris: 'Alışveriş',
  egitim: 'Eğitim', eglence: 'Eğlence ve seyahat', banka: 'Banka faizi ve ücreti', diger: 'Diğer',
};
export const KINDS = ['expense', 'refund', 'income', 'transfer']; // yalnız harcama ve iade bütçeye girer

// Sıra önemlidir: ilk eşleşen kazanır. Kısa kelimeler tam eşleşir ("taksit" içindeki "taksi" sayılmaz). Metin trFold ile sadeleştirilmiştir (küçük harf, Türkçe karaktersiz)
const WORDS = [
  ['banka', /\b(faiz|kkdf|bsmv|komisyon|kart aidat|yillik uyelik|hesap isletim|gecikme|nakit avans ucret|eft ucret|havale ucret)/],
  ['yemek', /\b(?:yemeksepeti|getir ?yemek|trendyol ?yemek|starbucks|burger|mcdonald|domino|pizza|kahve|coffee|cafe|kafe|restoran|restaurant|lokanta|kebap|doner|simit|pastane|firin|(?:kfc)\b)/],
  ['market', /\b(?:migros|carrefour|macrocenter|hakmar|metro grosmarket|tarim kredi|bakkal|manav|kasap|(?:a101|bim|sok|file market|getir|market)\b)/],
  ['ulasim', /\b(?:istanbulkart|belbim|metro istanbul|bitaksi|otobus|metrobus|petrol|akaryakit|otopark|tcdd|marmaray|(?:marti|uber|taksi|iett|opet|shell|bp|po|hgs|ogs)\b)/],
  ['fatura', /\b(?:turkcell|vodafone|turk telekom|turknet|superonline|enerjisa|elektrik|dogalgaz|igdas|su idaresi|fatura|spotify|netflix|youtube|icloud|google|disney|amazon prime|openai|anthropic|(?:ttnet|iski|aski|apple com|claude)\b)/],
  ['ev', /\b(?:aidat|ikea|koctas|bauhaus|emlak|(?:kira)\b)/],
  ['saglik', /\b(?:eczane|hastane|klinik|doktor|dis hekim|medikal|saglik|gratis|watsons|rossmann|(?:optik)\b)/],
  ['giyim', /\b(?:h ?& ?m|lc waikiki|defacto|koton|bershka|pull ?& ?bear|stradivarius|ayakkabi|boyner|(?:zara|lcw|mavi|flo magaza)\b)/],
  ['egitim', /\b(?:universite|udemy|coursera|kitap|kirtasiye|dershane|(?:okul|kurs|d ?& ?r|harc)\b)/],
  ['eglence', /\b(?:sinema|biletix|tiyatro|konser|playstation|booking|airbnb|turk hava|pegasus|ucak|obilet|enuygun|(?:passo|steam|otel|hotel|thy)\b)/],
  ['alisveris', /\b(?:trendyol|hepsiburada|amazon|aliexpress|teknosa|mediamarkt|vatan bilgisayar|ciceksepeti|(?:n11|temu)\b)/],
];
const TRANSFER = /kredi kart\w* (borc\w* )?(odeme|tahsilat)|\bkk (borc\w* )?(odeme|tahsilat)|\bk\.? ?karti? (borc\w* )?(odeme|tahsilat)|nolu hesa(p|b)|fon satis|halka arz|kart odeme|borc odeme|hesaplar ?arasi|virman|yatirim hesab|vadeli hesab|fon alis|hisse alis|odemeniz icin tesekkur|otomatik odeme talimati ile tahsilat|kendi hesab/;
// Önceki dönemden devreden borç bir hareket değildir
const CARRIED = /(onceki|devreden) (hesap ozeti|donem|borc|bakiye)/;
const GENERIC = new Set(['fa', 'od', 'du', 'pos', 'satis', 'alisveris', 'harcama', 'fast', 'eft', 'havale', 've', 'tic', 'ticaret', 'as', 'ltd', 'sti', 'san', 'tr', 'www', 'com', 'istanbul', 'ankara', 'izmir', 'odeme', 'gonderilen', 'gelen', 'giden']);

/** Satıcı anahtarı (kural eşleşmesi): sadeleştirilmiş açıklamanın ilk iki ayırt edici kelimesi. */
export const merchantKey = (s) => trFold(s).replace(/[^a-z\s]+/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !GENERIC.has(w)).slice(0, 2).join(' ');
export const guessCategory = (s) => { const f = trFold(s).replace(/[^a-z0-9&]+/g, ' '); return WORDS.find(([, re]) => re.test(f))?.[0] || null; };

/** "1.234,56 TL", "-1,234.56", "1234.5", "(250,00)", "250,00-" → sayı; okunamazsa null. */
export function parseAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').replace(/TL|TRY|₺|\s| /gi, '').replace(/−/g, '-');
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[()+-]/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c >= 0) s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // Türkçe binlik
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** GG.AA.YYYY, GG/AA/YY, YYYY-AA-GG ya da Excel gün sayısı → YYYY-AA-GG; geçersizse null. */
export function parseDate(v) {
  if (typeof v === 'number') return v > 36500 && v < 73000 ? new Date(Math.round((Math.floor(v) - 25569) * 86400_000)).toISOString().slice(0, 10) : null;
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/.exec(s))) { [, d, mo, y] = m; if (y.length === 2) y = `20${y}`; } else return null;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`, t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}

// ── Dosya → hücre tablosu ──
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le', 2);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1254').decode(buf); }
}
export function csvRows(text) {
  text = text.replace(/^\uFEFF/, '');
  const head = text.split(/\r?\n/).slice(0, 40).join('\n'), count = (c) => head.split(c).length;
  const delim = [';', '\t', ','].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const MAX_XML = 30 * 1024 * 1024;
const unxml = (s) => s.replace(/<[^>]+>/g, '').replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c <= 0x10ffff ? String.fromCodePoint(c) : ''; }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** XLSX'in ilk sayfası → hücre tablosu. Yalnız gereken üç parça açılır; açılmış boyut sınırlıdır. */
export function xlsxRows(buf) {
  const bad = () => new Error('XLSX dosyası okunamadı');
  const files = new Map();
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  try {
    for (let i = 0, p = buf.readUInt32LE(e + 16), n = buf.readUInt16LE(e + 10); i < n; i++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) throw bad();
      const nl = buf.readUInt16LE(p + 28);
      files.set(buf.toString('utf8', p + 46, p + 46 + nl), { method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), at: buf.readUInt32LE(p + 42) });
      p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    }
    const read = (name) => {
      const f = files.get(name); if (!f) return null;
      const s = f.at + 30 + buf.readUInt16LE(f.at + 26) + buf.readUInt16LE(f.at + 28), raw = buf.subarray(s, s + f.size);
      return (f.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_XML })).toString('utf8');
    };
    const shared = [...(read('xl/sharedStrings.xml') || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join(''));
    const sheet = read([...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0]);
    if (!sheet) throw bad();
    return [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
      const row = [];
      for (const [, attr, body = ''] of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]{1,3})\d+"/.exec(attr)?.[1], type = /\bt="(\w+)"/.exec(attr)?.[1];
        const col = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        row[col] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? unxml(body) : v == null ? '' : type === 'str' ? unxml(v) : Number.isFinite(Number(v)) ? Number(v) : v;
      }
      return Array.from(row, (x) => x ?? '');
    });
  } catch { throw bad(); }
}

/** Bazı bankaların ".xls" adıyla verdiği HTML tablosu → hücre tablosu. */
export const htmlRows = (text) => [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<\/tr>|<tr\b|<\/table>)/gi)].map((r) => [...r[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]>|<t[dh]\b|$)/gi)]
  .flatMap(([, attr, x]) => [unxml(x.replace(/<br\s*\/?>/gi, ' ').replace(/&nbsp;/gi, ' ')).replace(/\s+/g, ' ').trim(), ...new Array(Math.min(50, Math.max(0, Number(/colspan="?(\d+)/i.exec(attr)?.[1] || 1) - 1))).fill('')]));

// ── Hücre tablosu → satırlar ──
const HEAD = {
  date: /^(islem |harcama |provizyon )?tarih/, desc: /aciklama|isyeri|islem detay|islem adi|^detay/, alt: /^islem( tipi)?$/, amount: /tutar|^miktar/, out: /^(borc|cikan|gider|odenen)/, in: /^(alacak|giren|gelen|yatan)/,
};
const cellFold = (x) => trFold(x).replace(/\s+/g, ' ').trim();

/**
 * @param {any[][]} rows
 * @param {'card'|'account'} type kart ekstresinde çoğunluğun işareti harcama sayılır; hesapta eksi tutar çıkıştır
 * @returns {{rows: {date, description, amount, kind}[], skipped: number}}
 */
export function tableToItems(rows, type) {
  let h = -1, col = null;
  for (let i = 0; i < Math.min(rows.length, 60) && !col; i++) {
    const c = rows[i].map(cellFold), at = (k) => c.findIndex((x) => HEAD[k].test(x) && x.length < 40);
    const alt = c.findLastIndex((v) => HEAD.alt.test(v)); // İş Bankası'nda "İşlem" yalnız koddur (OD, FA): asıl metin Açıklama'dadır
    const x = { date: at('date'), desc: at('desc') >= 0 ? at('desc') : alt, alt, amount: at('amount'), out: at('out'), in: at('in') };
    if (x.date >= 0 && x.desc >= 0 && (x.amount >= 0 || x.out >= 0)) { h = i; col = x; }
  }
  if (!col) throw new Error('Ekstrede tarih, açıklama ve tutar sütunları bulunamadı');
  const raw = []; let skipped = 0;
  for (const r of rows.slice(h + 1)) {
    if (!r.some((x) => String(x ?? '').trim())) continue;
    const date = parseDate(r[col.date]), description = String(r[col.desc] ?? '').trim() || String(r[col.alt] ?? '').trim();
    let v = null;
    if (col.out >= 0 && col.in >= 0) { const o = parseAmount(r[col.out]), a = parseAmount(r[col.in]); v = o ? -Math.abs(o) : a ? Math.abs(a) : null; } else v = parseAmount(r[col.amount >= 0 ? col.amount : col.out]);
    if (!date || !description || !v || CARRIED.test(trFold(description))) { skipped++; continue; }
    raw.push({ date, description, v });
  }
  if (!raw.length) throw new Error('Ekstrede okunabilir işlem satırı yok');
  // out/in sütunlarında eksi = çıkış; kartın tek tutar sütununda işaret bankaya göre değişir
  // Önce yönü kesin satırlar: kart ödemesi ve iade eksiyse harcama artıdır. Böyle satır yoksa (ya da çelişiyorsa) çoğunluk harcama sayılır
  const sure = raw.reduce((n, x) => { const f = trFold(x.description); return TRANSFER.test(f) || /\biade\b/.test(f) ? n - Math.sign(x.v) : n; }, 0);
  const flip = type === 'card' && !(col.out >= 0 && col.in >= 0) && (sure ? sure > 0 : raw.filter((x) => x.v > 0).length >= raw.length / 2);
  return {
    skipped, rows: raw.map(({ date, description, v }) => {
      const spent = flip ? v > 0 : v < 0, f = trFold(description);
      const kind = TRANSFER.test(f) ? 'transfer' : spent ? 'expense' : type === 'card' || /\biade\b/.test(f) ? 'refund' : 'income';
      return { date, description, amount: Math.abs(v), kind };
    }),
  };
}

/** Biçim uzantıdan değil içerikten anlaşılır: bankalar .xls adıyla HTML ya da XLSX de verebiliyor. */
export function readStatement(buf, filename, type) {
  if (!/\.(csv|txt|xlsx?|html?)$/i.test(filename) || buf.subarray(0, 5).toString('latin1') === '%PDF-') throw new Error('Yalnız CSV ve Excel (XLS, XLSX) doğrudan okunur; PDF ekstreyi asistan sohbetine ekle');
  if (buf.length > 8 && buf.readUInt32LE(0) === 0xe011cfd0) return tableToItems(xlsRows(buf), type);
  if (buf.subarray(0, 2).toString('latin1') === 'PK') return tableToItems(xlsxRows(buf), type);
  if (/\.xlsx$/i.test(filename)) throw new Error('XLSX dosyası okunamadı');
  const text = decodeText(buf);
  return tableToItems(/<table\b/i.test(text) ? htmlRows(text) : csvRows(text), type);
}

/** Dışarıdan gelen satırı (asistan ya da form) doğrular; numaraları maskeler. */
export function cleanItem(x) {
  const date = parseDate(x.date), amount = Number(x.amount), description = maskDigits(String(x.description ?? '').replace(/\s+/g, ' ').trim()).slice(0, 160);
  if (!date) throw new Error('Tarih geçersiz');
  if (!description) throw new Error('Açıklama boş olamaz');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10) throw new Error('Tutar 0’dan büyük olmalı');
  const kind = x.kind || 'expense';
  if (!KINDS.includes(kind)) throw new Error('Geçersiz işlem türü');
  return { date, description, amount: Math.round(amount * 100) / 100, kind, category: Object.hasOwn(CATEGORIES, x.category || '') ? x.category : null };
}

/** Ekstrede yazan harcama toplamıyla karşılaştırma (iade düşülmüş ya da düşülmemiş olabilir). Fark yoksa 0. */
export function mismatch(items, stated) {
  if (!(stated > 0)) return null;
  const s = (k) => items.filter((i) => i.kind === k).reduce((a, i) => a + i.amount, 0), e = s('expense');
  const d = [e - stated, e - s('refund') - stated].sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  return Math.abs(d) <= 1 ? 0 : Math.round(d * 100) / 100;
}
