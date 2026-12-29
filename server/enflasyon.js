// Enflasyon (TÜFE) hesapları. Saf mantık: ağ ve veritabanı yok; veri feeds.tufeHistory() ile gelir (TCMB / TÜİK).

/**
 * TCMB "Tüketici Fiyatları" sayfasındaki tabloyu okur: Ay-Yıl | yıllık % | aylık %.
 * Bozuk ya da eksik tabloda hata verir; rakam uydurulmaz.
 * @returns {Array<{month:string, yearlyPct:number, monthlyPct:number}>} aya göre artan sırada, month: 'YYYY-MM'
 */
export function parseTufeTable(html) {
  const re = /<td[^>]*>\s*(\d{2})-(\d{4})\s*<\/td>\s*<td[^>]*>\s*(-?\d+(?:[.,]\d+)?)\s*<\/td>\s*<td[^>]*>\s*(-?\d+(?:[.,]\d+)?)\s*<\/td>/g;
  const num = (s) => Number(s.replace(',', '.'));
  const rows = [...String(html || '').matchAll(re)]
    .map((m) => ({ month: `${m[2]}-${m[1]}`, yearlyPct: num(m[3]), monthlyPct: num(m[4]) }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
  if (rows.length < 13) throw new Error('TÜFE tablosu okunamadı');
  for (let i = 1; i < rows.length; i++) if (rows[i].month !== nextMonth(rows[i - 1].month)) throw new Error(`TÜFE tablosunda eksik ya da yinelenen ay: ${rows[i].month}`);
  // Sütunlar yer değiştirirse yakalanır: son 12 aylık oranın bileşiği yıllık orana eşit olmalı
  const chained = (rows.slice(-12).reduce((a, r) => a * (1 + r.monthlyPct / 100), 1) - 1) * 100;
  if (Math.abs(chained - rows.at(-1).yearlyPct) > 0.5) throw new Error('TÜFE tablosu tutarsız: aylık ve yıllık oranlar uyuşmuyor');
  return rows;
}

export function nextMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
}
const daysIn = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
/** Açıklanan son ayın son günü: bu tarihten sonrası için enflasyon bilinmiyor. */
export const tufeThrough = (rows) => { const m = rows.at(-1).month; return `${m}-${String(daysIn(m)).padStart(2, '0')}`; };

/**
 * İki gün sonu arasındaki enflasyon. Aylık artış ayın günlerine bileşik olarak eşit yayılır (yaklaşım).
 * Açıklanmamış aylar tahmin edilmez: hesap `through` tarihinde durur, `partial` true olur.
 * @returns {{factor:number, pct:number, from:string, through:string, partial:boolean}|null} veri dönemi hiç kapsamıyorsa null
 */
export function inflationBetween(rows, from, to) {
  if (!rows?.length || !from || !to || from > to) return null;
  const last = tufeThrough(rows);
  const through = to > last ? last : to;
  if (from.slice(0, 7) < rows[0].month || from > through) return null;
  const byMonth = new Map(rows.map((r) => [r.month, r.monthlyPct]));
  const endMonth = through.slice(0, 7);
  let log = 0;
  for (let m = from.slice(0, 7); m <= endMonth; m = nextMonth(m)) {
    const n = daysIn(m);
    const a = m === from.slice(0, 7) ? Number(from.slice(8, 10)) : 0;
    const b = m === endMonth ? Number(through.slice(8, 10)) : n;
    log += Math.log(1 + byMonth.get(m) / 100) * ((b - a) / n);
  }
  const factor = Math.exp(log);
  return { factor, pct: (factor - 1) * 100, from, through, partial: through < to };
}

/** Reel getiri (%): (1 + nominal) / (1 + enflasyon) − 1. Çıkarma değil bölme. */
export const realReturnPct = (nominalPct, inflationPct) => ((1 + nominalPct / 100) / (1 + inflationPct / 100) - 1) * 100;

const dayGap = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400_000;

/**
 * Bir endeks serisinin (portföy TWR'si ya da kıyas) reel getirisi. Nominal getiri ve enflasyon AYNI
 * aralıkta ölçülür: TÜFE'nin açıklandığı son güne kadar. Sonrası hesaba katılmaz.
 * @param {Array<{date:string, level:number}>} points tarihe göre artan
 * @returns {{pct:number, nominalPct:number, inflationPct:number, from:string, through:string, partial:boolean}|null}
 */
export function realReturn(points, rows) {
  const pts = (points || []).filter((p) => p.level > 0);
  if (pts.length < 2) return null;
  const from = pts[0].date;
  const inf = inflationBetween(rows, from, pts.at(-1).date);
  if (!inf || inf.through <= from) return null;
  const at = pts.filter((p) => p.date <= inf.through).at(-1);
  const nominalPct = (at.level / pts[0].level - 1) * 100;
  return { pct: realReturnPct(nominalPct, inf.pct), nominalPct, inflationPct: inf.pct, from, through: inf.through, partial: inf.partial };
}

/**
 * Bir endeks serisinin dolar bazında getirisi: (1 + TL getiri) × ilk kur / son kur − 1.
 * @param {Map<string, number>} usd gün → USD/TL (o günde kur yoksa önceki son kur kullanılır)
 * @returns {{pct:number, usdChangePct:number}|null} dönem başında kur yoksa null
 */
export function usdReturn(points, usd) {
  const pts = (points || []).filter((p) => p.level > 0);
  if (pts.length < 2 || !usd?.size) return null;
  const days = [...usd.keys()].sort();
  const at = (d) => { let v = null; for (const k of days) { if (k > d) break; v = k; } return v; };
  // Dönem başında (tatil payıyla en çok 5 gün sonrası) kur yoksa hesap yapılmaz
  const first = at(pts[0].date) || (days[0] && dayGap(pts[0].date, days[0]) <= 5 ? days[0] : null);
  const end = at(pts.at(-1).date);
  if (!first || !end || !(usd.get(first) > 0)) return null;
  const fx = usd.get(end) / usd.get(first);
  return { pct: ((pts.at(-1).level / pts[0].level) / fx - 1) * 100, usdChangePct: (fx - 1) * 100 };
}
