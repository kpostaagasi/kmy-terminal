// Makro göstergeler (server/makro.js). Çevrimdışı; örnekler kurumların 28-29.12.2026 yanıtlarından küçültüldü.
import { readFileSync } from 'node:fs';
import * as m from '../server/makro.js';

const f = JSON.parse(readFileSync(new URL('./fixtures/makro.json', import.meta.url), 'utf8'));
let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const eq = (name, a, b) => assert(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? '' : `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
const T = (s) => Date.parse(s);

// ── Değerler ──
const bls = m.parseBls(f.bls);
eq('CPI yıllık: 336,040 / 324,122 → %3,7', [bls.us_cpi.period, bls.us_cpi.value], ['2026-11', 3.7]);
eq('CPI önceki: Ekim 2025 yayımlanmadığı için Eylül', bls.us_cpi.prev, { period: '2026-09', value: 3.7 });
eq('ABD işsizlik', bls.us_unemp, { period: '2026-11', value: 4, prev: { period: '2026-10', value: 4.1 } });
eq('tarım dışı istihdam: aylık fark (bin)', bls.us_nfp, { period: '2026-11', value: -6, prev: { period: '2026-10', value: 144 } });
assert('BLS hata yanıtı reddedilir', throws(() => m.parseBls({ status: 'REQUEST_NOT_PROCESSED', message: ['limit'] })));
eq('PCE', m.parseBeaPce(f.pce), { period: '2026-11', value: 3.8, prev: { period: '2026-10', value: 3.9 } });
eq('ABD büyüme', m.parseBeaGdp(f.gdp), { period: '2026-Q3', value: 4.3, estimate: 3, prev: { period: '2026-Q2', value: 2.2 } });
assert('PCE sayfası büyüme diye okunmaz', throws(() => m.parseBeaGdp(f.pce)) && throws(() => m.parseBeaPce(f.gdp)));
eq('Türkiye işsizlik (OECD): TÜİK bülteniyle aynı, %8,3 / %8,4', m.parseOecdUnemp(f.oecdUnemp), { period: '2026-10', value: 8.3, prev: { period: '2026-09', value: 8.4 } });
eq('Türkiye büyüme (OECD): TÜİK bülteniyle aynı, %3,0 / %2,2', m.parseOecdGdp(f.oecdGdp), { period: '2026-Q3', value: 3, prev: { period: '2026-Q2', value: 2.2 } });
assert('OECD: boş ya da yanlış seri reddedilir', throws(() => m.parseOecdUnemp('NoResultsFound')) && throws(() => m.parseOecdUnemp(f.oecdGdp)) && throws(() => m.parseOecdGdp(f.oecdUnemp)));
eq('TCMB faizi: son değişiklik', m.parseTcmbRate(f.tcmb).at(-1), { date: '2026-10-23', rate: 36 });
const fed = m.parseFedTarget(f.effr);
eq('Fed aralığı', fed.changes.at(-1), { date: '2026-12-10', from: 4, to: 4.25 });
assert('boş yanıtlar hata verir', [m.parseTcmbRate, m.parseBeaPce, m.parseBeaGdp, m.parseFomc].every((fn) => throws(() => fn('<html></html>'))) && throws(() => m.parseFedTarget({})) && throws(() => m.parseTuikDates({})) && throws(() => m.parseBeaDates({})));

// ── Tarihler ──
const tuik = m.parseTuikDates(f.tuik26);
eq('TÜFE: 3 Aralık 10.00 İstanbul, dönem Kasım', tuik.filter((x) => x.id === 'tr_cpi').map((x) => [x.at, x.period]).find((x) => x[1] === '2026-11'), [T('2026-12-03T10:00:00+03:00'), '2026-11']);
eq('Türkiye büyüme: III. Çeyrek okunur', tuik.filter((x) => x.id === 'tr_gdp').map((x) => x.period).sort(), ['2026-Q2', '2026-Q3']);
eq('işsizlik: 30 Aralık, dönem Kasım', tuik.filter((x) => x.id === 'tr_unemp' && x.at > T('2026-12-15')).map((x) => [x.at, x.period]), [[T('2026-12-30T10:00:00+03:00'), '2026-11']]);
eq('yayımlanmamış yıl boş liste', m.parseTuikDates(f.tuik27), []);
const bd = m.blsDates();
assert('BLS tablosu: 12 istihdam, 12 CPI, hafta içi', bd.length === 36 && bd.every((x) => ![0, 6].includes(new Date(x.at).getUTCDay())));
eq('BLS kış saati: 8 Ocak 08.30 NY = 16.30 İstanbul', bd.find((x) => x.id === 'us_nfp'), { id: 'us_nfp', at: T('2027-01-08T16:30:00+03:00'), period: '2026-12' });
eq('BLS yaz saati: 14 Temmuz 08.30 NY = 15.30 İstanbul', bd.find((x) => x.id === 'us_cpi' && x.period === '2027-06').at, T('2027-07-14T15:30:00+03:00'));
const bea = m.parseBeaDates(f.beaDates);
eq('BEA: 28 Ocak büyüme, 4. çeyrek öncü', bea.find((x) => x.id === 'us_gdp' && x.at > T('2027-01-01')), { id: 'us_gdp', at: T('2027-01-28T13:30:00Z'), period: '2026-Q4', estimate: 1 });
const fomc = m.parseFomc(f.fomc);
eq('FOMC 2027: 8 toplantı, ilki 27 Ocak 14.00 NY', [fomc.filter((x) => new Date(x.at).getUTCFullYear() === 2027).length, fomc.map((x) => x.at).sort().find((x) => x > T('2027-01-01'))], [8, T('2027-01-27T19:00:00Z')]);

// ── Yenileme kuralı ──
const H = 3600_000, now = T('2026-12-03T12:00:00Z'), rel = now - H;
assert('kayıt yoksa çekilir', m.refreshDue(null, null, now));
assert('taze kayıt, açıklama yok: çekilmez', !m.refreshDue({ fetchedAt: now - H, changedAt: 0 }, null, now));
assert('6 saatte bir çekilir', m.refreshDue({ fetchedAt: now - 6 * H, changedAt: 0 }, null, now));
assert('açıklama saati geçtiyse hemen çekilir', m.refreshDue({ fetchedAt: rel - 60_000, changedAt: 0 }, rel, now));
assert('rakam değişmediyse 15 dakikada bir yoklar', m.refreshDue({ fetchedAt: now - 16 * 60_000, changedAt: 0 }, rel, now) && !m.refreshDue({ fetchedAt: now - 5 * 60_000, changedAt: 0 }, rel, now));
assert('yeni rakam gelince sık yoklama durur', !m.refreshDue({ fetchedAt: now - 30 * 60_000, changedAt: now - 30 * 60_000 }, rel, now));

// ── Birleştirme ──
const values = { tr_unemp: m.parseOecdUnemp(f.oecdUnemp), tr_gdp: m.parseOecdGdp(f.oecdGdp), tr_cpi: { period: '2026-11', value: 30.08, monthlyPct: 1, prev: { period: '2026-10', value: 31 } }, tr_rate: { history: m.parseTcmbRate(f.tcmb).slice(-12) }, ...bls, us_pce: m.parseBeaPce(f.pce), us_gdp: m.parseBeaGdp(f.gdp), us_rate: { history: fed } };
const releases = [...tuik, ...bd, ...bea, ...fomc, ...m.ppkDates([{ type: 'ppk_karar', date: '2027-01-21' }, { type: 'ppk_ozet', date: '2027-01-28' }])];
const out = m.buildMacro({ now: T('2026-12-29T12:00:00Z'), values, releases });
const ind = (id) => out.indicators.find((x) => x.id === id), ev = (id, p) => out.events.find((x) => x.id === id && (p === undefined || x.period === p));
eq('10 gösterge', out.indicators.length, 10);
eq('sıradaki PPK 21 Ocak 14.00', ind('tr_rate').next.at, T('2027-01-21T14:00:00+03:00'));
eq('geçmiş PCE açıklaması: değer ve önceki', [ev('us_pce', '2026-11').actual, ev('us_pce', '2026-11').previous], [3.8, 3.9]);
eq('gelecek PCE: açıklanan boş, önceki son değer', [ev('us_pce', '2026-12').actual, ev('us_pce', '2026-12').previous], [null, 3.8]);
eq('iki sonraki PCE için önceki henüz bilinmez', ev('us_pce', '2027-01').previous, null);
eq('Türkiye işsizlik: son değer ve bekleyen açıklama', [ind('tr_unemp').current.value, ev('tr_unemp', '2026-11').previous, ev('tr_unemp', '2026-11').actual], [8.3, 8.3, null]);
const lag = m.buildMacro({ now: T('2026-12-30T12:00:00Z'), values, releases });
const lagInd = lag.indicators.find((x) => x.id === 'tr_unemp');
eq('TÜİK açıkladı, OECD gecikti: eski rakam yeni diye gösterilmez', [lagInd.current.period, lagInd.last.period, lag.events.find((x) => x.id === 'tr_unemp' && x.period === '2026-11').actual], ['2026-10', '2026-11', null]);
assert('olaylar zamana göre sıralı', out.events.every((e, i, a) => !i || a[i - 1].at <= e.at));
const dec = m.buildMacro({ now: T('2026-12-12T12:00:00Z'), values, releases }).events.find((x) => x.id === 'us_rate' && x.at < T('2026-12-12'));
eq('Fed 9 Aralık kararı: 3,75–4,00 → 4,00–4,25', [dec.previous, dec.actual], [[3.75, 4], [4, 4.25]]);
const stale = m.buildMacro({ now: T('2027-01-08T14:00:00Z'), values, releases }).events.find((x) => x.id === 'us_unemp' && x.period === '2026-12');
eq('açıklama saati geçti, veri eski: eski rakam yeni diye gösterilmez', stale.actual, null);

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
