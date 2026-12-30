// Yurt dışı hisse satışında vergiye esas kazanç (server/tax/yurtdisi.js, yufe.js). Saf; ağ yok. Değerler GİB örneği ve elle hesap.
import { parseYufe, yufeIndex, prevMonth } from '../server/tax/yufe.js';
import { indexation, foreignTxs, matchSales, foreignGains, foreignDividends, openGains, foreignCsv, DIVIDEND_LIMIT } from '../server/tax/yurtdisi.js';
import { buildLots } from '../server/tax/fifo.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

// TCMB sayfasından alınan gerçek oranlar (30.12.2026): Yİ-ÜFE yıllık ve aylık
const T = [['12-2025', 27.67, 0.75], ['01-2026', 27.17, 2.67], ['02-2026', 27.56, 2.43], ['03-2026', 28.08, 2.30], ['04-2026', 28.59, 3.17], ['05-2026', 28.93, 2.75], ['06-2026', 28.09, 1.80], ['07-2026', 27.83, 1.52], ['08-2026', 27.95, 2.57], ['09-2026', 27.38, 2.07], ['10-2026', 27.41, 1.65], ['11-2026', 28.00, 1.31]];
const html = (rows) => `<table>${[['11-2025', 27.23, 0.84], ...rows].map(([m, y, a]) => `<tr><td>${m}</td><td>&nbsp;</td><td><p>${y}</p></td><td></td><td>${a}</td></tr>`).join('')}</table>`;
const rows = parseYufe(html(T)), index = yufeIndex(rows);
assert('TCMB tablosu okunur; bozuksa hata', rows.length === 13 && rows.at(-1).month === '2026-11' && /eksik ay/.test(err(() => parseYufe(html([['01-2025', 1, 1], ...T])))) && /tutarsız/.test(err(() => parseYufe(html(T.map(([m, y]) => [m, y, 9]))))) && /okunamadı/.test(err(() => parseYufe(''))));
assert('GİB tablosu esas; sonraki aylar yıllık orandan', index['2023-11'].value === 2882.04 && index['2025-07'].value === 4409.73 && !index['2025-12'].derived && near(index['2026-11'].value, 4747.63 * 1.28) && index['2026-11'].derived && !index['2026-12']);
// İki yol (yıllık oran, aylık zincir) aynı endekse çıkmalı
assert('aylık zincirle sağlama', near(T.slice(1).reduce((a, r) => a * (1 + r[2] / 100), 4783.04), index['2026-11'].value, 5));
assert('önceki ay', prevMonth('2026-01-15') === '2025-12' && prevMonth('2026-10-01') === '2026-09');

// GİB rehberi 2026 §4 Örnek 3: 19.12.2023 → 11.08.2025, 5.000.000 TL → 7.650.362 TL
const g = indexation('2023-12-19', '2025-08-11', index);
assert('GİB örneği: 5.000.000 → 7.650.362', g.indexed && Math.floor(5e6 * g.ratio) === 7650362);
assert('%10 altında artırım yok; aynı ay oran 1', !indexation('2025-08-11', '2025-12-10', index).indexed && indexation('2026-03-02', '2026-03-28', index).ratio === 1);
assert('açıklanmamış ay tahmin edilmez', indexation('2025-08-11', '2027-01-02', index).pending);
assert('tam %10 dahildir; sınırdaki tahmini endeks işaretlenir', indexation('2026-02-01', '2026-06-01', { '2026-01': { value: 100, derived: false }, '2026-05': { value: 110, derived: true } }).indexed && indexation('2026-02-01', '2026-06-01', { '2026-01': { value: 100, derived: false }, '2026-05': { value: 110, derived: true } }).border);

