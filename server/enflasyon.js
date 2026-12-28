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
