// Makro beklentileri (server/beklenti.js) ve küçük PDF okuyucusu (server/pdf-metin.js). Ağ yok; satırlar 30.12.2026'da kaynaklardan alındı.
import zlib from 'node:zlib';
import { pdfLines } from '../server/pdf-metin.js';
import * as b from '../server/beklenti.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
const near = (x, y, t = 1e-9) => Math.abs(x - y) <= t;

// ── PDF: sıkıştırılmış nesne akışı, ToUnicode, gömülü çizim (form) ──
const glyph = 'ğİ29,3 AyT', hex = (s) => [...s].map((c) => (glyph.indexOf(c) + 1).toString(16).padStart(4, '0')).join('');
const uni = `beginbfchar\n${[...glyph].map((c, i) => `<${(i + 1).toString(16).padStart(4, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar`;
const st = (n, dict, s) => { const d = zlib.deflateSync(Buffer.from(s, 'latin1')); return Buffer.concat([Buffer.from(`${n} 0 obj\n<<${dict}/Filter/FlateDecode/Length ${d.length}>>stream\r\n`), d, Buffer.from('\r\nendstream\nendobj\n')]); };
const inner = ['<</Type/Page/Contents 5 0 R/Resources<</Font<</F1 3 0 R>>/XObject<</M1 6 0 R>>>>>>', '<</Type/Font/Subtype/Type0/ToUnicode 4 0 R>>'];
const pdf = (extra = '') => Buffer.concat([Buffer.from(`%PDF-1.7\n${extra}`), st(1, `/Type/ObjStm/N 2/First ${`2 0 3 ${inner[0].length + 1} `.length}`, `2 0 3 ${inner[0].length + 1} ${inner.join(' ')}`), st(4, '', uni),
  st(5, '', `BT /F1 10 Tf 1 0 0 1 50 700 Tm [<${hex('Ay')}>-300<${hex('ğ')}>] TJ ET /M1 Do`),
  st(6, '/Type/XObject/Subtype/Form/Resources<</Font<</F1 3 0 R>>>>', `q 2 0 0 2 0 0 cm BT /F1 5 Tf 1 0 0 1 10 40 Tm <${hex('2')}> Tj 1 0 0 1 12.9 40 Tm <${hex('9,93')}> Tj 1 0 0 1 60 40 Tm <${hex('3,2')}> Tj 1 0 0 1 10 60 Tm <${hex('İ')}> Tj ET Q`)]);
const pl = pdfLines(pdf());
assert('PDF: sayfa ve gömülü çizim, Türkçe harf, satır sırası', pl.length === 2 && pl[0].join() === 'Ay ğ' && pl[1][0] === 'İ');
assert('PDF: bölünmüş rakam birleşir, sütunlar ayrı kalır', pl[1][1] === '29,93 3,2');
assert('PDF: şifreli ya da PDF olmayan dosya reddedilir', /Şifreli/.test(err(() => pdfLines(pdf('trailer<</Encrypt 9 0 R>>')))) && err(() => pdfLines(Buffer.from('<html>'))));

// ── TCMB anketi (Aralık 2026) ──
const PKA = [
  ['(1) 2026 yılı Aralık ayı Piyasa Katılımcıları Anketi, 7 – 9 Aralık 2026 tarihleri arasında uygulanmıştır .', 'Katılımcıların cari yıl sonu tüketici enflasyonu (TÜFE) beklentisi bir önceki anket döneminde yüzde 30,04 iken, bu', 'anket döneminde yüzde 29,93 olmuştur.'],
  ['döneminde yüzde 35,91 iken, bu anket döneminde yüzde 39,00 olmuştur . Aralık ayı Para Politikası Kurulu toplantısı', 'için TCMB politika faiz oranı beklentisi bu anket döneminde yüzde 36,00 olarak gerçekleşmiştir.'],
  ['Cari Ay 1 Ay Sonrası 2 Ay Sonrası (Ocak - Aralık) 12 Ay Sonrası', 'Tüketici enflasyonu beklentiniz nedir? (%) 0,79 3,85 2,26 29,93 24,11 24,11 18,58 12,32', 'Yıllık GSYH büyüme beklentiniz nedir? ((+) Büyüme, (-) Küçülme) (%) 2,8 3,8', 'İlk Toplantı İkinci Toplantı Üçüncü Toplantı Cari Yıl Sonu', 'Önümüzdeki Para Politikası Kurulu toplantıları için', '36,00 36,00 34,82 36,00 29,23 29,23 23,11'],
];
const p = b.parsePka(PKA), swap = (x, y) => PKA.map((s) => s.map((l) => l.replace(x, y)));
assert('TCMB tablosu', p.survey === '2026-12' && p.asOf === '2026-12-09' && p.monthly.join() === '0.79,3.85,2.26' && p.yearEnd === 29.93 && p.gdp.join() === '2.8,3.8' && p.rates.join() === '36,36,34.82' && p.firstMeeting === '2026-12');
assert('bölünmüş, eksik ya da metinle çelişen rakam reddedilir', [['29,93 24,11 24,11', '2 9,93 24,11 24,11'], ['0,79 3,85', '3,85'], ['2,26 29,93', '2,26 29,39'], ['36,00 36,00 34,82', '36,00 34,82']].every(([x, y]) => /okunamadı/.test(err(() => b.parsePka(swap(x, y))))));

// TÜFE (TCMB): Kasım 2026 yıllık 30,08; geçen yılın aylıkları Ara 0,89 · Oca 4,84 · Şub 2,96
const tufe = [['2025-12', 30.89, 0.89], ['2026-01', 30.65, 4.84], ['2026-02', 31.53, 2.96], ['2026-11', 30.08, 1.11]].map(([month, yearlyPct, monthlyPct]) => ({ month, yearlyPct, monthlyPct }));
const at = (d, h = 11) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00Z`), rel = [{ id: 'tr_rate', at: at('2027-01-21') }, { id: 'tr_rate', at: at('2027-03-18') }, { id: 'tr_rate', at: at('2027-04-22') }];
const E = b.pkaExpectations(p, tufe, rel), cpi = E.filter((e) => e.id === 'tr_cpi'), rt = E.filter((e) => e.id === 'tr_rate');
assert('aralık: anketin kendi yıllık rakamı', cpi[0].period === '2026-12' && cpi[0].value === 29.93 && !cpi[0].derived);
// 1,2993 × 1,0385 / 1,0484 − 1 = %28,70
assert('ocak: aylık beklentiden zincirlenir', cpi[1].derived && near(cpi[1].value, 28.7, 0.011) && cpi[2].period === '2027-02');
// Zincirin sağlaması: aralığı da aylık beklentiden hesaplasaydık 30,08 → %29,95; anket 29,93
assert('zincir hesabı anketle uyumlu', near(((1.3008 * 1.0079) / 1.0089 - 1) * 100, 29.93, 0.05));
assert('açıklanmış ay ve kopuk zincir verilmez', b.pkaExpectations(p, [...tufe, { month: '2026-12', yearlyPct: 29.9, monthlyPct: 0.8 }], []).filter((e) => e.id === 'tr_cpi')[0].period === '2027-01' && b.pkaExpectations({ ...p, survey: '2027-03', yearEnd: 24 }, tufe, []).filter((e) => e.id === 'tr_cpi').length === 0);
assert('faiz: ilk toplantı aralıktaydı, ocak ikinci toplantıdır', rt.map((e) => `${e.date}=${e.value}`).join() === '2027-01-21=36,2027-03-18=34.82');
assert('takvimde boşluk varsa toplantı eşleştirilmez', b.pkaExpectations(p, tufe, rel.slice(1)).every((e) => e.id !== 'tr_rate'));

// ── ABD ──
const cl = (row) => `<table><caption>Inflation, year-over-year percent change</caption><thead><tr>${['Month', 'CPI', 'Core CPI', 'PCE', 'Core PCE', 'Updated'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${row}</tbody></table>`;
const c = b.parseCleveland(cl('<tr><td>December 2026</td><td></td><td></td><td>3.57</td><td>3.38</td><td>01/14</td></tr>'));
assert('Cleveland: açıklanan ay boş kalır, yıl dönümü doğru', c.length === 1 && c[0].id === 'us_pce' && c[0].asOf === '2027-01-14' && err(() => b.parseCleveland('<table></table>')));
const spf = (r) => `<p class="datePublished">16 Nov ’26</p><h3>Median Forecasts for Selected Variables in the Current and Previous Surveys</h3><table><tr><th>Real GDP (%)</th><th>Unemployment Rate (%)</th><th>Payrolls (000s/month)</th></tr>${r}</table>`;
const q4 = b.parseSpf(spf('<tr><td>2026:Q4</td><td>2.3</td><td>2.3</td><td>4.3</td><td>4.2</td><td>66.4</td><td>90.0</td></tr><tr><td>2026</td><td>1</td><td>1</td><td>1</td><td>1</td><td>1</td><td>1</td></tr>'), 'u');
assert('Philadelphia: yeni sütun, yalnız çeyrekler', q4.length === 3 && q4.map((x) => x.value).join() === '2.3,4.2,90' && q4[0].asOf === '2026-11-16' && /spf-q1-2027$/.test(b.spfLink('<a href="/x/spf-q4-2026"><a href="/x/spf-q1-2027">')));
const H = ['survey_due_date', 'panel_type', 'question_tag', 'horizon_date', 'aggregation', 'aggregation_value'], sme = (v, d = '2027-01-27', panel = 'Combined') => ['2026-10-19', panel, 'fftr_pathofmodes', d, 'pctl50', v];
const ny = b.parseSme([H, sme('0.0413'), sme('0.04', '2027-03-17'), sme('0.05', '2027-01-27', 'Dealer')]);
assert('New York: orta nokta aralığa çevrilir', ny.length === 2 && ny[0].value.join() === '4,4.25' && ny[1].value === 4);

// ── Birleştirme, sapma, kayıt ──
const now = at('2027-01-10'), list = [...E, ...c.map((x) => ({ ...x, id: 'us_cpi', value: 3.4, asOf: '2027-01-08' })), ...q4, ...ny];
const M = (events, n = now) => ({ now: n, indicators: [{ id: 'tr_cpi', current: { period: '2026-11' }, next: null }, { id: 'tr_gdp', current: null, next: null }, { id: 'us_rate', current: null, next: { at: at('2027-01-27', 19), period: null } }, { id: 'us_unemp', current: { period: '2026-11' }, next: { at: at('2027-02-05'), period: '2026-12' } }], events });
const cpiEv = { id: 'us_cpi', period: '2026-12', estimate: null, at: at('2027-01-13'), actual: null };
const A = b.attachExpectations(M([cpiEv, { id: 'us_gdp', period: '2026-Q4', estimate: 2, at: at('2027-02-25'), actual: null }]), list, {});
const ind = Object.fromEntries(A.macro.indicators.map((x) => [x.id, x.expected]));
assert('göstergeler: tarihi belli olmayan TÜFE, yıl geneli büyüme, toplantı günü, çeyrek', ind.tr_cpi[0].value === 29.93 && ind.tr_gdp.length === 2 && ind.us_rate[0].value.join() === '4,4.25' && ind.us_unemp[0].scope === 'quarter');
assert('beklenti kaydedilir; ikinci GSYH tahminine beklenti yazılmaz', A.log['us_cpi|2026-12'].value === 3.4 && A.macro.events[1].expected === null);
// Açıklandıktan sonra kaynak ayı siler: kayıttaki beklentiyle 3,6 − 3,4 = +0,2
const B = b.attachExpectations(M([{ ...cpiEv, actual: 3.6 }], at('2027-01-14')), list.filter((x) => x.id !== 'us_cpi'), A.log);
assert('sapma açıklama öncesi kayda göre', B.macro.events[0].surprise === 0.2 && B.macro.events[0].expected.value === 3.4);
const late = b.attachExpectations(M([{ ...cpiEv, actual: 3.6 }], at('2027-01-14')), list.map((x) => (x.id === 'us_cpi' ? { ...x, asOf: '2027-01-13' } : x)), {});
assert('açıklama gününden sonraki tahmin beklenti sayılmaz', late.macro.events[0].expected === null);
assert('ölçüsü farklıysa sapma yok; aralıkta orta nokta', b.surprise(4, q4[1]) === null && b.surprise([4.25, 4.5], ny[0]) === 0.25 && b.surprise(null, ny[0]) === null);
assert('değişmeyen kayıt yeniden yazılmaz', b.attachExpectations(M([cpiEv]), list, A.log).log === A.log);

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
