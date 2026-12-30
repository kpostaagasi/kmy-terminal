// Tez Kartı: bir varlığı neden aldığın, neyin fikrini değiştireceği ve sonunda ne olduğu. Kural koymaz, işlem yapmaz; not tutar ve hatırlatır.
import { db } from './db.js';
import * as market from './market.js';
import * as scheduler from './scheduler.js';
import * as kap from './kap.js';
import { canonicalUS, usMessage, isUS } from './abd.js';
import { autopsy, CAUSES } from './tez-otopsi.js';
import { isGold, goldNews, refreshMacro } from './tez-altin.js';

const RESULTS = ['dogru', 'kismen', 'yanlis'];
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const text = (v, max, msg) => { const s = String(v ?? '').trim().slice(0, max); if (!s && msg) throw new Error(msg); return s || null; };

export function validateThesis(b) {
  const level = b.break_price === '' || b.break_price == null ? null : Number(b.break_price);
  if (level != null && !(level > 0 && level < 1e10)) throw new Error('Fiyat seviyesi geçersiz');
  const review = b.review_date || null;
  if (review && (!/^\d{4}-\d{2}-\d{2}$/.test(review) || Number.isNaN(Date.parse(review)))) throw new Error('Tarih geçersiz');
  return { idea: text(b.idea, 1000, 'Fikrini bir cümleyle yaz'), evidence: text(b.evidence, 2000), breaks: text(b.breaks, 2000, 'Ne olursa fikrinin değişeceğini yaz'), break_price: level, review_date: review };
}

/** Dikkat isteyen durumlar. @returns {('seviye'|'tarih')[]} */
export function flags(x, price, day = today()) {
  if (x.status !== 'open') return [];
  return [x.break_price != null && price > 0 && price <= x.break_price && 'seviye', x.review_date && x.review_date <= day && 'tarih'].filter(Boolean);
}

/**
 * Kartı ilgilendiren yeni KAP haberleri: kartın sembolüne ait, henüz görülmemiş; hissede TEZ sınıfı, fonda kap.fundMatters.
 * kap_seen yoksa (KAP'a ulaşılamadan yazılmış kart) kartın yazıldığı günden sonrakiler sayılır.
 */
export function kapNews(x, items) {
  if (x.status !== 'open') return [];
  return items.filter((i) => (i.fund ? kap.fundMatters(i) : i.signal === 'TEZ') && i.stocks.includes(x.symbol) && (x.kap_seen != null ? i.id > x.kap_seen : (i.date || '').slice(0, 10) > x.created)).sort((a, b) => b.id - a.id);
}
const hasKap = (s) => market.isBist(s) || market.isFund(s);
const history = (x) => (market.isFund(x.symbol) ? kap.fundDisclosures : kap.companyDisclosures)(x.symbol, Math.min(365, Math.ceil((Date.now() - Date.parse(x.created)) / 86400_000) + 1));
const watched = () => db.prepare("SELECT * FROM theses WHERE status = 'open'").all().filter((r) => hasKap(r.symbol));

/**
 * Bildirimi henüz gönderilmemiş haberleri döndürür ve gönderilmiş sayar (aynı haber ikinci kez bildirilmez).
 * @param {object[]|null} recent son günlerin bildirimleri; null ise her kart için kendi geçmişi okunur (kmy uzun süre kapalı kaldıysa)
 * @param {boolean|null} funds yalnız fon kartları (true), fon dışındakiler (false) ya da hepsi (null). Fon bildirimleri son günler listesinde bulunmaz
 * @returns {Promise<{ok:boolean, hits:{symbol, count, ids:number[], latest:object}[]}>} ok: tüm kartlar kontrol edilebildi
 */
