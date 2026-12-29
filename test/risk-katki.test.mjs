// Riske katkı ve alpha (server/risk-katki.js). Çevrimdışı, saf; beklenen değerler elle hesaplandı.
import { weeklyGrid, sampleAt, riskContribution, jensenAlpha, inflationSharpe } from '../server/risk-katki.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const g = weeklyGrid('2026-06-15');
assert('ızgara: 53 gün, 7 gün aralık', g.length === 53 && g.at(-1) === '2026-06-15' && g[0] === '2025-06-16');
const smp = sampleAt(new Map([['2026-01-01', 10], ['2026-01-09', 12]]), ['2025-12-31', '2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26']);
assert('önceki son fiyat kullanılır; 10 günden eskisi kullanılmaz', JSON.stringify(smp) === JSON.stringify([null, 10, 12, 12, null]), JSON.stringify(smp));

// Getirisi +a, −a diye giden seri (52 hafta)
const zig = (a, flip = 1) => { const l = [100]; for (let i = 0; i < 52; i++) l.push(l.at(-1) * (1 + (i % 2 ? -a : a) * flip)); return l; };
const A = (key, weight, levels) => ({ key, label: key, weight, levels });
const by = (r, k) => r.rows.find((x) => x.key === k)?.contributionPct;

// Aynı yönde, biri iki kat oynak, eşit ağırlık: katkı 2/3 ve 1/3
const r1 = riskContribution([A('X', 0.5, zig(0.02)), A('Y', 0.5, zig(0.01))]);
assert('iki kat oynak varlık: %66,7 / %33,3', near(by(r1, 'X'), 200 / 3) && near(by(r1, 'Y'), 100 / 3) && r1.weeks === 52);
assert('sıralama: en çok katkı üstte', r1.rows[0].key === 'X');
const r2 = riskContribution([A('X', 0.2, zig(0.02)), A('CASH:TRY', 0.8, null)]);
assert('TL nakit dalgalanmaz: katkı 0, tüm risk hissede', near(by(r2, 'X'), 100) && near(by(r2, 'CASH:TRY'), 0));
const r3 = riskContribution([A('X', 0.5, zig(0.02)), A('H', 0.5, zig(0.01, -1))]);
assert('ters hareket eden varlık eksi katkı yapar (200 / −100), toplam 100', near(by(r3, 'X'), 200) && near(by(r3, 'H'), -100));
const young = zig(0.03).map((v, i) => (i < 40 ? null : v));
const r4 = riskContribution([A('X', 0.6, zig(0.02)), A('YENI', 0.4, young)]);
assert('26 haftadan kısa geçmiş: hesaba katılmaz, listelenir', by(r4, 'YENI') === undefined && r4.missing[0].key === 'YENI' && near(r4.missing[0].weightPct, 40) && near(by(r4, 'X'), 100));
const mid = zig(0.02).map((v, i) => (i < 20 ? null : v));
const r5 = riskContribution([A('X', 0.5, zig(0.02)), A('M', 0.5, mid)]);
assert('ortak dönem en kısa geçmişe göre, sebebi belirtilir', r5.weeks === 32 && r5.limitedBy.join() === 'M' && !r1.limitedBy.length);
assert('hiç fiyat geçmişi yoksa boş', riskContribution([A('Z', 1, new Array(53).fill(null))]).rows.length === 0);
assert('yalnız nakit: boş', riskContribution([A('CASH:TRY', 1, null)]).rows.length === 0);

// Portföy %50, ölçüt %40, risksiz %30, beta 0,5 → 50 − (30 + 0,5 × 10) = 15
assert('alpha: 15 puan', near(jensenAlpha({ ret: 0.5, bench: 0.4, rf: 0.3, beta: 0.5 }), 0.15));
assert('alpha: beta yoksa null', jensenAlpha({ ret: 0.5, bench: 0.4, rf: 0.3, beta: null }) === null);
// 730 günde %21 reel → yıllık %10; volatilite %20 → 0,5
assert('enflasyona göre Sharpe: 0,5', near(inflationSharpe({ realPct: 21, days: 730, vol: 0.2, count: 500 }), 0.5));
assert('enflasyona göre Sharpe: az veri ya da sıfır volatilite → null', inflationSharpe({ realPct: 21, days: 730, vol: 0.2, count: 20 }) === null && inflationSharpe({ realPct: 21, days: 730, vol: 0, count: 500 }) === null);

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
