// Fon röntgeni (server/fon-icerik.js). Çevrimdışı, saf; beklenen değerler elle hesaplandı.
import { breakdown, flow, lookThrough, directGroup, CODES, GROUPS } from '../server/fon-icerik.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;

assert('her kodun grubu tanımlı', Object.values(CODES).every(([l, g]) => l && GROUPS[g]));
// TEFAS yanıt biçimi (29.12.2026, HAI)
const hai = breakdown({ fonKodu: 'HAI', fonUnvan: 'AHLATCI PORTFÖY ALTIN FONU', tarih: '2026-12-29', byf: 0.84, khtl: 3.47, km: 51.62, kmbyf: 26.54, vint: 0.46, yyf: 17.07, hs: null, bilFiyat: '1798551045676' });
assert('kalemler sıralı, toplam 100, boşlar atılır', hai[0].code === 'km' && hai.length === 6 && near(hai.reduce((a, x) => a + x.pct, 0), 100));
const odd = breakdown({ fonKodu: 'X', yeni: 60, r: -20, hs: 60 });
assert('tanınmayan kod atılmaz; eksi pay korunur', odd.find((x) => x.code === 'yeni').group === 'diger' && odd.at(-1).pct === -20);

const d = (tarih, fiyat, tedPaySayisi, kisiSayisi) => ({ tarih, fiyat, tedPaySayisi, kisiSayisi, portfoyBuyukluk: fiyat * tedPaySayisi });
// +100 pay × 11 − 50 pay × 12 = 500; başlangıç büyüklüğü 10.000 → %5
const f = flow([d('2026-12-03', 12, 1050, 9), d('2026-12-01', 10, 1000, 10), d('2026-12-02', 11, 1100, 12)]);
assert('net giriş 500 TL, %5; sıra önemsiz', near(f.net, 500) && near(f.pct, 5) && f.from === '2026-12-01' && f.investorsChange === -1);
assert('yalnız fiyat artarsa giriş 0', near(flow([d('2026-12-01', 10, 1000, 1), d('2026-12-02', 13, 1000, 1)]).net, 0));
assert('bozuk gün gözlem sayılmaz', near(flow([d('2026-12-01', 10, 1000, 1), d('2026-12-02', 0, 0, 0), d('2026-12-03', 10, 1010, 1)]).net, 100));
assert('pay bölünmesi şüphesi ya da tek gözlem: hesaplanmaz', flow([d('2026-12-01', 10, 1000, 1), d('2026-12-02', 1, 10000, 1)]) === null && flow([d('2026-12-01', 10, 1000, 1)]) === null);

// 1.000 TL fon (%60 hisse, %40 altın) + 500 hisse + 500 TL nakit → hisse 1.100, altın 400, nakit 500
const L = lookThrough([{ symbol: 'FON', asset_type: 'fund', currency: 'TRY', value: 1000 }, { symbol: 'THYAO', asset_type: 'stock', currency: 'TRY', value: 500 }, { symbol: 'Nakit TRY', asset_type: 'cash', currency: 'TRY', value: 500 }], { FON: { items: [{ group: 'hisse', pct: 60 }, { group: 'maden', pct: 40 }] } });
const g = (k) => L.groups.find((x) => x.group === k);
assert('fon içi + doğrudan: hisse %55 (30 puanı fondan)', near(g('hisse').pct, 55) && near(g('hisse').viaFundsPct, 30) && g('hisse').from[0].symbol === 'FON');
assert('toplam korunur', near(L.groups.reduce((a, x) => a + x.value, 0), 2000) && near(g('maden').value, 400) && L.missing.length === 0);
const M = lookThrough([{ symbol: 'YOK', asset_type: 'fund', currency: 'TRY', value: 100 }], { YOK: null });
assert('içeriği alınamayan fon uydurulmaz, listelenir', M.missing[0] === 'YOK' && M.groups[0].group === 'fon');
assert('doğrudan varlıklar', directGroup({ asset_type: 'stock', currency: 'USD' }) === 'yhisse' && directGroup({ asset_type: 'gold' }) === 'maden' && directGroup({ asset_type: 'cash', currency: 'USD' }) === 'dnakit' && directGroup({ asset_type: 'other' }) === 'diger');

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
