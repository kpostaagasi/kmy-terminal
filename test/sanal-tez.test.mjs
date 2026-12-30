// Sanal portföy (sanal.js, sanal-db.js) ve Tez Kartı (tez.js). Geçici veritabanı; ağ kapalı.
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

process.env.BORSA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-sanal-'));
globalThis.fetch = async () => { throw new Error('ağ yok'); };
https.get = () => { throw new Error('ağ yok'); }; // gram altın ve döviz fetch yerine https.get ile gelir
const { replay, valuePaper, roundQty } = await import('../server/sanal.js');
const { db, cachePut, backupTables, restoreBackup } = await import('../server/db.js');
for (const m of ['scheduler', 'signal-watch', 'denetim', 'backtest-run', 'dengeleme-kaynak']) await import(`../server/${m}.js`);
const paper = await import('../server/sanal-db.js');
const tez = await import('../server/tez.js');

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 1e-6) => a != null && Math.abs(a - b) <= t;
const err = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
const T = (date, side, qty, price, fee = 0, symbol = 'X', fx = 1) => ({ date, side, qty, price, fee, symbol, fx });

assert('adet: hisse aşağı yuvarlanır, altın kesirli', roundQty(10.99, true) === 10 && roundQty(0.12345678, false) === 0.123456);
// 10.000 nakit; 100 × 50 + 10 komisyon → 4.990; 40 × 60 − 5 satış → 7.385; maliyetin %40'ı 2.004 → gerçekleşen 391
const r = replay(10000, [T('2026-01-05', 'BUY', 100, 50, 10), T('2026-02-05', 'SELL', 40, 60, 5)]);
assert('nakit 7.385, gerçekleşen 391, kalan maliyet 3.006', near(r.cash, 7385) && near(r.realized, 391) && near(r.positions[0].cost, 3006) && r.fees === 15);
const v = valuePaper(10000, r, { X: { price: 70, fx: 1 } });
assert('değer 60 × 70 + 7.385 = 11.585; kâr %15,85', near(v.total, 11585) && near(v.pnlPct, 15.85));
assert('fiyatsız varlık maliyetiyle, işaretli', valuePaper(10000, r, {}).positions[0].priced === false && near(valuePaper(10000, r, {}).total, 7385 + 3006));
// 2'ye bölünme: 100 → 200 pay; bugünkü pay başına 1 TL temettü bölünmeden ÖNCE → o gün pay başına 2 TL: 100 × 2 × 0,85 = 170
const s = replay(10000, [T('2026-01-05', 'BUY', 100, 50)], { X: { splits: [{ date: '2026-03-01', ratio: 2 }], dividends: [{ date: '2026-02-01', amount: 1 }, { date: '2026-04-01', amount: 1 }] } });
assert('bölünme ve net temettü (170 + 170)', s.positions[0].qty === 200 && near(s.positions[0].cost, 5000) && near(s.dividends, 340));
assert('hak kullanım gününde alan temettü almaz', replay(10000, [T('2026-02-01', 'BUY', 10, 50)], { X: { dividends: [{ date: '2026-02-01', amount: 1 }] } }).dividends === 0);
assert('tümü satılınca pozisyon kalmaz', replay(1000, [T('2026-01-01', 'BUY', 3, 10, 0, 'USD1', 40), T('2026-01-02', 'SELL', 3, 11, 0, 'USD1', 40)]).positions.length === 0 && near(replay(1200, [T('2026-01-01', 'BUY', 3, 10, 0, 'A', 40), T('2026-01-02', 'SELL', 3, 11, 0, 'A', 40)]).realized, 120));

// ── Veri katmanı ──
assert('başlamadan boş; işlem yapılamaz', (await paper.overview()).account === null && /başlat/.test(await err(() => paper.trade({ symbol: 'GRAM', side: 'BUY', qty: 1 }))));
const o = await paper.start({ cash: 50000, commission: 0.2 });
assert('başlangıç', o.total === 50000 && o.pnl === 0 && /zaten/.test(await err(() => paper.start({ cash: 1000 }))));
assert('fiyat yoksa işlem uydurulmaz', /Fiyat alınamadı/.test(await err(() => paper.trade({ symbol: 'GRAM', side: 'BUY', qty: 1 }))) && /alınıp satılamaz/.test(await err(() => paper.trade({ symbol: 'XU100', side: 'BUY', qty: 1 }))));
db.prepare("INSERT INTO paper_trades(date, symbol, side, qty, price) VALUES('2026-12-01', 'GRAM', 'BUY', 2, 5000)").run();
assert('gerçek portföyden ayrı', (await paper.overview()).cash === 40000 && db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n === 0);

