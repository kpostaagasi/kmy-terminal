// Vergi kural motoru (server/tax/*): kural dosyası, sınıflandırma, FIFO lotları, stopaj tahmini.
// Çevrimdışı, saf. Oranlar: GİB Geçici 67. Madde Vergi Rehberi (Şubat 2026) §3, §4, §12.2, §20, §22.1.
import { loadRules, validateRules, findRule, isStale } from '../server/tax/rules.js';
import { classify } from '../server/tax/classify.js';
import { buildLots, lotKey } from '../server/tax/fifo.js';
import { estimateSale } from '../server/tax/estimate.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 0.01) => a != null && Math.abs(a - b) <= t;
const R = loadRules();
const TODAY = new Date('2026-12-28T12:00:00Z');
const lot = (qty, unitCost, acquired, dateSource) => ({ qty, unitCost, acquired, dateSource });
const est = (o) => estimateSale({ today: TODAY, ...o }, R);

// ── Kural dosyası ──────────────────────────────────────────────────────────
const errs = validateRules(R);
assert('kural dosyası geçerli (kaynak, durum, çakışma yok)', errs.length === 0, errs.join('; '));
assert('her kuralda kaynak ve durum var', R.rules.every((r) => r.ref && ['verified', 'unverified'].includes(r.status)));
assert('çakışan tarih aralığı yakalanır', validateRules({ version: 'x', source: { url: 'u' }, rules: [
  { id: 'a', class: 'other_fund', acquiredFrom: '2025-01-01', rate: 0.1, ref: 'r', status: 'verified' },
  { id: 'b', class: 'other_fund', acquiredFrom: '2025-06-01', rate: 0.2, ref: 'r', status: 'verified' },
] }).length > 0);
assert('kaynaksız kural reddedilir', validateRules({ version: 'x', source: { url: 'u' }, rules: [{ id: 'a', class: 'bist_share', rate: 0, status: 'verified' }] }).length > 0);
assert('reviewBy geçince kurallar eski sayılır', isStale(R, new Date('2027-06-01')) && !isStale(R, new Date('2027-01-01')));
assert('sınır günleri: 8.7.2025 → %15, 9.7.2025 → %17,5',
  findRule(R, { taxClass: 'other_fund', acquired: '2025-07-08', holdDays: 10 }).rate === 0.15
  && findRule(R, { taxClass: 'other_fund', acquired: '2025-07-09', holdDays: 10 }).rate === 0.175);

// ── Tahmin: oranlar (kazanç 1.000 TL) ─────────────────────────────────────
const k1000 = (taxClass, acquired, subtype) => est({ lots: [lot(100, 10, acquired)], qty: 100, price: 20, taxClass, subtype }).tax;
assert('BIST payı: stopaj 0', est({ lots: [lot(100, 50, '2026-01-10')], qty: 100, price: 80, taxClass: 'bist_share' }).tax === 0);
assert('MKYO: 10.000 → 12.000 kazanç 2.000 × %10 = 200', near(est({ lots: [lot(100, 100, '2026-01-10')], qty: 100, price: 120, taxClass: 'mkyo_share' }).tax, 200));
assert('diğer fon, alış 1.8.2025: %17,5 → 175', near(k1000('other_fund', '2025-08-01'), 175));
assert('diğer fon, alış 1.3.2025: %15 → 150', near(k1000('other_fund', '2025-03-01'), 150));
assert('diğer fon, alış 1.12.2024: %10 → 100', near(k1000('other_fund', '2024-12-01'), 100));
assert('uygun fon, alış 1.6.2024: %7,5 → 75', near(k1000('other_fund', '2024-06-01', 'reduced'), 75));
assert('serbest fon, alış 1.6.2024: indirim yok %10 → 100', near(k1000('other_fund', '2024-06-01', 'excluded'), 100));
assert('uygun fon, alış 1.6.2023: %0', k1000('other_fund', '2023-06-01', 'reduced') === 0);
assert('hisse senedi yoğun fon: 0', k1000('equity_fund', '2025-08-01') === 0);
assert('GYF 2 yıldan uzun: 0; 2 yıldan kısa: diğer fon oranı', k1000('gyf_gsyf', '2024-01-15') === 0 && near(k1000('gyf_gsyf', '2025-08-01'), 175));
assert('%51 BIST fonu 1 yıldan uzun: 0; kısa: diğer fon oranı', k1000('fund_bist51', '2025-08-01') === 0 && near(k1000('fund_bist51', '2026-06-01'), 175));