const tx = (date, type, quantity, price, o = {}) => ({ date, type, symbol: 'AAPL.US', asset_type: 'stock', currency: 'USD', quantity, price, fee: 0, fx_rate: 99, platform: 'X', ...o });
const RATE = { '2023-12-19': 29, '2025-02-10': 36, '2025-08-11': 40, '2025-09-10': 41 };
const run = (txs) => { const f = foreignTxs(txs); return { f, years: foreignGains(matchSales(f.txs), f.symbols, (c, d) => (RATE[d] ? { rate: RATE[d], date: d } : null), index) }; };
// Satış 14 × 150 − 7 masraf. 1. lot: 10 × 100 + 1 = 1.001 $ × 29 × 4409,73/2882,04; satış payı (1500 − 5) × 40 = 59.800
// 2. lot: 4 × 120 = 480 $ × 36; Oca→Tem 2025 artışı 4409,73/3861,33 = %14,2 → artırılır; satış payı (600 − 2) × 40 = 23.920
const A = run([tx('2023-12-19', 'BUY', 10, 100, { fee: 1 }), tx('2025-02-10', 'BUY', 5, 120), tx('2025-08-11', 'SELL', 14, 150, { fee: 7 })]).years[0], [p1, p2] = A.sales[0].parts;
assert('ilk giren ilk çıkar; her alış kendi kuru ve endeksiyle', near(p1.gain, 59800 - 1001 * 29 * (4409.73 / 2882.04), 1e-6) && near(p2.gain, 23920 - 480 * 36 * (4409.73 / 3861.33), 1e-6) && p2.qty === 4);
assert('kayıtlı portföy kuru kullanılmaz; dolar K/Z ayrı', p1.buyRate === 29 && near(p1.gainNative, 1495 - 1001));
const B = run([tx('2025-08-11', 'BUY', 10, 100), tx('2025-09-10', 'SELL', 5, 120), tx('2025-09-10', 'SELL', 5, 80)]).years[0];
// 5 × 120 × 41 − 500 × 40 = 4.600; 5 × 80 × 41 − 20.000 = −3.600
assert('aynı yıl kâr ve zarar netleşir', near(B.profit, 4600) && near(B.loss, -3600) && near(B.net, 1000));
const C = run([tx('2025-08-11', 'BUY', 5, 100), tx('2025-08-11', 'SPLIT', 2, 0, { currency: 'TRY' }), tx('2025-09-10', 'SELL', 12, 60)]).years[0];
assert('bölünme maliyeti böler; alış kaydı olmayan adet hesaplanmaz', near(C.sales[0].parts[0].cost, 500) && C.sales[0].parts[1].noLot && C.sales[0].parts[1].qty === 2 && C.open === 1);
assert('kuru alınamayan satır toplama girmez', run([tx('2025-08-12', 'BUY', 1, 100), tx('2025-09-10', 'SELL', 1, 120)]).years[0].open === 1);
const M = run([tx('2025-08-11', 'BUY', 1, 100, { symbol: 'BRK-B', currency: 'TRY' }), tx('2025-09-10', 'SELL', 1, 120, { symbol: 'BRK-B' }), tx('2025-08-11', 'BUY', 1, 1, { symbol: 'THYAO', currency: 'TRY' }), tx('2025-09-10', 'SELL', 1, 2, { symbol: 'THYAO', currency: 'TRY' }), tx('2025-08-11', 'BUY', 1, 1, { symbol: 'BTC', asset_type: 'crypto' })]);
assert('para birimi karışık sembol, BIST ve kripto dışarıda', M.f.mixed.join() === 'BRK-B' && M.years.length === 0);
const lots = buildLots([tx('2025-08-11', 'BUY', 3, 10, { fx_rate: 2 }), tx('2025-09-10', 'SELL', 1, 20)]);
assert('yurt içi FIFO davranışı değişmedi', lots.lots.get('AAPL.US|X')[0].qty === 2 && lots.lots.get('AAPL.US|X')[0].unitCost === 20);
const csv = foreignCsv(A, 'not; uyarı').split('\r\n');
assert('Excel tablosu: ; ayraç, virgüllü ondalık, uyarı', csv[0].split(';').length === 16 && csv[1].startsWith('AAPL.US;USD;10,0000;19.12.2023;1001,00;29,0000;29029,00;53,01;evet;') && csv.at(-1) === '"not; uyarı"');

// ── Temettü ve beyan sınırı ──
const div = (date, price, tax, o = {}) => tx(date, 'DIVIDEND', null, price, { tax, ...o });
const rateOf = (c, d) => (RATE[d] ? { rate: RATE[d], date: d } : null), dv = (t) => foreignDividends(t, (s) => s.endsWith('.US'), rateOf);
const V = dv([div('2025-08-11', 100, 20), div('2025-09-10', 50, 15), div('2025-08-12', 10, 2), div('2025-09-10', 400, 0, { currency: 'TRY' }), div('2025-09-10', 999, 0, { symbol: 'THYAO', currency: 'TRY' }), tx('2025-09-10', 'DRIP', 0.5, 100)])[2025];
// 100 × 40 + 50 × 41 + 400 TL + 0,5 × 100 × 41 = 8.500; kesinti 20 × 40 + 15 × 41 = 1.415
assert('brüt TL toplam ve kesilen vergi; kuru olmayan sayılır, BIST girmez', near(V.gross, 8500) && near(V.withheld, 1415) && V.open === 1 && V.rows.length === 5);
assert('%30 kesinti ve yazılmamış kesinti işaretlenir', !V.rows[0].overTreaty && V.rows[1].overTreaty && V.rows[3].noTax);
assert('sınır: resmî rakamlar; bilinmeyen yıl uydurulmaz', DIVIDEND_LIMIT[2025] === 18000 && DIVIDEND_LIMIT[2026] === 22000 && DIVIDEND_LIMIT[2027] === undefined);

// ── Yıl sonu: elde kalan 1 adet (120 $, 10.02.2025) bugün 150 $'dan satılsaydı ──
const O = foreignTxs([tx('2023-12-19', 'BUY', 10, 100), tx('2025-02-10', 'BUY', 1, 120), tx('2025-08-11', 'SELL', 10, 150), tx('2025-02-10', 'BUY', 1, 1, { symbol: 'YOK.US' })]);
const G = openGains(O.txs, O.symbols, { 'AAPL.US': { price: 150, currency: 'USD' } }, '2025-08-11', rateOf, index);
assert('yalnız elde kalan lot, bugünkü fiyatla; fiyatsız listelenir', G.rows.length === 1 && near(G.rows[0].gain, 150 * 40 - 120 * 36 * (4409.73 / 3861.33), 1e-6) && G.unpriced.join() === 'YOK.US');
const csv2 = foreignCsv({ ...B, dividends: V, limit: 18000 }, 'not').split('\r\n');
assert('Excel tablosunda temettü bölümü', csv2.includes('Brüt temettü toplamı (TL);8500,00') && csv2.includes('Beyan sınırı (TL);18000,00') && csv2.at(-1) === 'not');

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
