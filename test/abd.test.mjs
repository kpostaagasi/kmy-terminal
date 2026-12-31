// ABD hisseleri (server/abd.js) ve portföye etkisi. Beklenen değerler elle hesaplandı; Yahoo sahte fetch ile yanıtlar.
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

process.env.BORSA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-abd-'));
const Y = { AAPL: [320, 'USD', 'EQUITY', 'Apple Inc.'], VOO: [600, 'USD', 'ETF', 'Vanguard S&P 500 ETF'], 'BRK-B': [590, 'USD', 'EQUITY', 'Berkshire'], 'APC.F': [250, 'EUR', 'EQUITY', 'Apple Frankfurt'], 'USDTRY=X': [50, 'TRY', 'CURRENCY', 'USDTRY'], 'EURTRY=X': [55, 'TRY', 'CURRENCY', 'EURTRY'], 'THYAO.IS': [300, 'TRY', 'EQUITY', 'THY'] };
globalThis.fetch = async (url) => {
  const u = new URL(url);
  if (u.pathname !== '/v7/finance/spark') throw new Error('ağ yok');
  return { ok: true, json: async () => ({ spark: { result: u.searchParams.get('symbols').split(',').filter((s) => Y[s]).map((s) => ({ symbol: s, response: [{ meta: { regularMarketPrice: Y[s][0], chartPreviousClose: Y[s][0], currency: Y[s][1], instrumentType: Y[s][2], longName: Y[s][3], regularMarketTime: Date.now() / 1000 } }] })) } }) };
};
https.get = () => { throw new Error('ağ yok'); };
const { db, cachePut, putSettings } = await import('../server/db.js');
putSettings({ dataSources: { truncgil: false } });
cachePut('isy:all', { stocks: { THYAO: { code: 'THYAO', name: 'Türk Hava Yolları', sector: 'Havayolu' } }, actions: [], at: Date.now() });
cachePut('tefas:list', [{ code: 'TTE', name: 'İş Portföy' }]);
const abd = await import('../server/abd.js'), market = await import('../server/market.js'), pf = await import('../server/portfolio.js');

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const err = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };

assert('sembol biçimi', ['BRK-B', 'BRK.B'].every((x) => abd.canonicalUS(x) === 'BRK-B.US') && ['BTC-USD', 'APC.F', 'THYAO', 'AAPL.US'].every((x) => abd.canonicalUS(x) === x));
// Resmî liste: nyse.com/trade/hours-calendars (30.12.2026'da okundu)
const OFF = { 2027: '01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24', 2028: '01-17 02-21 04-14 05-29 06-19 07-04 09-04 11-23 12-25', 2029: '01-01 01-15 02-19 03-30 05-28 06-19 07-04 09-03 11-22 12-25' };
assert('NYSE tatilleri 2027–2029 resmî listeyle aynı', Object.entries(OFF).every(([y, l]) => Object.keys(abd.usHolidays(+y)).sort().map((d) => d.slice(5)).join(' ') === l));
assert('erken kapanış', abd.usHalfDays(2027).join() === '2027-11-26' && abd.usHalfDays(2028).join() === '2028-07-03,2028-11-24' && abd.usHalfDays(2026).join() === '2026-11-27,2026-12-24');
const st = (x) => abd.usMarketStatus(new Date(x));
assert('kışın 17:30–00:00, yazın 16:30–23:00', st('2026-12-30T15:00:00Z').open && st('2026-12-30T15:00:00Z').from === '17:30' && st('2026-12-30T15:00:00Z').to === '00:00' && st('2026-07-08T14:00:00Z').from === '16:30' && st('2026-07-08T14:00:00Z').to === '23:00');
assert('açılıştan önce, erken kapanıştan sonra ve tatilde kapalı', !st('2026-12-30T14:29:00Z').open && !st('2026-12-24T18:01:00Z').open && st('2026-12-24T17:59:00Z').open && /Noel/.test(st('2026-12-25T16:00:00Z').label) && !st('2026-12-26T16:00:00Z').open);

const add = (t) => pf.addTransaction({ date: '2026-03-10', type: 'BUY', quantity: 1, price: 100, platform: 'X', ...t });
assert('AAPL ve VOO yanlış piyasaya kaydedilmez', /AAPL\.US yaz/.test(await err(() => add({ symbol: 'AAPL' }))) && /VOO\.US yaz/.test(await err(() => add({ symbol: 'VOO' }))));
assert('BIST hissesi, TEFAS fonu ve bilinmeyen kod etkilenmez', (await market.usSuggestion('THYAO')) === null && (await market.usSuggestion('TTE')) === null && (await market.usSuggestion('ZZZZ')) === null);
const b = await add({ symbol: 'BRK-B', fx_rate: 40, price: 500 });
assert('BRK-B dolar olarak kaydedilir', b.symbol === 'BRK-B.US' && b.currency === 'USD' && b.fx_rate === 40);
const eu = await add({ symbol: 'APC.F', fx_rate: 45 });
assert('başka ülke borsası kendi para birimiyle', eu.currency === 'EUR' && /para birimi belirlenemedi/.test(await err(() => add({ symbol: 'ABC.XX' }))));
assert('ETF türü tanınır', (await add({ symbol: 'VOO.US', fx_rate: 40, price: 500 })).asset_type === 'etf');

