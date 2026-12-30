// Yurt dışı hisse satışında vergiye esas kazanç (değer artışı kazancı). Saf mantık: ağ ve veritabanı yok (portfolio.foreignTax).
// Kazanç (TL) = satış bedeli − satış masrafı − alış maliyeti (masraf dahil; şartı oluşursa Yİ-ÜFE ile artırılmış).
//  - Kur: alış ve satış günlerinin TCMB döviz alış kuru (GVK mük. m.81; Aydın Defterdarlığı özelgesi 24.12.2024 bu fıkraya atıf yapar)
//  - Endeksleme: alıştan önceki ay → satıştan önceki ay artışı %10 ve üzeriyse, her alış ayrı (GVK mük. m.81 son fıkra; GİB)
//  - İlk giren ilk çıkar: açık hüküm yalnız stopaj içindir (GVK geç. m.67); yurt dışında yaygın uygulama olarak kullanılır
//  - Aynı yılın kâr ve zararı netleşir (GİB rehberi); zarar başka gelirden düşülmez ve devretmez (GVK m.88)
import { buildLots } from './fifo.js';
import { prevMonth } from './yufe.js';

export const FOREIGN_RULES = { checkedAt: '2026-12-30', links: { ozelge: 'https://gib.gov.tr/mevzuat/kanun/433/ozelge/38879', kanun: 'https://gib.gov.tr/mevzuat/kanun/433/madde/7373' } };
const THRESHOLD = 0.10, EPS = 1e-9;

/** @returns {{ratio:number|null, indexed:boolean, pending:boolean, border:boolean, from:string, to:string}} */
export function indexation(buyDate, sellDate, index) {
  const from = prevMonth(buyDate), to = prevMonth(sellDate), a = index[from], b = index[to];
  if (to <= from) return { ratio: 1, indexed: false, pending: false, border: false, from, to };
  if (!a || !b) return { ratio: null, indexed: false, pending: true, border: false, from, to };
  const ratio = b.value / a.value, r = Math.round((ratio - 1) * 1e6) / 1e6;
  return { ratio, indexed: r >= THRESHOLD, pending: false, border: (a.derived || b.derived) && Math.abs(r - THRESHOLD) < 0.0005, from, to };
}

/** Yurt dışı hisse/ETF işlemlerini ayırır; para birimi karışık sembol hesaplanmaz. */
export function foreignTxs(txs) {
  const info = {};
  for (const t of txs) if (t.symbol && ['BUY', 'SELL', 'DRIP'].includes(t.type)) { const i = (info[t.symbol] ||= { cur: new Set(), type: t.asset_type }); i.cur.add(t.currency || 'TRY'); }
  const ok = Object.entries(info).filter(([, i]) => ['stock', 'etf'].includes(i.type) && [...i.cur].some((c) => c !== 'TRY'));
  const mixed = ok.filter(([, i]) => i.cur.size > 1).map(([s]) => s), symbols = Object.fromEntries(ok.filter(([, i]) => i.cur.size === 1).map(([s, i]) => [s, { currency: [...i.cur][0], etf: i.type === 'etf' }]));
  return { symbols, mixed, txs: txs.filter((t) => symbols[t.symbol]) };
}

/** Satış başına eşleşen alışlar (maliyetler kendi para biriminde). */
export function matchSales(txs) {
  const sales = [];
  buildLots(txs.map((t) => ({ ...t, fx_rate: 1, settle_date: null })), sales);
  return sales;
}

/**
 * @param {ReturnType<typeof matchSales>} sales @param {Record<string,{currency, etf}>} symbols
 * @param {(cur:string, date:string)=>{rate:number, date:string}|null} rateOf @param {object} index yufeIndex()
 */
export function foreignGains(sales, symbols, rateOf, index) {
  const years = {};
  for (const { tx, parts, missing } of sales) {
    const { currency, etf } = symbols[tx.symbol], sell = rateOf(currency, tx.date), charges = (tx.fee || 0) + (tx.tax || 0) + (tx.other_fee || 0), rows = [];
    for (const p of parts) {
      const buy = rateOf(currency, p.acquired), idx = indexation(p.acquired, tx.date, index), cost = p.qty * p.unitCost, sale = p.qty * tx.price - (charges * p.qty) / tx.quantity;
      const ok = sell && buy && !idx.pending, costTRY = buy ? cost * buy.rate : null, costTax = ok ? costTRY * (idx.indexed ? idx.ratio : 1) : null, saleTRY = sell ? sale * sell.rate : null;
      rows.push({ qty: p.qty, buyDate: p.acquired, cost, buyRate: buy?.rate ?? null, buyRateDate: buy?.date ?? null, costTRY, ...idx, costTax, sale, sellRate: sell?.rate ?? null, sellRateDate: sell?.date ?? null, saleTRY, gainNative: sale - cost, gain: ok ? saleTRY - costTax : null, zeroCost: !(p.unitCost > 0), assumedDate: p.dateSource === 'varsayılan' });
    }
    if (missing > EPS) rows.push({ qty: missing, noLot: true, gain: null });
    const y = (years[tx.date.slice(0, 4)] ||= { year: tx.date.slice(0, 4), sales: [], profit: 0, loss: 0, open: 0 });
    y.sales.push({ symbol: tx.symbol, currency, etf, date: tx.date, qty: tx.quantity, price: tx.price, platform: tx.platform || null, parts: rows });
    for (const r of rows) { if (r.gain == null) y.open++; else if (r.gain >= 0) y.profit += r.gain; else y.loss += r.gain; }
  }
  return Object.values(years).map((y) => ({ ...y, net: y.profit + y.loss })).sort((a, b) => (a.year < b.year ? 1 : -1));
}

/** Mali müşavire verilecek tablo (Excel'in Türkçe sürümüne uygun: ; ve ondalık virgül). */
export function foreignCsv(y, note) {
  const n = (v, d = 2) => (v == null ? '' : v.toFixed(d).replace('.', ',')), tr = (d) => (d ? d.split('-').reverse().join('.') : ''), cell = (s) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ['Sembol', 'Para birimi', 'Adet', 'Alış tarihi', 'Alış maliyeti (döviz)', 'Alış kuru (TCMB döviz alış)', 'Alış maliyeti (TL)', 'Yİ-ÜFE artışı (%)', 'Endekslendi mi', 'Vergiye esas maliyet (TL)', 'Satış tarihi', 'Net satış (döviz)', 'Satış kuru (TCMB döviz alış)', 'Net satış (TL)', 'Kazanç (TL)', 'Kurum'];
  const rows = y.sales.flatMap((s) => s.parts.map((p) => [s.symbol, s.currency, n(p.qty, 4), tr(p.buyDate), n(p.cost), n(p.buyRate, 4), n(p.costTRY), p.ratio == null ? '' : n((p.ratio - 1) * 100), p.noLot ? 'alış kaydı yok' : p.pending ? 'endeks açıklanmadı' : p.indexed ? 'evet' : 'hayır', n(p.costTax), tr(s.date), n(p.sale), n(p.sellRate, 4), n(p.saleTRY), n(p.gain), s.platform || '']));
  return [head, ...rows, [], ['Toplam kâr (TL)', n(y.profit)], ['Toplam zarar (TL)', n(y.loss)], ['Net kazanç (TL)', n(y.net)], ...(y.open ? [['Hesaplanamayan satır', String(y.open)]] : []), [], [note]].map((r) => r.map((x) => cell(String(x))).join(';')).join('\r\n');
}