export async function checkKap(recent = null, funds = null) {
  const hits = new Map(); let ok = true;
  for (const r of watched()) {
    const fund = market.isFund(r.symbol);
    if (funds != null && fund !== funds) continue;
    let items = fund ? null : recent;
    if (!items) try { items = await history(r); } catch { ok = false; continue; }
    const fresh = kapNews(r, items).filter((i) => i.id > (r.kap_notified || 0));
    if (!fresh.length) continue;
    db.prepare('UPDATE theses SET kap_notified = ? WHERE id = ?').run(fresh[0].id, r.id);
    if (fresh.length > (hits.get(r.symbol)?.count || 0)) hits.set(r.symbol, { symbol: r.symbol, count: fresh.length, ids: fresh.map((i) => i.id), latest: { id: fresh[0].id, subject: fresh[0].subject, summary: fresh[0].summary } });
  }
  return { ok, hits: [...hits.values()] };
}
/** Altın kartlarında bildirimi henüz gönderilmemiş gelişmeler; checkKap ile aynı biçim. */
export async function checkGold() {
  const rows = db.prepare("SELECT * FROM theses WHERE status = 'open'").all().filter((r) => isGold(r.symbol)), hits = new Map();
  if (!rows.length) return { ok: true, hits: [] };
  let ok = await refreshMacro().then(() => true, () => false);
  for (const r of rows) {
    const fresh = (await goldNews(r).catch(() => { ok = false; return []; })).filter((n) => n.id > (r.kap_notified || 0));
    if (!fresh.length) continue;
    db.prepare('UPDATE theses SET kap_notified = ? WHERE id = ?').run(fresh[0].id, r.id);
    if (fresh.length > (hits.get(r.symbol)?.count || 0)) hits.set(r.symbol, { symbol: r.symbol, count: fresh.length, ids: [], latest: fresh[0] });
  }
  return { ok, hits: [...hits.values()] };
}
/** "Gördüm": ekranda gösterilen en yeni habere kadar olanlar kapanır; bu arada gelen yeni haber kaybolmaz. */
export function markSeen(id, upTo) {
  const n = Number(upTo);
  if (!Number.isInteger(n) || n <= 0) throw new Error('Geçersiz bildirim');
  db.prepare('UPDATE theses SET kap_seen = MAX(COALESCE(kap_seen, 0), ?) WHERE id = ?').run(n, row(id).id);
  return list();
}

/** Açık kartlarda hisse bölündüyse yazıldığı günkü fiyat ve alarm seviyesi yeni paya göre uyarlanır; yoksa sahte zarar görünür. */
async function applySplits() {
  for (const r of db.prepare("SELECT * FROM theses WHERE status = 'open'").all()) {
    if (!(market.isBist(r.symbol) || isUS(r.symbol))) continue;
    const from = r.split_at || r.created, sp = ((await market.getDividends(r.symbol).catch(() => null))?.splits || []).filter((x) => x.date > from && x.date <= today() && x.ratio > 0);
    if (!sp.length) continue;
    const k = sp.reduce((a, x) => a * x.ratio, 1), last = sp.map((x) => x.date).sort().at(-1);
    // İki istek aynı anda gelirse ikinci kez uygulanmasın
    const done = db.prepare('UPDATE theses SET entry_price = entry_price / ?, break_price = break_price / ?, split_at = ? WHERE id = ? AND split_at IS ?').run(k, k, last, r.id, r.split_at).changes;
    if (done && r.break_price != null) await setAlert(r.id).catch((e) => console.error('[tez]', e.message));
  }
}
const kindOf = (s) => (isGold(s) ? 'altin' : market.isFund(s) ? 'fon' : isUS(s) ? 'abd' : market.isBist(s) ? 'bist' : 'diger');
/** BIST hissesinde aynı sürede BIST 100'ün değişimi (%); hesaplanamazsa null. */
async function benchPct(r) {
  if (!market.isBist(r.symbol)) return null;
  const [a, b] = await Promise.all([market.priceOnDate('XU100', r.created).catch(() => null), market.getQuote('XU100').catch(() => null)]);
  return a > 0 && b?.price > 0 ? (b.price / a - 1) * 100 : null;
}

export async function list() {
  await applySplits();
  const rows = db.prepare("SELECT * FROM theses ORDER BY status = 'closed', id DESC").all();
  const q = await market.getQuotes(rows.filter((r) => r.status === 'open').map((r) => r.symbol)).catch(() => ({}));
  const news = new Map();
  for (const r of rows) if (r.status === 'open' && hasKap(r.symbol)) news.set(r.id, await history(r).then((x) => kapNews(r, x)).catch(() => null));
    else if (r.status === 'open' && isGold(r.symbol)) news.set(r.id, await goldNews(r).catch(() => null));
  const items = rows.map((r) => {
    const price = r.status === 'open' ? q[r.symbol]?.price ?? null : r.closed_price;
    return { ...r, currency: market.currencyOf(r.symbol), price, priceTime: r.status === 'open' ? q[r.symbol]?.time ?? null : null, changePct: price > 0 && r.entry_price > 0 ? (price / r.entry_price - 1) * 100 : null, flags: flags(r, price), kapError: news.get(r.id) === null, news: (news.get(r.id) || []).map((i) => (i.kind ? i : { id: i.id, date: i.date, subject: i.subject, summary: i.summary })), gold: isGold(r.symbol) };
  });
  const closed = rows.filter((r) => r.status === 'closed');
  const cases = items.filter((r) => r.status === 'closed').map((r) => ({ ...r, kind: kindOf(r.symbol), days: Math.round((Date.parse(r.closed) - Date.parse(r.created)) / 86400_000) }));
  return { items, stats: { closed: closed.length, ...Object.fromEntries(RESULTS.map((k) => [k, closed.filter((r) => r.result === k).length])) }, autopsy: autopsy(cases) };
}

