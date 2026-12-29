// TÜFE okuma ve enflasyon hesabı (server/enflasyon.js). Çevrimdışı, saf.
import { parseTufeTable, inflationBetween, realReturnPct, tufeThrough, nextMonth, realReturn, usdReturn } from '../server/enflasyon.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// 2025-01 … 2026-02, her ay %2 (yıllık bileşik %26,82)
const months = []; for (let m = '2025-01'; m <= '2026-02'; m = nextMonth(m)) months.push(m);
const html = (list, y = '26.82', mo = '2.00') => `<table>${[...list].reverse().map((m) => `<tr>\n<td style="x">${m.slice(5)}-${m.slice(0, 4)}</td>\n<td>${y}</td>\n<td>${mo}</td></tr>`).join('')}</table>`;
const rows = parseTufeTable(html(months));

assert('tablo okunur, aya göre artan', rows.length === 14 && rows[0].month === '2025-01' && rows.at(-1).month === '2026-02' && rows[0].monthlyPct === 2);
assert('ondalık virgül de okunur', parseTufeTable(html(months, '26,82', '2,00'))[0].monthlyPct === 2);
assert('boş sayfa hata verir', throws(() => parseTufeTable('<html></html>')));
assert('eksik ay hata verir', throws(() => parseTufeTable(html(months.filter((m) => m !== '2025-06')))));
assert('sütunlar yer değiştirirse hata verir', throws(() => parseTufeTable(html(months, '2.00', '26.82'))));

assert('açıklanan son gün', tufeThrough(rows) === '2026-02-28');
assert('tam ay: 31.01 → 28.02 = %2', near(inflationBetween(rows, '2025-01-31', '2025-02-28').pct, 2));
assert('tam yıl: bileşik %26,82', near(inflationBetween(rows, '2025-01-31', '2026-01-31').pct, (1.02 ** 12 - 1) * 100));
assert('yarım ay: 31.03 → 15.04 = 1,02^0,5', near(inflationBetween(rows, '2025-03-31', '2025-04-15').factor, 1.02 ** 0.5));
assert('aynı gün: enflasyon 0', near(inflationBetween(rows, '2025-05-10', '2025-05-10').pct, 0));
const a = inflationBetween(rows, '2025-01-10', '2025-06-20'), b1 = inflationBetween(rows, '2025-01-10', '2025-03-07'), b2 = inflationBetween(rows, '2025-03-07', '2025-06-20');
assert('parçalı dönemler çarpılınca bütüne eşit', near(a.factor, b1.factor * b2.factor));
const p = inflationBetween(rows, '2026-01-31', '2026-04-10');
assert('açıklanmamış ay tahmin edilmez: son açıklanan günde durur', p.partial && p.through === '2026-02-28' && near(p.pct, 2));
assert('dönem tümüyle açıklanmamış aylarda: null', inflationBetween(rows, '2026-03-05', '2026-04-10') === null);
assert('veriden önce başlayan dönem: null', inflationBetween(rows, '2024-12-01', '2025-04-10') === null);

assert('reel getiri: %40 nominal, %30 enflasyon → %7,69', near(realReturnPct(40, 30), 7.692307, 1e-5));
assert('enflasyonun altında getiri reel zarardır', near(realReturnPct(20, 30), -7.692307, 1e-5));

// ── Seri üzerinden reel ve dolar getirisi ──
const L = (...x) => x.map(([date, level]) => ({ date, level }));
const rr = realReturn(L(['2025-01-31', 100], ['2025-02-28', 110]), rows);
assert('reel: %10 getiri, %2 enflasyon → %7,843', near(rr.pct, (1.10 / 1.02 - 1) * 100) && !rr.partial);
const rp = realReturn(L(['2026-01-31', 100], ['2026-02-27', 104], ['2026-04-10', 150]), rows);
assert('reel: TÜFE\'siz günlerin kazancı sayılmaz (150 değil 104 esas)', rp.partial && near(rp.nominalPct, 4) && rp.through === '2026-02-28' && near(rp.pct, (1.04 / 1.02 - 1) * 100));
assert('reel: dönem tümüyle açıklanmamışsa null', realReturn(L(['2026-03-05', 100], ['2026-04-10', 110]), rows) === null);
const usd = new Map([['2025-01-31', 30], ['2025-02-27', 33]]);
const ur = usdReturn(L(['2025-01-31', 100], ['2025-02-28', 110]), usd);
assert('dolar: TL %10, kur %10 → %0 (önceki son kur kullanılır)', near(ur.pct, 0) && near(ur.usdChangePct, 10));
assert('dolar: kur düşerse dolar getirisi TL getirisinden yüksek', near(usdReturn(L(['2025-01-31', 100], ['2025-02-28', 110]), new Map([['2025-01-31', 40], ['2025-02-28', 32]])).pct, 37.5));
assert('dolar: dönem başında kur yoksa null', usdReturn(L(['2025-01-01', 100], ['2025-02-28', 110]), usd) === null);

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
