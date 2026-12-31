// Stres testi: "dolar, BIST ya da faiz şu kadar değişirse portföy ne olur?" Senaryodur, tahmin değildir.
// Saf mantık: ağ ve veritabanı yok; portföy ve beta verisini portfolio.js hazırlar.
//
// Etki kuralları (varlık türüne göre):
//   fx      döviz cinsi varlık, altın/gümüş, kripto, yabancı ya da döviz fonu → kur değişimi kadar
//   equity  TL cinsi BIST hissesi ve hisse fonu → beta × BIST değişimi (kurun şirkete etkisi hesaba katılmaz)
//   bond    TL borçlanma araçları fonu → −vade × faiz değişimi (vade varsayımdır)
//   money   para piyasası fonu, cash TL nakit → değişmez
//   unknown türü ya da betası belirlenemeyen → hesaplanmaz, ayrıca listelenir

export const PRESETS = [
  { id: 'usd', usd: 20, bist: 0, rate: 0 },
  { id: 'bist', usd: 0, bist: -30, rate: 0 },
  { id: 'rate', usd: 0, bist: 0, rate: 5 },
];
export const LIMITS = { usd: [-90, 500], bist: [-90, 300], rate: [-50, 100] };

// Ortalama vade varsayımı (yıl); arayüzde yazılır
const DURATION = [[/KISA VADELİ/, 0.2], [/ORTA VADELİ/, 1], [/UZUN VADELİ/, 3]];
const DEFAULT_DURATION = 1.5;
const fold = (s) => String(s || '').toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ');

/** Fon unvanından etki türü. Karışık içerikli fonda (değişken, karma, serbest, sepet) tahmin yapılmaz. */
export function fundKind(title) {
  const s = fold(title);
  if (/HİSSE SENEDİ YOĞUN/.test(s)) return { kind: 'equity' };
  const mixed = /DEĞİŞKEN|KARMA|SERBEST|SEPETİ|ÇOKLU VARLIK|DENGELİ|TEMKİNLİ|ATAK|DİNAMİK|AGRESİF|MUHAFAZAKAR|YAŞAM DÖNGÜSÜ/.test(s);
  if (/\(DÖVİZ|DÖVİZ CİNSİNDEN|EUROBOND|DIŞ BORÇLANMA/.test(s)) return { kind: 'fx' };
  if (mixed) return { kind: 'unknown' };
  if (/YABANCI|ALTIN|GÜMÜŞ|KIYMETLİ MADEN/.test(s)) return { kind: 'fx' };
  if (/PARA PİYASASI/.test(s)) return { kind: 'money' };
  if (/BORÇLANMA ARA|TAHVİL|BONO|KİRA SERTİFİKA/.test(s)) return { kind: 'bond', duration: DURATION.find(([re]) => re.test(s))?.[1] ?? DEFAULT_DURATION };
  if (/HİSSE SENEDİ/.test(s)) return { kind: 'equity' };
  return { kind: 'unknown' };
}

/** @param {{asset_type:string, currency:string, name:string, isBist:boolean}} h */
export function assetKind(h) {
  if (h.currency && h.currency !== 'TRY') return { kind: 'fx' };
  if (['gold', 'commodity', 'crypto', 'fx'].includes(h.asset_type)) return { kind: 'fx' };
  if (h.asset_type === 'fund' || h.asset_type === 'etf') return fundKind(h.name);
  if (h.asset_type === 'stock' && h.isBist) return { kind: 'equity' };
  return { kind: 'unknown' };
}

/** Haftalık seviyelerden beta (en az 26 ortak hafta), yoksa null. */
export function weeklyBeta(levels, bench, minWeeks = 26) {
  const pairs = [];
  for (let i = 1; i < levels.length; i++) if (levels[i] != null && levels[i - 1] != null && bench[i] != null && bench[i - 1] != null) pairs.push([levels[i] / levels[i - 1] - 1, bench[i] / bench[i - 1] - 1]);
  if (pairs.length < minWeeks) return null;
  const mean = (k) => pairs.reduce((a, p) => a + p[k], 0) / pairs.length, ma = mean(0), mb = mean(1);
  const varB = pairs.reduce((a, p) => a + (p[1] - mb) ** 2, 0);
  return varB > 1e-12 ? pairs.reduce((a, p) => a + (p[0] - ma) * (p[1] - mb), 0) / varB : null;
}

export function parseShock(x) {
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = x[k] == null || x[k] === '' ? 0 : Number(x[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) throw new Error('Senaryo değeri geçersiz');
    out[k] = v;
  }
  return out;
}

/**
 * @param {Array<{key, label, value:number, kind, beta?:number|null, duration?:number}>} assets TL değerler
 * @param {{usd:number, bist:number, rate:number}} shock usd ve bist %, rate puan
 */
export function applyShock(assets, shock) {
  const usd = shock.usd / 100, bist = shock.bist / 100, rate = shock.rate / 100;
  const rows = [], missing = [];
  let before = 0, change = 0;
  for (const a of assets) {
    before += a.value;
    if (a.kind === 'unknown' || (a.kind === 'equity' && a.beta == null && bist)) { missing.push({ key: a.key, label: a.label, value: a.value }); continue; }
    let f = 0;
    if (a.kind === 'fx') f = usd;
    else if (a.kind === 'equity') f = bist ? a.beta * bist : 0;
    else if (a.kind === 'bond') f = -a.duration * rate;
    f = Math.max(f, -1); // değer sıfırın altına inmez
    // Etkisi olabilir ama hesaplanmıyor: "%0" gibi gösterilmemeli
    const unmodeled = f === 0 && ((!!rate && (a.kind === 'equity' || a.kind === 'fx')) || (!!usd && a.kind === 'equity'));
    change += a.value * f;
    rows.push({ key: a.key, label: a.label, kind: a.kind, beta: a.beta ?? null, duration: a.duration ?? null, value: a.value, unmodeled, changePct: unmodeled ? null : f * 100, change: unmodeled ? null : a.value * f });
  }
  rows.sort((x, y) => Math.abs(y.change ?? 0) - Math.abs(x.change ?? 0) || y.value - x.value);
  return {
    shock, nothing: change === 0 && rows.some((r) => r.unmodeled), before, after: before + change, change, changePct: before ? (change / before) * 100 : null, rows, missing,
    // Bu senaryoda bilerek hesaba katılmayan etkiler (arayüzde yazılır)
    ignored: { equityUsd: !!usd && rows.some((r) => r.kind === 'equity'), equityRate: !!rate && rows.some((r) => r.kind === 'equity' || r.kind === 'fx') },
    assumedDuration: !!rate && rows.some((r) => r.kind === 'bond'),
  };
}