// ── Tez Kartı ──
const V = tez.validateThesis;
assert('fikir ve değişme koşulu zorunlu', (await err(() => V({ breaks: 'x' }))) && (await err(() => V({ idea: 'x' }))) && (await err(() => V({ idea: 'x', breaks: 'y', break_price: -1 }))) && V({ idea: ' x ', breaks: 'y' }).idea === 'x');
const x = { status: 'open', break_price: 100, review_date: '2026-12-29' };
assert('uyarılar: seviye ve tarih', tez.flags(x, 99, '2026-12-29').join() === 'seviye,tarih' && tez.flags(x, 101, '2026-12-28').length === 0 && tez.flags({ ...x, status: 'closed' }, 1, '2027-01-01').length === 0 && tez.flags(x, null, '2026-01-01').length === 0);
db.prepare("INSERT INTO theses(symbol, created, entry_price, idea, breaks) VALUES('THYAO', '2026-12-01', 300, 'fikir', 'koşul')").run();
const id = db.prepare('SELECT id FROM theses').get().id, alerts = () => db.prepare('SELECT * FROM alerts').all();
await tez.save({ idea: 'fikir 2', breaks: 'koşul', break_price: 250 }, id);
assert('seviye alarm kurar', alerts().length === 1 && alerts()[0].op === 'below' && alerts()[0].value === 250);
const aid = alerts()[0].id; await tez.save({ idea: 'fikir 3', breaks: 'koşul', break_price: 250 }, id);
assert('metin düzenlenince alarm yeniden kurulmaz', alerts()[0].id === aid);
assert('sonuç seçilmeden kapanmaz', /Sonucu seç/.test(await err(() => tez.close(id, {}))));
const c = await tez.close(id, { result: 'kismen', lesson: 'ders' });
assert('kapanınca alarm kalkar, özet güncellenir', alerts().length === 0 && c.stats.kismen === 1 && c.items[0].lesson === 'ders' && /değiştirilemez/.test(await err(() => tez.save({ idea: 'a', breaks: 'b' }, id))));

// ── Tez Kartı ↔ KAP ──
const N = (nid, signal, stocks, date) => ({ id: nid, signal, stocks, date: `${date}T09:00`, subject: 'Yeni İş İlişkisi', summary: `haber ${nid}` });
const K = [N(10, 'TEZ', ['THYAO'], '2026-12-01'), N(11, 'TEZ', ['THYAO'], '2026-12-02'), N(12, 'YAPISAL', ['THYAO'], '2026-12-03'), N(13, 'TEZ', ['ASELS'], '2026-12-03'), N(14, 'TEZ', ['ASELS', 'THYAO'], '2026-12-04')];
const ids = (r) => r.map((i) => i.id).join();
const base = { status: 'open', symbol: 'THYAO', created: '2026-12-01', kap_seen: null };
assert('yalnız kartın hissesi ve TEZ sınıfı; yazıldığı gün sayılmaz', ids(tez.kapNews(base, K)) === '14,11');
assert('görülenler düşer; kapalı kart uyarmaz', ids(tez.kapNews({ ...base, kap_seen: 11 }, K)) === '14' && tez.kapNews({ ...base, status: 'closed' }, K).length === 0);
const add = (sym) => Number(db.prepare("INSERT INTO theses(symbol, created, entry_price, idea, breaks) VALUES(?, '2026-12-01', 300, 'fikir', 'koşul')").run(sym).lastInsertRowid);
const k1 = add('THYAO'), k2 = add('GRAM');
const h1 = await tez.checkKap(K);
assert('bildirim: tek hisse, 2 haber, en yenisi başta', h1.ok && h1.hits.length === 1 && h1.hits[0].count === 2 && h1.hits[0].latest.id === 14);
assert('aynı haber ikinci kez bildirilmez, yeni haber bildirilir', (await tez.checkKap(K)).hits.length === 0 && (await tez.checkKap([...K, N(15, 'TEZ', ['THYAO'], '2026-12-05')])).hits[0].count === 1);
const off = await tez.checkKap(null);
assert('KAP’a ulaşılamazsa kontrol edildi sayılmaz, kartta belirtilir', !off.ok && off.hits.length === 0 && (await tez.list()).items.find((i) => i.id === k1).kapError === true);
const span = Math.min(365, Math.ceil((Date.now() - Date.parse('2026-12-01')) / 86400_000) + 1);
cachePut(`kapc:THYAO:${span}`, K);
const card1 = async () => (await tez.list()).items.find((i) => i.id === k1);
assert('kartta haberler görünür', ids((await card1()).news) === '14,11' && (await card1()).kapError === false);
await tez.markSeen(k1, 11);
assert('“Gördüm” yalnız gösterilene kadar kapatır', ids((await card1()).news) === '14' && /Geçersiz/.test(await err(() => tez.markSeen(k1, 'x'))));
await tez.remove(k1); await tez.remove(k2);