// ── FIFO ───────────────────────────────────────────────────────────────────
const tx = [
  { date: '2026-01-05', type: 'BUY', symbol: 'ABC', platform: 'K1', quantity: 10, price: 100, fee: 0, other_fee: 0 },
  { date: '2026-03-05', type: 'BUY', symbol: 'ABC', platform: 'K1', quantity: 10, price: 120, fee: 0, other_fee: 0 },
];
const L = buildLots(tx).lots.get(lotKey('ABC', 'K1'));
const f1 = est({ lots: L, qty: 15, price: 150, taxClass: 'mkyo_share' });
assert('FIFO: 10×(150−100) + 5×(150−120) = 650 matrah', near(f1.matrah, 650));
assert('FIFO: ilk lot önce tüketilir', f1.perLot[0].acquired === '2026-01-05' && f1.perLot[0].qty === 10 && f1.perLot[1].qty === 5);
const L2 = buildLots([...tx, { date: '2026-04-01', type: 'SELL', symbol: 'ABC', platform: 'K1', quantity: 12, price: 130 }]).lots.get(lotKey('ABC', 'K1'));
assert('satış sonrası kalan: 8 adet, 120 TL maliyetli ikinci lot', L2.length === 1 && near(L2[0].qty, 8) && near(L2[0].unitCost, 120));
const fx = buildLots([
  { date: '2025-03-01', type: 'BUY', symbol: 'FON', platform: 'K1', quantity: 100, price: 10 },
  { date: '2025-08-01', type: 'BUY', symbol: 'FON', platform: 'K1', quantity: 100, price: 10 },
]).lots.get(lotKey('FON', 'K1'));
const f2 = est({ lots: fx, qty: 200, price: 15, taxClass: 'other_fund' });
assert('FIFO + farklı oran: 500×%15 + 500×%17,5 = 162,5', near(f2.tax, 162.5) && f2.ruleIds.length === 2);
const fees = buildLots([{ date: '2026-01-05', type: 'BUY', symbol: 'M', platform: 'K', quantity: 100, price: 100, fee: 20, other_fee: 1 }]).lots.get(lotKey('M', 'K'));
assert('alış komisyonu + BSMV maliyete eklenir', near(fees[0].unitCost, 100.21));
assert('satış masrafı matrahtan düşülür: 12000 − 10021 − 25 = 1954', near(est({ lots: fees, qty: 100, price: 120, sellCosts: 25, taxClass: 'mkyo_share' }).matrah, 1954));

// ── Zarar ve netleşme ──────────────────────────────────────────────────────
assert('zararda satış: stopaj 0, eksi değil', est({ lots: [lot(100, 20, '2025-08-01')], qty: 100, price: 15, taxClass: 'other_fund' }).tax === 0);
const mix = est({ lots: [lot(10, 100, '2025-08-01'), lot(10, 200, '2025-09-01')], qty: 20, price: 150, taxClass: 'other_fund' });
assert('kazanç + zarar lotları netleşir: +500 −500 = 0 → stopaj 0', mix.matrah === 0 && mix.tax === 0);