// 10 × 250 + 1,5 = 2.501,5 $ (kur 40); 4 × 300 − 1,5 satış (kur 45) → 1.198,5 − 1.000,6 = 197,9 $
await add({ symbol: 'AAPL.US', quantity: 10, price: 250, fee: 1.5, fx_rate: 40 });
await add({ symbol: 'AAPL.US', date: '2026-06-10', type: 'SELL', quantity: 4, price: 300, fee: 1.5, fx_rate: 45 });
await add({ symbol: 'AAPL.US', date: '2026-08-14', type: 'DIVIDEND', quantity: undefined, price: 1.5, tax: 0.3, fx_rate: 47 });
const s = await pf.summary(), usd = s.foreign.groups.find((g) => g.currency === 'USD'), a = usd.rows.find((x) => x.symbol === 'AAPL.US');
assert('dolar K/Z: 6 × 320 − 1.500,9 = 419,1; satıştan 197,9; net temettü 1,2', near(a.pnl, 419.1) && near(a.realized, 197.9) && near(a.dividends, 1.2));
// TL: 96.000 − 60.036 = 35.964 = fiyat 419,1 × 50 + kur 1.500,9 × 10
assert('TL K/Z = fiyat + kur etkisi', near(a.pnlTRY, 35964, 1e-4) && near(a.pnlPrice, 20955, 1e-4) && near(a.pnlFx, 15009, 1e-4));
assert('gruplar para birimine göre; toplam satırların toplamı', s.foreign.groups.map((g) => g.currency).sort().join() === 'EUR,USD' && near(usd.pnl, usd.rows.reduce((x, r) => x + r.pnl, 0)));
await add({ symbol: 'AAPL.US', date: '2026-09-10', type: 'SELL', quantity: 6, price: 300, fx_rate: 45 });
const g2 = (await pf.summary()).foreign.groups.find((g) => g.currency === 'USD');
assert('tümü satılınca kazanç toplamda kalır', !g2.rows.some((r) => r.symbol === 'AAPL.US') && near(g2.realized, 197.9 + 1800 - 1500.9));

// Eski sürümün TL kaydettiği satır
db.prepare("INSERT INTO transactions(date, symbol, asset_type, type, quantity, price, currency, fx_rate) VALUES('2026-03-10', 'BRK-A', 'stock', 'BUY', 1, 500, 'TRY', 1)").run();
Y['BRK-A'] = [700, 'USD', 'EQUITY', 'Berkshire A'];
await add({ symbol: 'THYAO', price: 250 }); // önbelleği tazeler
const s3 = await pf.summary();
assert('hatalı eski kayıt uyarılır, dolar tablosuna karışmaz', s3.audit.some((x) => x.code === 'currency_mismatch' && x.detail.startsWith('BRK-A ')) && !s3.foreign.groups.some((g) => g.rows.some((r) => r.symbol === 'BRK-A')));

// Hesap sürerken eklenen işlem: eski özet önbelleğe yazılmamalı
const real = globalThis.fetch; let gate; const wait = new Promise((r) => { gate = r; });
Y['MSFT'] = [400, 'USD', 'EQUITY', 'Microsoft'];
await add({ symbol: 'THYAO', price: 250, platform: 'Y' });
await add({ symbol: 'MSFT.US', price: 300, fx_rate: 40, asset_type: 'stock' });
globalThis.fetch = async (u) => { await wait; return real(u); };
Y['NVDA'] = [200, 'USD', 'EQUITY', 'Nvidia'];
db.prepare("INSERT INTO transactions(date, symbol, asset_type, type, quantity, price, currency, fx_rate) VALUES('2026-03-10', 'NVDA.US', 'stock', 'BUY', 1, 100, 'USD', 40)").run();
const old = pf.summary(); // NVDA fiyatını bekler
pf.setManualPrice('THYAO', 1); db.prepare("DELETE FROM transactions WHERE symbol = 'MSFT.US'").run(); pf.setManualPrice('THYAO', null);
gate(); await old;
assert('hesap sürerken değişen kayıt eski özetle örtülmez', !(await pf.summary()).holdings.some((h) => h.symbol === 'MSFT.US'));

console.log(`\n${pass} geçti, ${fail} başarısız`);
process.exit(fail ? 1 : 0);