// ── Tez Kartı ↔ fon bildirimleri (gerçek KAP konu ve özetleri, 2026) ──
const { fundMatters } = await import('../server/kap.js');
const F = (subject, summary = null) => fundMatters({ subject, summary });
assert('fon: önemli bildirimler', F('Genel Açıklama', 'Karşılaştırma Ölçütü ve Yatırım Stratejisi Değişikliği Duyurusu') && F('İzahname (Değişiklik) ', 'TCD Fon Yönetim Ücreti Değişikliği') && F('Genel Açıklama', 'TASARRUF SAHİPLERİNE DUYURU') && F('Genel Açıklama', 'İÇTÜZÜK DEĞİŞİKLİĞİ DUYURU METNİ'));
assert('fon: rutin bildirimler uyarmaz', ![['Portföy Dağılım Raporu'], ['Fon Gider Bilgileri'], ['Finansal Rapor'], ['İzahname'], ['Yatırımcı Bilgi Formu'], ['Pay Alım Satım Bildirimi', 'Pay alım satım bildirimi'], ['İzahname (Değişiklik) ', 'Alım satıma aracılık eden kuruluşlar ve alım satım yerlerinde değişiklik yapılması'], ['Genel Açıklama', '2025 YILI BAĞIMSIZ DENETİMİ SORUMLULUK BEYANI']].some((x) => F(...x)));
const k3 = add('TTE'), k4 = add('THYAO'), fi = (nid, subject, date) => ({ id: nid, signal: 'DIGER', fund: 'TTE', stocks: ['TTE'], date: `${date}T09:00`, subject, summary: null });
cachePut(`kapf:TTE:${span <= 90 ? 90 : 365}`, [fi(22, 'Portföy Dağılım Raporu', '2026-12-05'), fi(21, 'İzahname (Değişiklik)', '2026-12-04')]);
const hf = await tez.checkKap(null, true);
assert('fon kartı kendi bildirimlerinden, bir kez uyarır', hf.ok && hf.hits.length === 1 && hf.hits[0].symbol === 'TTE' && ids([hf.hits[0].latest]) === '21' && (await tez.checkKap(null, true)).hits.length === 0);
assert('hisse turu fon kartına bakmaz', (await tez.checkKap(K, false)).hits.map((h) => h.symbol).join() === 'THYAO');
assert('fon kartında haber görünür', ids((await tez.list()).items.find((i) => i.id === k3).news) === '21');
await tez.remove(k3); await tez.remove(k4);