// ── Bölünme, transfer, bedelsiz ────────────────────────────────────────────
const sp = buildLots([
  { date: '2025-01-10', type: 'BUY', symbol: 'S', platform: 'K', quantity: 10, price: 100 },
  { date: '2025-06-01', type: 'SPLIT', symbol: 'S', quantity: 2 },
]).lots.get(lotKey('S', 'K'));
assert('bölünme: adet ×2, birim maliyet ÷2, alış tarihi korunur', near(sp[0].qty, 20) && near(sp[0].unitCost, 50) && sp[0].acquired === '2025-01-10');
const tr = buildLots([
  { date: '2025-01-10', type: 'BUY', symbol: 'T', platform: 'A', quantity: 10, price: 100 },
  { date: '2025-05-10', type: 'BUY', symbol: 'T', platform: 'B', quantity: 5, price: 140 },
  { date: '2025-06-01', type: 'TRANSFER', symbol: 'T', platform: 'A', to_platform: 'B', quantity: 10 },
]).lots;
const tb = tr.get(lotKey('T', 'B'));
assert('transfer: lot tarihi korunur, hedefte FIFO sırası tarihe göre', !tr.get(lotKey('T', 'A')) && tb[0].acquired === '2025-01-10' && tb[1].acquired === '2025-05-10');
assert('bedelsiz edinim maliyetsiz lot', buildLots([{ date: '2025-02-02', type: 'FREE', symbol: 'F', platform: 'K', quantity: 5 }]).lots.get(lotKey('F', 'K'))[0].unitCost === 0);
assert('eldekinden fazla satış uyarı üretir', buildLots([{ date: '2025-02-02', type: 'SELL', symbol: 'X', platform: 'K', quantity: 5, price: 1 }]).warnings.length === 1);

// ── Varsayılan tarih ve eksik veri ─────────────────────────────────────────
assert('varsayılan alış tarihi işaretlenir', est({ lots: [lot(10, 10, '2026-12-01', 'varsayılan')], qty: 10, price: 20, taxClass: 'other_fund' }).assumedDates === true);
assert('valör: lot alış tarihi hesaba geçiş günü', buildLots([{ date: '2025-07-07', settle_date: '2025-07-09', type: 'BUY', symbol: 'VF', platform: 'K', quantity: 10, price: 1 }]).lots.get(lotKey('VF', 'K'))[0].acquired === '2025-07-09');
assert('alış masraflarına vergi (BSMV) alanı da eklenir', near(buildLots([{ date: '2025-01-01', type: 'BUY', symbol: 'B', platform: 'K', quantity: 10, price: 10, fee: 1, tax: 0.5, other_fee: 0.5 }]).lots.get(lotKey('B', 'K'))[0].unitCost, 10.2));
assert('işlemde date_source korunur', buildLots([{ date: '2026-12-01', type: 'BUY', symbol: 'V', platform: 'K', quantity: 1, price: 1, date_source: 'varsayılan' }]).lots.get(lotKey('V', 'K'))[0].dateSource === 'varsayılan');
const miss = est({ lots: [lot(5, 10, '2025-08-01')], qty: 10, price: 20, taxClass: 'other_fund' });
assert('lotu olmayan adet: teyit edilmeli işareti', miss.missingQty === 5 && miss.unverified);
assert('sınıf bilinmiyor: tahmin yok (null)', est({ lots: [lot(1, 1, '2025-08-01')], qty: 1, price: 2, taxClass: 'unknown' }).tax === null);
assert('kapsam dışı: tahmin yok (null)', est({ lots: [lot(1, 1, '2025-08-01')], qty: 1, price: 2, taxClass: 'out_of_scope' }).tax === null);
assert('doğrulanmamış kural: teyit edilmeli', est({ lots: [lot(10, 10, '2019-05-01')], qty: 10, price: 20, taxClass: 'other_fund' }).unverified === true);

