// Stres testi (server/stres.js). Çevrimdışı, saf; beklenen değerler elle hesaplandı.
import { fundKind, assetKind, weeklyBeta, parseShock, applyShock } from '../server/stres.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// Gerçek TEFAS unvanları
const K = [
  ['İŞ PORTFÖY BIST TEKNOLOJİ AĞIRLIK SINIRLAMALI ENDEKSİ HİSSE SENEDİ (TL) FONU (HİSSE SENEDİ YOĞUN FON)', 'equity'],
  ['AK PORTFÖY AMERİKA YABANCI HİSSE SENEDİ FONU', 'fx'], ['AHLATCI PORTFÖY ALTIN FONU', 'fx'],
  ['X PORTFÖY PARA PİYASASI (TL) FONU', 'money'], ['X PORTFÖY KISA VADELİ BORÇLANMA ARAÇLARI (TL) FONU', 'bond'],
  ['X PORTFÖY BİRİNCİ SERBEST (DÖVİZ) FON', 'fx'], ['X PORTFÖY SERBEST FON', 'unknown'], ['X PORTFÖY BİRİNCİ DEĞİŞKEN FON', 'unknown'],
];
for (const [title, kind] of K) assert(`fon türü: ${title.slice(0, 45)} → ${kind}`, fundKind(title).kind === kind, fundKind(title).kind);
assert('kısa vadeli borçlanma: vade 0,2 yıl', fundKind(K[4][0]).duration === 0.2);
assert('dolar cinsi hisse kurla oynar', assetKind({ asset_type: 'stock', currency: 'USD', name: 'Apple' }).kind === 'fx');
assert('BIST hissesi', assetKind({ asset_type: 'stock', currency: 'TRY', isBist: true }).kind === 'equity');
assert('mevduat ya da tanınmayan varlık tahmin edilmez', assetKind({ asset_type: 'bond', currency: 'TRY' }).kind === 'unknown' && assetKind({ asset_type: 'other', currency: 'TRY' }).kind === 'unknown');

const bench = [100], twice = [100]; for (let i = 0; i < 52; i++) { const x = i % 2 ? -0.01 : 0.02; bench.push(bench.at(-1) * (1 + x)); twice.push(twice.at(-1) * (1 + 2 * x)); }
assert('beta: iki kat oynayan → 2', near(weeklyBeta(twice, bench), 2));
assert('beta: 26 haftadan az veri → null', weeklyBeta(twice.map((v, i) => (i < 40 ? null : v)), bench) === null);

const P = [
  { key: 'H', label: 'H', value: 1000, kind: 'equity', beta: 1.2 }, { key: 'A', label: 'A', value: 500, kind: 'fx' },
  { key: 'B', label: 'B', value: 400, kind: 'bond', duration: 3 }, { key: 'N', label: 'N', value: 100, kind: 'cash' }, { key: '?', label: '?', value: 50, kind: 'unknown' },
];
const S = (x) => applyShock(P, parseShock(x));
assert('dolar +%20: yalnız 500 TL’lik döviz varlığı → +100', near(S({ usd: 20 }).change, 100) && S({ usd: 20 }).ignored.equityUsd);
assert('BIST −%30, beta 1,2: 1000 → −360', near(S({ bist: -30 }).change, -360));
assert('faiz +5 puan, vade 3 yıl: 400 → −60', near(S({ rate: 5 }).change, -60) && S({ rate: 5 }).ignored.equityRate && S({ rate: 5 }).assumedDuration);
const all = S({ usd: 20, bist: -30, rate: 5 });
assert('üçü birden: 100 − 360 − 60 = −320', near(all.change, -320) && near(all.after, 2050 - 320) && near(all.changePct, (-320 / 2050) * 100));
const row = (r, k) => r.rows.find((x) => x.key === k);
assert('faiz senaryosunda hisse ve döviz %0 değil, hesaplanmadı', row(S({ rate: 5 }), 'H').changePct === null && row(S({ rate: 5 }), 'A').unmodeled && row(S({ rate: 5 }), 'N').changePct === 0);
assert('dolar senaryosunda BIST hissesi hesaplanmadı; BIST de girilirse hesaplanır', row(S({ usd: 20 }), 'H').unmodeled && !row(S({ usd: 20, bist: -30 }), 'H').unmodeled);
assert('hesaplanabilen etki yoksa belirtilir', applyShock([P[0], P[3]], parseShock({ rate: 5 })).nothing && !S({ rate: 5 }).nothing);
assert('bilinmeyen varlık listelenir, toplamda değişmeden kalır', all.missing.length === 1 && all.missing[0].key === '?' && near(all.before, 2050));
assert('betasız hisse: BIST senaryosunda hesaplanmaz', applyShock([{ key: 'Y', label: 'Y', value: 10, kind: 'equity', beta: null }], parseShock({ bist: -30 })).missing.length === 1);
assert('değer sıfırın altına inmez', near(applyShock([{ key: 'Z', label: 'Z', value: 10, kind: 'equity', beta: 2 }], parseShock({ bist: -80 })).after, 0));
assert('boş değer 0 sayılır; geçersiz değer reddedilir', parseShock({ usd: '' }).usd === 0 && throws(() => parseShock({ usd: 'abc' })) && throws(() => parseShock({ bist: -100 })));

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
