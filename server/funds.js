// TEFAS yatırım ve emeklilik fonları: güncel birim fiyat, geçmiş fiyat serisi ve fon adı araması.
// Kaynak: TEFAS'ın kendi sitesinin kullandığı herkese açık JSON arayüzü (www.tefas.gov.tr/api/funds/*).
// Fon fiyatları günde bir kez (akşam) açıklanır; önbellek buna göre tutulur. İstekler sıraya alınır (TEFAS 429 döner).
import { cacheGet, cachePut } from './db.js';
import { trFold, trScore } from './fold.js';
import { breakdown, flow, groupTotals, periodReturns } from './fon-icerik.js';

const BASE = 'https://www.tefas.gov.tr/api/funds';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36';

// Aralık → TEFAS "periyod" kodu (API yalnız bu sabit dönemleri kabul eder; 60 = 5 yıl, en fazla)
const PERIYOD = { '1d': 13, '5d': 13, '1mo': 1, '3mo': 3, '6mo': 6, ytd: 0, '1y': 12, '2y': 36, '5y': 60, '10y': 60, max: 60 };

let chain = Promise.resolve();
let blockedUntil = 0;
/** TEFAS'a sıralı POST (aynı anda tek istek, aralarında kısa bekleme; 429'da ~45 sn geri çekil) */
function post(endpoint, body, raw = false) {
  const run = async () => {
    if (Date.now() < blockedUntil) throw new Error('TEFAS istek sınırı; biraz sonra yeniden denenecek');
    const res = await fetch(`${BASE}/${endpoint}`, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    });
    if (res.status === 429) { blockedUntil = Date.now() + 45_000; throw new Error('TEFAS istek sınırı'); }
    if (!res.ok) throw new Error(`TEFAS HTTP ${res.status}`);
    const d = await res.json();
    if (d.errorMessage) throw new Error(`TEFAS: ${d.errorMessage}`);
    await new Promise((r) => setTimeout(r, 250));
    return raw ? d : d.resultList || [];
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

/** Fon kodu mu? TEFAS kodları 3 karakterdir. Evrendeki BIST payı isFund içinde elenir. */
export const isFundCode = (s) => /^[A-Z0-9]{3}$/.test(String(s || '')) && /[A-Z]/.test(String(s));

// Tüm fonların kodu ve adı (günlük önbellek) — arama ve ad çözümü için
let listMem = null;
export async function fundList() {
  if (listMem && Date.now() - listMem.at < 12 * 3600_000) return listMem.items;
  let items = cacheGet('tefas:list', 24 * 3600_000);
  if (!items) {
    items = (await post('fonUnvanAra', { aranan: '', dil: 'TR' })).map((x) => ({ code: x.fonKodu, name: String(x.fonUnvan || '').trim() }));
    if (items.length) cachePut('tefas:list', items);
  }
  listMem = { at: Date.now(), items };
  return items;
}

export async function fundName(code) {
  const hit = (await fundList().catch(() => [])).find((x) => x.code === code);
  return hit?.name || null;
}

/**
 * Vergi sınıflandırması için TEFAS fon bilgisi: unvan, kategori (fonKategori) ve tip (F yatırım fonu,
 * N borsa yatırım fonu, M emeklilik fonu). Yalnızca portföydeki fonlar için çağrılır; günde bir kez
 * önbelleğe alınır, istekler mevcut sıralı kuyruktan geçer. Ulaşılamazsa null döner (tahmin yapılmaz).
 * @returns {Promise<{title:string|null, category:string|null, type:string|null}|null>}
 */
export async function fundTaxInfo(code) {
  const key = `tefas:taxinfo:${code}`;
  const hit = cacheGet(key, 24 * 3600_000);
  if (hit) return hit;
  try {
    const [info] = await post('fonBilgiGetir', { fonKodu: code, dil: 'TR' });
    if (!info) return null;
    // fonTipiGetir yanıtı resultList değil, üst düzeyde `fonTipi` alanı döndürür
    const tip = await post('fonTipiGetir', { fonKodu: code }, true).catch(() => null);
    const out = {
      title: String(info.fonUnvan || '').trim() || null,
      category: info.fonKategori || null,
      type: tip?.fonTipi || null,
    };
    cachePut(key, out);
    return out;
  } catch {
    return null;
  }
}

/**
 * TEFAS fon profili: alım ve satım valörü (iş günü), işlem saatleri ve TEFAS durumu. Günlük önbellek.
 * TEFAS alan adları fon açısındandır: fonGeriAlisValor = yatırımcının ALIMI (pay hesaba geçiş),
 * fonSatisValor = yatırımcının SATIŞI (para hesaba geçiş). Ulaşılamazsa null.
 * @returns {Promise<{buyValor:number|null, sellValor:number|null, start:string|null, end:string|null, status:string|null}|null>}
 */
export async function fundProfile(code) {
  const key = `tefas:profile:${code}`;
  const hit = cacheGet(key, 24 * 3600_000);
  if (hit) return hit;
  try {
    const d = await post('fonProfilBilgiGetir', { fonKodu: code, dil: 'TR' }, true);
    const r = (Array.isArray(d?.resultList) ? d.resultList[0] : d) || null;
    if (!r || (r.fonGeriAlisValor == null && r.fonSatisValor == null)) return null;
    const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const out = { buyValor: n(r.fonGeriAlisValor), sellValor: n(r.fonSatisValor), start: r.basIsSaat || null, end: r.sonIsSaat || null, status: r.tefasDurum || null };
    cachePut(key, out);
    return out;
  } catch {
    return null;
  }
}

/** Fonun KAP sayfası (TEFAS'ın verdiği bağlantı). */
export async function fundKapLink(code) {
  const key = `tefas:kaplink:${code}`, hit = cacheGet(key, 90 * 24 * 3600_000);
  if (hit) return hit;
  const url = (await post('fonProfilBilgiGetir', { fonKodu: code, dil: 'TR' }))[0]?.kapLink;
  if (!/^https:\/\/www\.kap\.org\.tr\/tr\/fon-bilgileri\//.test(url || '')) return null;
  cachePut(key, url);
  return url;
}

/** Yıllık yönetim ücretleri (tüm fonlar tek yanıtta gelir; haftada bir). Uygulanan oran boş ya da 0 ise içtüzükteki yazılır. */
async function fundFees(kind) {
  const key = `tefas:fees:${kind}`, hit = cacheGet(key, 7 * 24 * 3600_000);
  if (hit) return hit;
  const n = (v) => { const x = Number(String(v ?? '').replace(',', '.')); return x > 0 ? x : null; };
  const out = {};
  for (const r of await post('fonYonetimBazliBilgiGetir', { fonTipi: kind, dil: 'TR' })) {
    const applied = n(r.uygulananYu1Y), rules = n(r.fonIcTuzukYu1G);
    out[r.fonKodu] = { fee: applied ?? rules, feeFrom: applied ? 'uygulanan' : rules ? 'ictuzuk' : null };
  }
  if (Object.keys(out).length) cachePut(key, out);
  return out;
}

/**
 * Fon röntgeni: içerik (varlık dağılımı), son 4 haftanın net para girişi, yatırımcı sayısı, yönetim ücreti, risk değeri.
 * TEFAS'a ulaşılamazsa son bilinen sonuç kendi tarihiyle döner; o da yoksa null.
 */
export async function fundXray(code) {
  const key = `tefas:xray:${code}`, hit = cacheGet(key, 6 * 3600_000);
  if (hit) return hit;
  try {
    const info = await fundTaxInfo(code);
    if (!info) throw new Error('fon bilgisi yok');
    const kind = { F: 'YAT', M: 'EMK', N: 'BYF' }[info.type] || 'YAT';
    const day = (n) => new Date(Date.now() - n * 86400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).replaceAll('-', '');
    const own = (rows) => rows.filter((r) => r.fonKodu === code);
    const alloc = own(await post('dagilimSiraliGetirT', { fonTipi: kind, aramaMetni: code, dil: 'TR', basTarih: day(14), bitTarih: day(0), basSira: 1, bitSira: 500 })).sort((a, b) => (a.tarih < b.tarih ? 1 : -1))[0];
    if (!alloc) throw new Error('dağılım yok');
    const hist = own(await post('fonGnlBlgSiraliGetir', { fonTipi: kind, fonKodu: code, dil: 'TR', basTarih: day(28), bitTarih: day(0), basSira: 1, bitSira: 500 }).catch(() => []));
    const fees = await fundFees(kind).catch(() => ({})), risk = (await post('fonProfilBilgiGetir', { fonKodu: code, dil: 'TR' }).catch(() => []))[0]?.riskDegeri;
    const out = { code, title: info.title, category: info.category, date: alloc.tarih, items: breakdown(alloc), flow: flow(hist), ...(fees[code] || { fee: null, feeFrom: null }), risk: Number(risk) || null, source: 'TEFAS' };
    cachePut(key, out);
    return out;
  } catch {
    return cacheGet(key, 90 * 24 * 3600_000) || null;
  }
}

/** Fon karşılaştırma: röntgen + dönem getirileri. Fon olmayan ya da verisi alınamayan kodlar `missing` listesinde döner. */
export async function compareFunds(codes) {
  const funds = [], missing = [];
  for (const c of codes) {
    const x = await fundXray(c);
    if (!x) { missing.push(c); continue; }
    funds.push({ ...x, groups: groupTotals(x.items), returns: periodReturns(await fundPrices(c, '1y').catch(() => [])) });
  }
  return { funds, missing };
}

/** Fon adıyla / koduyla arama (yerel liste üzerinden). Puan evrenle aynı ölçekte. */
export async function searchFunds(q, limit = 8) {
  const needle = trFold(q).trim();
  if (needle.length < 2) return [];
  const list = await fundList().catch(() => []);
  const out = [];
  for (const x of list) {
    const score = trScore(x.code, x.name, needle);
    if (score) out.push({ ...x, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Geçmiş birim fiyatlar (eskiden yeniye): [{ t, c }] */
export async function fundPrices(code, range = '1y') {
  const periyod = PERIYOD[range] ?? 12;
  const key = `tefas:px:${code}:${periyod}`;
  // Fiyat günde bir açıklanır: gün içinde 1 saat, gece yarısından sonra ilk istekte yenilenir
  const hit = cacheGet(key, 60 * 60_000);
  if (hit) return hit;
  const rows = await post('fonFiyatBilgiGetir', { fonKodu: code, dil: 'TR', periyod });
  const out = rows.filter((r) => r.fiyat > 0 && r.tarih)
    .map((r) => ({ t: Date.parse(`${r.tarih}T18:00:00+03:00`), c: Number(r.fiyat), name: r.fonUnvan }))
    .sort((a, b) => a.t - b.t);
  if (out.length) cachePut(key, out);
  return out;
}

/** Piyasa ekranı ve portföy için fiyat nesnesi (diğer kaynaklarla aynı biçim) */
export async function fundQuote(code) {
  const px = await fundPrices(code, '1mo');
  if (!px.length) return null;
  const last = px.at(-1), prev = px.at(-2) || last;
  return {
    symbol: code, name: last.name || (await fundName(code)) || code, longName: last.name || null,
    price: last.c, prevClose: prev.c, change: last.c - prev.c, changePct: prev.c ? ((last.c - prev.c) / prev.c) * 100 : 0,
    dayHigh: null, dayLow: null, volume: null, high52: null, low52: null, currency: 'TRY', time: last.t,
    exchange: 'TEFAS', type: 'fund', source: 'TEFAS (günlük birim fiyat)', delayed: true,
    spark: px.slice(-20).map((p) => p.c), sparkTimes: px.slice(-20).map((p) => p.t),
  };
}

/** Grafik için mum biçiminde seri (fonlarda açılış/yüksek/düşük = birim fiyat) */
export async function fundBars(code, range = '1y') {
  return (await fundPrices(code, range)).map((p) => ({ t: p.t, o: p.c, h: p.c, l: p.c, c: p.c, v: 0 }));
}