// ── Sınıflandırma (TEFAS verisi örnekleri, 20.12.2026 canlı) ──────────────
const c = (x) => classify(x, R);
assert('kullanıcı seçimi her şeyin önünde', c({ symbol: 'TTE', userClass: 'other_fund', fund: { title: 'X (HİSSE SENEDİ YOĞUN FON)' } }).taxClass === 'other_fund');
assert('TTE: unvanda "Hisse Senedi Yoğun Fon" → equity_fund', c({ symbol: 'TTE', fund: { title: 'İŞ PORTFÖY BIST TEKNOLOJİ AĞIRLIK SINIRLAMALI ENDEKSİ HİSSE SENEDİ (TL) FONU (HİSSE SENEDİ YOĞUN FON)', category: 'Hisse Senedi Fonu', type: 'F' } }).taxClass === 'equity_fund');
assert('AFA: yabancı hisse fonu, kategori "Hisse Senedi Fonu" olsa da yoğun değil → other_fund/excluded', (() => {
  const r = c({ symbol: 'AFA', fund: { title: 'AK PORTFÖY AMERİKA YABANCI HİSSE SENEDİ FONU', category: 'Hisse Senedi Fonu', type: 'F' } });
  return r.taxClass === 'other_fund' && r.subtype === 'excluded';
})());
assert('para piyasası fonu → other_fund/reduced', (() => { const r = c({ symbol: 'PK1', fund: { title: 'AHLATCI PORTFÖY PARA PİYASASI KATILIM (TL) FONU', category: 'Katılım Fonu', type: 'F' } }); return r.taxClass === 'other_fund' && r.subtype === 'reduced'; })());
assert('serbest fon → excluded', c({ symbol: 'BS1', fund: { title: 'AHLATCI PORTFÖY BİRİNCİ SERBEST (TL) FON', category: 'Serbest Fon', type: 'F' } }).subtype === 'excluded');
assert('döviz serbest fon → excluded', c({ symbol: 'CJF', fund: { title: 'AK PORTFÖY ADOC SERBEST (DÖVİZ) ÖZEL FON', category: 'Serbest Fon', type: 'F' } }).subtype === 'excluded');
assert('değişken ve karma → excluded', c({ symbol: 'HDD', fund: { title: 'AHLATCI PORTFÖY BİRİNCİ DEĞİŞKEN FON', category: 'Değişken Fon', type: 'F' } }).subtype === 'excluded'
  && c({ symbol: 'IJP', fund: { title: 'İŞ PORTFÖY BLOCKCHAİN TEKNOLOJİLERİ KARMA FON', category: 'Karma Fon', type: 'F' } }).subtype === 'excluded');
assert('emeklilik fonu (tip M) → kapsam dışı', c({ symbol: 'AE1', fund: { title: 'AGESA … PARA PİYASASI EMEKLİLİK YATIRIM FONU', category: 'Para Piyasası Fonu', type: 'M' } }).taxClass === 'out_of_scope');
assert('altın BYF (tip N) → other_fund + teyit edilmeli', (() => { const r = c({ symbol: 'LTK', fund: { title: 'AK PORTFÖY ALTIN KATILIM BORSA YATIRIM FONU', category: 'Altın Fonu', type: 'N' } }); return r.taxClass === 'other_fund' && r.unverified; })());
assert('BIST payı → bist_share', c({ symbol: 'THYAO', isBist: true, inUniverse: true, assetType: 'stock' }).taxClass === 'bist_share');
assert('MKYO sektörü → mkyo_share', c({ symbol: 'XYZ', isBist: true, inUniverse: true, assetType: 'stock', sector: 'Menkul Kıymet Yatırım Ortaklıkları' }).taxClass === 'mkyo_share');
assert('ABD hissesi → kapsam dışı', c({ symbol: 'AAPL.US', assetType: 'stock', currency: 'USD' }).taxClass === 'out_of_scope');
assert('altın/kripto → kapsam dışı', c({ symbol: 'GRAM', assetType: 'gold' }).taxClass === 'out_of_scope' && c({ symbol: 'BTC', assetType: 'crypto' }).taxClass === 'out_of_scope');
assert('bilgi yok → unknown (sessiz varsayım yok)', c({ symbol: 'QQQ', assetType: 'other' }).taxClass === 'unknown');

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
