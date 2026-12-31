// Sanal portföy defteri. Saf mantık: ağ ve veritabanı yok (sanal-db.js). Gerçek portföy tablolarına dokunmaz.
export const DIVIDEND_TAX = 0.15; // BIST temettüsünde stopaj
const EPS = 1e-9;

/** Gerçekleşebilecek adet: BIST payı ve fon tam sayı, diğerleri kesirli. */
export const roundQty = (q, whole) => (whole ? Math.floor(q + EPS) : Math.floor(q * 1e6 + EPS) / 1e6);

/**
 * İşlemleri ve şirket olaylarını tarih sırasıyla işler. Aynı gün önce bölünme/temettü, sonra işlem: hakkı bir önceki gün elde tutan alır.
 * @param {number} start başlangıç nakdi (TL)
 * @param {Array<{date, symbol, side:'BUY'|'SELL', qty, price, fx, fee}>} trades price: kendi para biriminde, fee: TL
 * @param {Record<string, {splits?:{date,ratio}[], dividends?:{date,amount}[]}>} events dividends.amount bugünkü (bölünme sonrası) pay başınadır
 */
export function replay(start, trades, events = {}) {
  const pos = {}, T = { cash: start, realized: 0, dividends: 0, fees: 0 };
  const list = trades.map((t, i) => ({ ...t, k: 1, i }));
  for (const [symbol, e] of Object.entries(events)) {
    for (const x of e?.splits || []) if (x.ratio > 0) list.push({ date: x.date, symbol, k: 0, ratio: x.ratio });
    for (const x of e?.dividends || []) if (x.amount > 0) list.push({ date: x.date, symbol, k: 0, div: x.amount * (e.splits || []).filter((s) => s.date > x.date && s.ratio > 0).reduce((a, s) => a * s.ratio, 1) });
  }
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.k - b.k || (a.i ?? 0) - (b.i ?? 0)));
  for (const x of list) {
    const p = (pos[x.symbol] ||= { symbol: x.symbol, qty: 0, cost: 0 });
    if (x.ratio) p.qty *= x.ratio;
    else if (x.div) { const v = p.qty * x.div * (1 - DIVIDEND_TAX); T.cash += v; T.dividends += v; } else if (x.side === 'BUY') {
      const v = x.qty * x.price * x.fx;
      p.qty += x.qty; p.cost += v + x.fee; T.cash -= v + x.fee; T.fees += x.fee;
    } else {
      const v = x.qty * x.price * x.fx - x.fee, c = p.qty > EPS ? (p.cost * x.qty) / p.qty : 0;
      p.qty -= x.qty; p.cost -= c; T.cash += v; T.realized += v - c; T.fees += x.fee;
    }
    if (p.qty < EPS) { p.qty = 0; p.cost = 0; }
  }
  return { ...T, positions: Object.values(pos).filter((p) => p.qty > 0) };
}

/** Bugünkü değer. Fiyatı alınamayan varlık maliyetiyle değerlenir ve işaretlenir. px: { SEMBOL: { price, fx, name } } (fx: TL kuru) */
export function valuePaper(start, r, px) {
  const rows = r.positions.map((p) => {
    const q = px[p.symbol], ok = q?.price > 0 && q.fx > 0, value = ok ? p.qty * q.price * q.fx : p.cost;
    return { ...p, name: q?.name || null, price: ok ? q.price : null, priceTime: ok ? q.time ?? null : null, currency: q?.currency || 'TRY', value, pnl: value - p.cost, pnlPct: p.cost ? (value / p.cost - 1) * 100 : null, priced: ok };
  }).sort((a, b) => b.value - a.value);
  const total = r.cash + rows.reduce((a, x) => a + x.value, 0);
  return { start, cash: r.cash, realized: r.realized, dividends: r.dividends, fees: r.fees, total, pnl: total - start, pnlPct: (total / start - 1) * 100, positions: rows.map((x) => ({ ...x, weightPct: (x.value / total) * 100 })) };
}
