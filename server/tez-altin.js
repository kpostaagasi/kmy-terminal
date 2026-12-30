// Tez Kartı › altın: KAP'ı olmayan altın için iki tür gelişme. Fiyatın bir haftada %5 ve üzeri oynaması; Fed faizi ya da ABD enflasyonunun
// beklentiden farklı çıkması. Yorum yapmaz, haber verir. Kimlikler zamana göredir (saniye): sonra öğrenilen gelişmenin kimliği hep daha büyüktür.
import { cacheGet, cachePut } from './db.js';
import * as market from './market.js';
import { macro } from './makro-kaynak.js';

export const MOVE_PCT = 5, SURPRISE_MIN = 0.1; // yüzde · puan
const DAY = 86400_000, KEEP = 3650 * DAY, STORE = 'tez:altin-makro', WATCH = ['us_rate', 'us_cpi'];
export const isGold = (s) => market.SPECIAL[market.normalize(s)]?.type === 'gold';
const dayOf = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const minus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) - n * DAY).toISOString().slice(0, 10);

/**
 * Bir haftada %5 ve üzeri hareketler, yalnız tamamlanmış günlerin kapanışıyla. Karşılaştırma günü: 7 gün önce; ama kartın yazıldığı günden
 * ve son uyarıdan eski olamaz, böylece aynı hareket ikinci kez sayılmaz.
 * @param {{t:number, c:number}[]} bars artan sırada
 */
export function goldMoves(bars, created, today) {
  const days = bars.filter((b) => b.c > 0).map((b) => ({ day: dayOf(b.t), c: b.c })).filter((b) => b.day < today), out = [];
  let base = created;
  for (const [i, b] of days.entries()) {
    if (b.day <= base) continue;
    const week = minus(b.day, 7), from = week > base ? week : base, ref = days.slice(0, i).findLast((x) => x.day <= from);
    if (!ref) continue;
    const pct = (b.c / ref.c - 1) * 100;
    if (Math.abs(pct) < MOVE_PCT) continue;
    // Gün bitince öğrenilir: kimlik ertesi günün başlangıcı (İstanbul)
    out.push({ id: Date.parse(`${b.day}T00:00:00+03:00`) / 1000 + 86400, date: b.day, kind: 'price', pct: Math.round(pct * 10) / 10, from: ref.day });
    base = b.day;
  }
  return out;
}
/** Açıklanmış ve beklentiden en az 0,1 puan sapmış Fed faizi ile ABD enflasyonu. */
export const macroNews = (events) => events.filter((e) => WATCH.includes(e.id) && e.actual != null && Math.abs(e.surprise || 0) >= SURPRISE_MIN - 1e-9)
  .map((e) => ({ id: Math.floor(e.at / 1000), date: dayOf(e.at), kind: 'macro', indicator: e.id, period: e.period || null, actual: e.actual, expected: e.expected.value, surprise: e.surprise }));

/** Makro ekranı yalnız son iki haftayı tutar; sapmalar burada saklanır. */
export async function refreshMacro() {
  const old = cacheGet(STORE, KEEP) || {}, next = { ...old };
  for (const n of macroNews((await macro()).events)) next[`${n.indicator}|${n.id}`] ||= n;
  if (Object.keys(next).length !== Object.keys(old).length) cachePut(STORE, Object.fromEntries(Object.entries(next).slice(-100)));
}
/** Kartı ilgilendiren, henüz görülmemiş gelişmeler; en yenisi başta. Fiyat geçmişi alınamazsa hata verir. */
export async function goldNews(x) {
  const age = (Date.now() - Date.parse(x.created)) / DAY;
  const bars = await market.getHistory(x.symbol, age < 340 ? '1y' : age < 1800 ? '5y' : '10y', '1d');
  const all = [...goldMoves(bars, x.created, dayOf(Date.now())), ...Object.values(cacheGet(STORE, KEEP) || {}).filter((n) => n.date > x.created)];
  return all.filter((n) => n.id > (x.kap_seen || 0)).sort((a, b) => b.id - a.id);
}