const row = (id) => { const r = db.prepare('SELECT * FROM theses WHERE id = ?').get(id); if (!r) throw new Error('Kayıt bulunamadı'); return r; };
/** Fiyat seviyesi verildiyse kmy alarmı kurulur; seviye değişince yenilenir, kart kapanınca ya da silinince kalkar. */
async function setAlert(id) {
  const r = row(id);
  if (r.alert_id) scheduler.removeAlert(r.alert_id);
  const a = r.break_price != null && r.status === 'open' ? await scheduler.saveAlert({ symbol: r.symbol, op: 'below', value: r.break_price, note: 'Tez Kartı: gözden geçirme seviyesi' }) : null;
  db.prepare('UPDATE theses SET alert_id = ? WHERE id = ?').run(a?.id ?? null, id);
}

export async function save(b, id = null) {
  const v = validateThesis(b);
  if (id != null) {
    const old = row(id);
    if (old.status !== 'open') throw new Error('Kapanan tez değiştirilemez');
    db.prepare('UPDATE theses SET idea = ?, evidence = ?, breaks = ?, break_price = ?, review_date = ? WHERE id = ?').run(v.idea, v.evidence, v.breaks, v.break_price, v.review_date, id);
    if (old.break_price !== v.break_price) await setAlert(id);
    return list();
  }
  const symbol = canonicalUS(market.normalize(b.symbol)), us = await market.usSuggestion(symbol);
  if (us) throw new Error(usMessage(symbol, us));
  const quote = symbol ? await market.getQuote(symbol).catch(() => null) : null;
  if (!(quote?.price > 0)) throw new Error('Sembol bulunamadı ya da fiyatı alınamadı');
  // Yazıldığı ana kadarki haberler zaten bilinir sayılır; KAP'a ulaşılamazsa ertesi günden başlar
  const top = hasKap(symbol) ? (await kap.recent(3).catch(() => null))?.items?.[0]?.id ?? null : isGold(symbol) ? Math.floor(Date.now() / 1000) : null;
  const nid = Number(db.prepare('INSERT INTO theses(symbol, name, created, entry_price, idea, evidence, breaks, break_price, review_date, kap_seen) VALUES(?,?,?,?,?,?,?,?,?,?)').run(symbol, quote.name || null, today(), quote.price, v.idea, v.evidence, v.breaks, v.break_price, v.review_date, top).lastInsertRowid);
  await setAlert(nid);
  return list();
}

function validateReview({ result, lesson, cause }) {
  if (!RESULTS.includes(result)) throw new Error('Sonucu seç');
  if (cause && !CAUSES.includes(cause)) throw new Error('Geçersiz neden');
  return [result, text(lesson, 2000), result === 'dogru' ? null : cause || null];
}
/** Kapanmış kartın otopsisi (sonuç, neden, ders) sonradan düzeltilebilir; fikir ve fiyatlar değişmez. */
export async function review(id, b) {
  if (row(id).status !== 'closed') throw new Error('Önce tezi sonuçlandır');
  db.prepare('UPDATE theses SET result = ?, lesson = ?, cause = ? WHERE id = ?').run(...validateReview(b), id);
  return list();
}
export async function close(id, b) {
  if (row(id).status !== 'open') throw new Error('Tez zaten kapalı');
  const v = validateReview(b);
  await applySplits();
  const r = row(id), [q, bench] = await Promise.all([market.getQuote(r.symbol).catch(() => null), benchPct(r)]);
  db.prepare("UPDATE theses SET status = 'closed', result = ?, lesson = ?, cause = ?, closed = ?, closed_price = ?, bench_pct = ? WHERE id = ?").run(...v, today(), q?.price ?? null, bench, id);
  await setAlert(id);
  return list();
}
export async function remove(id) { const r = row(id); if (r.alert_id) scheduler.removeAlert(r.alert_id); db.prepare('DELETE FROM theses WHERE id = ?').run(id); return list(); }
