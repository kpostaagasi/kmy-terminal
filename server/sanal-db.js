// Sanal portföy: veri katmanı. Kendi tabloları vardır (paper_*); gerçek işlemler, vergi ve risk hesapları bunları görmez.
// Fiyatı kullanıcı yazmaz: işlem, kmy'nin o andaki son bilinen gerçek fiyatından kaydedilir.
import { db, tx } from './db.js';
import * as market from './market.js';
import * as universe from './universe.js';
import { canonicalUS, usMessage } from './abd.js';
import { replay, valuePaper, roundQty } from './sanal.js';

const BENCH = { XU100: 'BIST 100', GRAM: 'Gram altın', USDTRY: 'Dolar' };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const account = () => db.prepare('SELECT * FROM paper_account WHERE id = 1').get() || null;
const trades = () => db.prepare('SELECT * FROM paper_trades ORDER BY id').all();
const whole = (s) => market.isBist(s) || market.isFund(s);
const n = (v, lo, hi, msg) => { const x = Number(v); if (v === '' || v == null || !Number.isFinite(x) || x < lo || x > hi) throw new Error(msg); return x; };

export async function start({ cash, commission = 0 }) {
  if (account()) throw new Error('Sanal portföy zaten açık');
  const c = n(cash, 100, 1e10, 'Başlangıç tutarı 100 TL ile 10 milyar TL arasında olmalı'), f = n(commission === '' || commission == null ? 0 : commission, 0, 5, 'Komisyon %0–5 arasında olmalı');
  const q = await market.getQuotes(Object.keys(BENCH)).catch(() => ({}));
  db.prepare('INSERT INTO paper_account(id, cash, commission, started, bench) VALUES(1, ?, ?, ?, ?)').run(c, f, today(), JSON.stringify(Object.fromEntries(Object.keys(BENCH).filter((k) => q[k]?.price > 0).map((k) => [k, q[k].price]))));
  return overview();
}
export function reset() { tx(() => db.exec('DELETE FROM paper_trades; DELETE FROM paper_account;')); return { account: null }; }

async function eventsFor(list) {
  const out = {};
  for (const s of new Set(list.map((t) => t.symbol))) {
    if (!market.isBist(s)) continue;
    const from = list.find((t) => t.symbol === s).date, e = await market.getDividends(s).catch(() => null), in_ = (x) => x.date > from && x.date <= today();
    if (e) out[s] = { splits: e.splits.filter(in_), dividends: e.dividends.filter(in_) };
  }
  return out;
}

export async function overview() {
  const a = account();
  if (!a) return { account: null };
  const list = trades(), r = replay(a.cash, list, await eventsFor(list)), syms = r.positions.map((p) => p.symbol), bench = JSON.parse(a.bench || '{}');
  const fxs = [...new Set(syms.map(market.currencyOf).filter((c) => c !== 'TRY'))].map((c) => `${c}TRY`);
  const q = await market.getQuotes([...syms, ...fxs, ...Object.keys(bench)]).catch(() => ({}));
  const px = Object.fromEntries(syms.filter((s) => q[s]).map((s) => { const c = market.currencyOf(s); return [s, { price: q[s].price, time: q[s].time || null, name: q[s].name, currency: c, fx: c === 'TRY' ? 1 : q[`${c}TRY`]?.price }]; }));
  return {
    account: { started: a.started, commission: a.commission }, ...valuePaper(a.cash, r, px),
    bench: Object.entries(bench).filter(([k]) => q[k]?.price > 0).map(([k, p]) => ({ key: k, label: BENCH[k], pct: (q[k].price / p - 1) * 100 })),
    trades: list.reverse(), market: market.marketStatus(),
  };
}

/** @param {{symbol, side:'BUY'|'SELL', qty?:number, amount?:number, note?:string, dry?:boolean}} b amount: TL; dry yalnız hesaplar */
export async function trade(b) {
  const a = account();
  if (!a) throw new Error('Önce sanal portföyü başlat');
  if (!['BUY', 'SELL'].includes(b.side)) throw new Error('İşlem yönü geçersiz');
  const symbol = canonicalUS(market.normalize(b.symbol)), us = await market.usSuggestion(symbol);
  if (us) throw new Error(usMessage(symbol, us));
  if (!symbol || market.INDICES.includes(symbol)) throw new Error('Bu sembol alınıp satılamaz');
  if (market.isBist(symbol) && !universe.listed(symbol)) throw new Error('Sembol bulunamadı');
  const cur = market.currencyOf(symbol), q = await market.getQuotes(cur === 'TRY' ? [symbol] : [symbol, `${cur}TRY`]), quote = q[symbol], fx = cur === 'TRY' ? 1 : q[`${cur}TRY`]?.price;
  if (!(quote?.price > 0) || !(fx > 0)) throw new Error('Fiyat alınamadı; biraz sonra yeniden dene');
  if (quote.time && Date.now() - quote.time > 12 * 86400_000) throw new Error('Son fiyat çok eski; işlem yapılamaz');
  const rate = market.isFund(symbol) ? 0 : a.commission / 100, unit = quote.price * fx;
  const list = trades(), r = replay(a.cash, list, await eventsFor(list)), held = r.positions.find((p) => p.symbol === symbol)?.qty || 0;
  const raw = b.qty != null && b.qty !== '' ? n(b.qty, 0, 1e12, 'Adet geçersiz') : n(b.amount, 0, 1e12, 'Adet ya da tutar gir') / (unit * (b.side === 'BUY' ? 1 + rate : 1));
  // Bölünme sonrası kesirli kalan pay tümüyle satılabilsin
  const qty = b.side === 'SELL' && Math.abs(raw - held) < 1e-6 ? held : roundQty(raw, whole(symbol));
  if (!(qty > 0)) throw new Error('Bu tutar en az bir adede yetmiyor');
  const gross = qty * unit, fee = gross * rate;
  if (b.side === 'BUY' && gross + fee > r.cash + 0.005) throw new Error('Sanal nakit yetersiz');
  if (b.side === 'SELL' && qty > held + 1e-9) throw new Error('Elinde bu kadar yok');
  if (b.dry) return { symbol, name: quote.name, side: b.side, qty, price: quote.price, currency: cur, fx, fee, total: b.side === 'BUY' ? gross + fee : gross - fee, priceTime: quote.time || null, held, cash: r.cash };
  db.prepare('INSERT INTO paper_trades(date, symbol, side, qty, price, currency, fx, fee, price_time, note) VALUES(?,?,?,?,?,?,?,?,?,?)').run(today(), symbol, b.side, qty, quote.price, cur, fx, fee, quote.time || null, String(b.note || '').trim().slice(0, 300) || null);
  return overview();
}
