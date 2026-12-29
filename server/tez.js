// Tez Kartı: bir varlığı neden aldığın, neyin fikrini değiştireceği ve sonunda ne olduğu. Kural koymaz, işlem yapmaz; not tutar ve hatırlatır.
import { db } from './db.js';
import * as market from './market.js';
import * as scheduler from './scheduler.js';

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

export async function list() {
  const rows = db.prepare("SELECT * FROM theses ORDER BY status = 'closed', id DESC").all();
  const q = await market.getQuotes(rows.filter((r) => r.status === 'open').map((r) => r.symbol)).catch(() => ({}));
  const items = rows.map((r) => {
    const price = r.status === 'open' ? q[r.symbol]?.price ?? null : r.closed_price;
    return { ...r, currency: market.currencyOf(r.symbol), price, changePct: price > 0 && r.entry_price > 0 ? (price / r.entry_price - 1) * 100 : null, flags: flags(r, price) };
  });
  const closed = rows.filter((r) => r.status === 'closed');
  return { items, stats: { closed: closed.length, ...Object.fromEntries(RESULTS.map((k) => [k, closed.filter((r) => r.result === k).length])) } };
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
  const symbol = market.normalize(b.symbol), quote = symbol ? await market.getQuote(symbol).catch(() => null) : null;
  if (!(quote?.price > 0)) throw new Error('Sembol bulunamadı ya da fiyatı alınamadı');
  const nid = Number(db.prepare('INSERT INTO theses(symbol, name, created, entry_price, idea, evidence, breaks, break_price, review_date) VALUES(?,?,?,?,?,?,?,?,?)').run(symbol, quote.name || null, today(), quote.price, v.idea, v.evidence, v.breaks, v.break_price, v.review_date).lastInsertRowid);
  await setAlert(nid);
  return list();
}

export async function close(id, { result, lesson }) {
  const r = row(id);
  if (r.status !== 'open') throw new Error('Tez zaten kapalı');
  if (!RESULTS.includes(result)) throw new Error('Sonucu seç');
  const q = await market.getQuote(r.symbol).catch(() => null);
  db.prepare("UPDATE theses SET status = 'closed', result = ?, lesson = ?, closed = ?, closed_price = ? WHERE id = ?").run(result, text(lesson, 2000), today(), q?.price ?? null, id);
  await setAlert(id);
  return list();
}
export async function remove(id) { const r = row(id); if (r.alert_id) scheduler.removeAlert(r.alert_id); db.prepare('DELETE FROM theses WHERE id = ?').run(id); return list(); }