// ── Tez Kartı ↔ altın ──
const { goldMoves, macroNews, isGold } = await import('../server/tez-altin.js');
const bar = (day, c) => ({ t: Date.parse(`${day}T05:00:00Z`), c });
const seri = [['2026-11-25', 90], ['2026-12-01', 100], ['2026-12-02', 104], ['2026-12-03', 105], ['2026-12-04', 106], ['2026-12-07', 108], ['2026-12-14', 102.5], ['2026-12-15', 90]].map((x) => bar(...x));
const mv = goldMoves(seri, '2026-12-01', '2026-12-15');
// 105/100 = +%5 (tam sınır dahil); sonra 3 Aralık'tan ölçülür: 108/105 = +%2,9; 14 Aralık'ta 7 gün önceki 108'e göre −%5,1
assert('altın: haftalık %5, aynı hareket bir kez, karttan öncesi sayılmaz', mv.map((x) => `${x.date}:${x.pct}`).join() === '2026-12-03:5,2026-12-14:-5.1', JSON.stringify(mv));
assert('altın: bitmemiş gün sayılmaz; kimlik gün sonudur', goldMoves(seri, '2026-12-01', '2026-12-03').length === 0 && mv[0].id === Date.parse('2026-12-04T00:00:00+03:00') / 1000);
const ev = (o) => ({ id: 'us_cpi', period: '2026-12', at: Date.parse('2027-01-13T13:30:00Z'), actual: 3.6, expected: { value: 3.4 }, surprise: 0.2, ...o });
assert('altın: yalnız Fed ve ABD enflasyonu, en az 0,1 puan sapma', macroNews([ev(), ev({ id: 'us_rate' }), ev({ surprise: 0.04 }), ev({ id: 'us_nfp', surprise: 50 }), ev({ actual: null, surprise: null })]).length === 2);
assert('altın sembolleri', isGold('GRAM') && isGold('CEYREK') && isGold('ONS') && !isGold('GUMUS') && !isGold('THYAO') && !isGold('TTE'));
const ago = (n) => new Date(Date.now() - n * 86400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
cachePut('hist:GRAM:1y:1d', [bar(ago(12), 100), bar(ago(8), 101), bar(ago(5), 107)]);
cachePut('tez:altin-makro', { a: { id: Date.parse(`${ago(3)}T13:30:00Z`) / 1000, date: ago(3), kind: 'macro', indicator: 'us_cpi', actual: 3.6, expected: 3.4, surprise: 0.2 }, eski: { id: 1, date: ago(40), kind: 'macro', indicator: 'us_cpi', actual: 3, expected: 2, surprise: 1 } });
const k5 = add('GRAM'), gold = async () => (await tez.list()).items.find((i) => i.id === k5);
db.prepare('UPDATE theses SET created = ? WHERE id = ?').run(ago(12), k5);
const g1 = await tez.checkGold(), g2 = await tez.checkGold(), gc = await gold();
assert('altın kartı: fiyat ve makro, en yenisi başta, bir kez bildirilir', g1.hits.length === 1 && g1.hits[0].count === 2 && g1.hits[0].latest.kind === 'macro' && g2.hits.length === 0 && gc.gold && gc.news.map((x) => x.kind).join() === 'macro,price' && gc.news[1].pct === 7);
await tez.markSeen(k5, gc.news[0].id);
assert('altın kartı: “Gördüm” kapatır', (await gold()).news.length === 0);
await tez.remove(k5);

// ── Otopsi ──
const { autopsy } = await import('../server/tez-otopsi.js');
const C = (result, changePct, cause = null, o = {}) => ({ result, changePct, cause, bench_pct: null, days: 10, kind: 'bist', ...o });
const A = autopsy([C('dogru', 20, null, { bench_pct: 5, days: 30 }), C('dogru', -3, null, { days: 50 }), C('yanlis', 8, 'bilgi', { bench_pct: 12 }), C('yanlis', -10, 'bilgi'), C('kismen', 0, 'zaman', { kind: 'fon' }), C('kismen', 1)]);
assert('otopsi: şans payı, neden sırası, süre, endeks', A.luck.wrongUp === 1 && A.luck.rightDown === 1 && A.causes.map((x) => `${x.cause}${x.n}`).join() === 'bilgi2,zaman1' && A.top === 'bilgi' && A.noCause === 1 && A.days.dogru === 40 && A.bench.n === 2 && A.bench.beat === 1 && A.kinds[0].n === 5);
assert('otopsi: az örnekte sonuç yok, eşitlikte "en sık" denmez', !autopsy([C('yanlis', 1, 'bilgi')]).enough && autopsy([C('yanlis', 1, 'bilgi'), C('yanlis', 1, 'zaman'), C('dogru', 1)]).top === null && A.few);
const k6 = add('THYAO'); db.prepare("UPDATE theses SET entry_price = 300, break_price = 200 WHERE id = ?").run(k6);
cachePut('divs:THYAO:5y', { dividends: [], splits: [{ date: '2026-11-30', ratio: 5 }, { date: '2026-12-10', ratio: 2 }] });
const sp = async () => { await tez.list(); return db.prepare('SELECT * FROM theses WHERE id = ?').get(k6); };
await Promise.all([sp(), sp()]); const s1 = await sp();
assert('bölünme bir kez uygulanır: fiyat, seviye ve alarm', s1.entry_price === 150 && s1.break_price === 100 && s1.split_at === '2026-12-10' && alerts().length === 1 && alerts()[0].value === 100, JSON.stringify(s1));
assert('neden geçerli olmalı; açık kartın otopsisi olmaz', /Geçersiz neden/.test(await err(() => tez.close(k6, { result: 'yanlis', cause: 'x' }))) && /Önce tezi/.test(await err(() => tez.review(k6, { result: 'yanlis' }))));
await tez.close(k6, { result: 'yanlis', cause: 'uyari', lesson: 'ders' });
const r1 = (await tez.review(k6, { result: 'dogru', cause: 'uyari' })).items.find((i) => i.id === k6);
assert('otopsi düzeltilir; doğru çıkan tezde neden tutulmaz', r1.result === 'dogru' && r1.cause === null && r1.lesson === null && r1.entry_price === 150);
await tez.remove(k6);

// ── Yedek ──
const dump = Object.fromEntries(backupTables().map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
const { paper_account: _a, paper_trades: _t, theses: _h, ...old } = dump;
restoreBackup(old);
assert('eski yedek yeni kayıtları silmez', (await paper.overview()).cash === 40000 && (await tez.list()).items.length === 1);
paper.reset(); await tez.remove(id); restoreBackup(dump);
assert('yedekten geri gelir', (await paper.overview()).cash === 40000 && (await tez.list()).items[0].result === 'kismen');

console.log(`\n${pass} geçti, ${fail} başarısız`);
process.exit(fail ? 1 : 0);
