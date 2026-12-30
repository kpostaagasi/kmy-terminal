// Makro sekmesi: ağ ve önbellek katmanı (kurallar makro.js'te). Yapay zekâ kullanılmaz; sayfa açılınca yalnız
// eskiyen kaynağa gidilir. Kaynak okunamazsa son doğrulanmış değer `error` ile birlikte verilir.
import { cacheGet, cachePut } from './db.js';
import { tufeHistory } from './feeds.js';
import { tcmbEvents } from './takvim-kaynak.js';
import { istanbulToday } from './takvim.js';
import { xlsxRows } from './ekstre.js';
import { pdfLines } from './pdf-metin.js';
import { EXP_URL, parsePka, parseCleveland, spfLink, parseSpf, smeLink, parseSme, pkaExpectations, attachExpectations } from './beklenti.js';
import { INDICATORS, tufeValue, parseTcmbRate, parseFedTarget, parseBls, parseBeaPce, parseBeaGdp, parseOecdUnemp, parseOecdGdp, parseTuikDates, blsDates, parseBeaDates, parseFomc, ppkDates, refreshDue, buildMacro } from './makro.js';

const DAY = 86400_000, KEEP = 3650 * DAY, BACKOFF = 10 * 60_000;
const url = (id) => INDICATORS.find((x) => x.id === id).url;
async function get(u, opt = {}) {
  const res = await fetch(u, { ...opt, headers: { 'User-Agent': 'Mozilla/5.0', ...opt.headers }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${new URL(u).host}`);
  return res;
}

const failed = new Map();   // kaynak → { at, error }: hatadan sonra kısa süre yeniden denenmez
const inflight = new Map(); // aynı kaynağa eşzamanlı tek istek
function guarded(key, old, due, load) {
  const f = failed.get(key);
  if (!due) return Promise.resolve({ rec: old, error: null });
  if (f && Date.now() - f.at < BACKOFF) return Promise.resolve({ rec: old, error: f.error });
  if (!inflight.has(key)) {
    inflight.set(key, load().then((data) => {
      const now = Date.now(), same = old && JSON.stringify(old.data) === JSON.stringify(data);
      const rec = { data, fetchedAt: now, changedAt: same ? old.changedAt : old ? now : 0 };
      cachePut(key, rec);
      failed.delete(key);
      return { rec, error: null };
    }).catch((e) => { failed.set(key, { at: Date.now(), error: e.message }); return { rec: old, error: e.message }; })
      .finally(() => inflight.delete(key)));
  }
  return inflight.get(key);
}

// ── Yayın tarihleri: günde bir ──
const dateSource = (key, load) => { const k = `makro:tarih:${key}`, old = cacheGet(k, KEEP); return guarded(k, old, !old || Date.now() - old.fetchedAt >= DAY, load); };
const TUIK_URL = 'https://takvim.tuik.gov.tr/Kurumsal/GetYillikHaberBulteniListesi?yil=';
async function allDates(today) {
  const y = Number(today.slice(0, 4)), errors = {};
  const [tuik, bea, fomc, ppk] = await Promise.all([
    dateSource(`tuik:${y}`, async () => {
      const out = [];
      for (const n of [y - 1, y, y + 1]) { // sırayla: TÜİK eşzamanlı istekte bağlantıyı kesebiliyor
        const one = async () => parseTuikDates(await (await get(`${TUIK_URL}${n}`)).json());
        out.push(...await one().catch(() => new Promise((r) => setTimeout(r, 2000)).then(one)));
      }
      return out;
    }),
    dateSource('bea', async () => parseBeaDates(await (await get('https://apps.bea.gov/API/signup/release_dates.json')).json())),
    dateSource('fomc', async () => parseFomc(await (await get(url('us_rate'))).text())),
    tcmbEvents(),
  ]);
  for (const [k, r] of Object.entries({ tuik, bea, fomc })) if (r.error) errors[k] = r.error;
  if (ppk.error) errors.ppk = ppk.error;
  return { releases: [...(tuik.rec?.data || []), ...(bea.rec?.data || []), ...(fomc.rec?.data || []), ...ppkDates(ppk.events), ...blsDates()], errors };
}

// ── Değerler ──
// BLS anahtarsız kullanımda günde 25 sorguya izin verir: üç seri tek sorguda, açıklama günü yarım saatte bir
// OECD (TÜİK verisi, anahtarsız): saatte en çok 60 indirme
// Accept-Language açıkça verilir: fetch'in varsayılan başlığıyla OECD sunucusu 500 döndürüyor
const oecd = async (path) => (await get(`https://sdmx.oecd.org/public/rest/data/${path}`, { headers: { Accept: 'application/vnd.sdmx.data+csv', 'Accept-Language': 'en' } })).text();
const SOURCES = [
  { key: 'tr_unemp', ids: ['tr_unemp'], retryMs: 30 * 60_000, load: async () => ({ tr_unemp: parseOecdUnemp(await oecd('OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,/TUR..._Z.Y._T.Y_GE15..M?lastNObservations=6')) }) },
  { key: 'tr_gdp', ids: ['tr_gdp'], retryMs: 30 * 60_000, load: async () => ({ tr_gdp: parseOecdGdp(await oecd('OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA,/Q.N.TUR.S1..B1GQ.......?lastNObservations=8')) }) },
  { key: 'tufe', ids: ['tr_cpi'], load: async () => ({ tr_cpi: tufeValue(await tufeHistory({ maxAgeMs: 0 })) }) },
  { key: 'tcmb', ids: ['tr_rate'], load: async () => ({ tr_rate: { history: parseTcmbRate(await (await get(url('tr_rate'))).text()).slice(-12) } }) },
  { key: 'bls', ids: ['us_cpi', 'us_unemp', 'us_nfp'], retryMs: 30 * 60_000, load: async () => {
    const y = new Date().getUTCFullYear();
    return parseBls(await (await get('https://api.bls.gov/publicAPI/v1/timeseries/data/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: ['CUUR0000SA0', 'LNS14000000', 'CES0000000001'], startyear: String(y - 2), endyear: String(y) }) })).json());
  } },
  { key: 'pce', ids: ['us_pce'], load: async () => ({ us_pce: parseBeaPce(await (await get(url('us_pce'))).text()) }) },
  { key: 'gdp', ids: ['us_gdp'], load: async () => ({ us_gdp: parseBeaGdp(await (await get(url('us_gdp'))).text()) }) },
  { key: 'fed', ids: ['us_rate'], load: async () => ({ us_rate: { history: parseFedTarget(await (await get('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json')).json()) } }) },
];

// ── Beklentiler: resmî anket ve tahminler, yarım günde bir ──
const buf = async (u) => Buffer.from(await (await get(u)).arrayBuffer());
const EXP_SOURCES = {
  tcmb: async () => {
    const page = await (await get(EXP_URL.tcmb)).text(), href = /href="([^"]*\/PKA_Rapor\.pdf[^"]*)"/.exec(page)?.[1];
    if (!href) throw new Error('TCMB anket raporu bulunamadı');
    return parsePka(pdfLines(await buf(new URL(href.replace(/&amp;/g, '&'), EXP_URL.tcmb).href)));
  },
  cleveland: async () => parseCleveland(await (await get(EXP_URL.cleveland)).text()),
  philly: async () => { const u = spfLink(await (await get(EXP_URL.philly)).text()); return parseSpf(await (await get(u)).text(), u); },
  nyfed: async () => parseSme(xlsxRows(await buf(smeLink(await (await get(EXP_URL.nyfed)).text())))),
};
async function expectations(releases) {
  const list = [], errors = {};
  await Promise.all(Object.entries(EXP_SOURCES).map(async ([key, load]) => {
    const k = `makro:beklenti:${key}`, old = cacheGet(k, KEEP), { rec, error } = await guarded(k, old, !old || Date.now() - old.fetchedAt >= DAY / 2, load);
    if (error) errors[key] = error;
    if (rec) list.push(...(key === 'tcmb' ? pkaExpectations(rec.data, await tufeHistory().catch(() => []), releases) : rec.data));
  }));
  return { list, errors };
}

export async function macro() {
  const now = Date.now();
  const { releases, errors: dateErrors } = await allDates(istanbulToday(now));
  const values = {}, status = {};
  await Promise.all(SOURCES.map(async (s) => {
    const k = `makro:deger:${s.key}`, old = cacheGet(k, KEEP);
    const last = Math.max(0, ...releases.filter((r) => s.ids.includes(r.id) && r.at <= now).map((r) => r.at)) || null;
    const { rec, error } = await guarded(k, old, refreshDue(old, last, now, s.retryMs), s.load);
    if (rec) Object.assign(values, rec.data);
    for (const id of s.ids) status[id] = { fetchedAt: rec?.fetchedAt || null, error };
  }));
  const exp = await expectations(releases), LOG = 'makro:beklenti-kayit', log = cacheGet(LOG, KEEP) || {};
  const { macro: out, log: next } = attachExpectations(buildMacro({ now, values, releases }), exp.list, log);
  if (next !== log) cachePut(LOG, next);
  return { ...out, indicators: out.indicators.map((x) => ({ ...x, ...(status[x.id] || {}) })), dateErrors, expErrors: exp.errors };
}
