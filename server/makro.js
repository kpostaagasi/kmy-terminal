// Makro göstergeler (Türkiye + ABD): ayrıştırma ve takvim kuralları. Saf mantık: ağ ve veritabanı yok (makro-kaynak.js).
// Biçim beklenenden farklıysa hata fırlatılır; rakam ya da tarih uydurulmaz.

export const INDICATORS = [
  { id: 'tr_cpi', country: 'TR', source: 'TÜİK / TCMB', url: 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Enflasyon+Verileri/Tuketici+Fiyatlari' },
  { id: 'tr_rate', country: 'TR', source: 'TCMB', url: 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Temel+Faaliyetler/Para+Politikasi/Merkez+Bankasi+Faiz+Oranlari/1+Hafta+Repo' },
  { id: 'tr_unemp', country: 'TR', source: 'TÜİK / OECD', url: 'https://veriportali.tuik.gov.tr/', bulletin: true },
  { id: 'tr_gdp', country: 'TR', source: 'TÜİK / OECD', url: 'https://veriportali.tuik.gov.tr/', bulletin: true },
  { id: 'us_cpi', country: 'US', source: 'BLS', url: 'https://www.bls.gov/cpi/' },
  { id: 'us_pce', country: 'US', source: 'BEA', url: 'https://www.bea.gov/data/personal-consumption-expenditures-price-index' },
  { id: 'us_unemp', country: 'US', source: 'BLS', url: 'https://www.bls.gov/cps/' },
  { id: 'us_nfp', country: 'US', source: 'BLS', url: 'https://www.bls.gov/ces/' },
  { id: 'us_gdp', country: 'US', source: 'BEA', url: 'https://www.bea.gov/data/gdp/gross-domestic-product' },
  { id: 'us_rate', country: 'US', source: 'Fed', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
];

// BLS takvim sayfası otomatik erişime kapalı: tarihler yılda bir elle girilir (kasım ayında yeni yıl yayımlanır).
// Kaynak: bls.gov/schedule ve "Schedule of Release Dates for Principal Federal Economic Indicators" 2027. Son kontrol: 29.12.2026
// Dizideki sıra yayın ayıdır (ocak … aralık); veri bir önceki aya aittir. Saat 08.30 (New York).
export const BLS_DATES = {
  2027: {
    jobs: ['01-08', '02-05', '03-05', '04-02', '05-07', '06-04', '07-02', '08-06', '09-03', '10-08', '11-05', '12-03'],
    cpi: ['01-13', '02-11', '03-10', '04-13', '05-12', '06-10', '07-14', '08-11', '09-14', '10-14', '11-10', '12-10'],
  },
};

const DAY = 86400_000, HOUR = 3600_000;
const TR_MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const cell = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const r1 = (x) => Math.round(x * 10) / 10;
const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${pad(mo - 1)}`; };

/** Verilen saat dilimindeki yerel tarih + saat → epoch ms (yaz saati dahil). */
export function zonedMs(date, time, timeZone) {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  return guess - (Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - guess);
}
const ny = (date, time) => zonedMs(date, time, 'America/New_York');

// ── Değerler: { period, value, prev: { period, value } } ──────────────────

/** TÜFE satırları (feeds.tufeHistory) → yıllık oran, aylık oran ek bilgi. */
export function tufeValue(rows) {
  const a = rows.at(-1), b = rows.at(-2);
  return { period: a.month, value: a.yearlyPct, monthlyPct: a.monthlyPct, prev: { period: b.month, value: b.yearlyPct } };
}

// OECD SDMX yanıtı (CSV, tırnaksız sayısal alanlar): başlığa göre satır nesneleri
function oecdRows(csv) {
  const [head, ...lines] = String(csv || '').trim().split(/\r?\n/);
  const cols = head.split(',');
  if (!['REF_AREA', 'ADJUSTMENT', 'TIME_PERIOD', 'OBS_VALUE'].every((c) => cols.includes(c))) throw new Error('OECD verisi okunamadı');
  return lines.map((l) => l.split(',')).filter((c) => c.length === cols.length).map((c) => Object.fromEntries(cols.map((k, i) => [k, c[i]])))
    .filter((r) => r.REF_AREA === 'TUR' && r.OBS_VALUE !== '' && Number.isFinite(Number(r.OBS_VALUE)));
}

/** OECD: Türkiye işsizlik oranı (15+, mevsim etkisinden arındırılmış; TÜİK manşeti). */
export function parseOecdUnemp(csv) {
  const rows = oecdRows(csv).filter((r) => r.MEASURE === 'UNE_LF_M' && r.UNIT_MEASURE === 'PT_LF_SUB' && r.ADJUSTMENT === 'Y' && r.SEX === '_T' && r.AGE === 'Y_GE15' && /^\d{4}-\d{2}$/.test(r.TIME_PERIOD))
    .map((r) => ({ period: r.TIME_PERIOD, value: r1(Number(r.OBS_VALUE)) })).sort((a, b) => (a.period < b.period ? 1 : -1));
  if (rows.length < 2 || rows.some((r) => !(r.value > 0 && r.value < 60))) throw new Error('OECD işsizlik verisi okunamadı');
  return { ...rows[0], prev: rows[1] };
}

/** OECD: Türkiye GSYH, zincirlenmiş hacim, arındırılmamış → geçen yılın aynı çeyreğine göre % (TÜİK manşeti). */
export function parseOecdGdp(csv) {
  const m = new Map(oecdRows(csv).filter((r) => r.TRANSACTION === 'B1GQ' && r.PRICE_BASE === 'L' && r.ADJUSTMENT === 'N' && r.TRANSFORMATION === 'N' && /^\d{4}-Q[1-4]$/.test(r.TIME_PERIOD)).map((r) => [r.TIME_PERIOD, Number(r.OBS_VALUE)]));
  const out = [...m.keys()].sort().reverse().map((k) => { const base = m.get(`${Number(k.slice(0, 4)) - 1}${k.slice(4)}`); return base > 0 ? { period: k, value: r1((m.get(k) / base - 1) * 100) } : null; });
  if (!out[0] || !out[1]) throw new Error('OECD GSYH verisi okunamadı');
  return { ...out[0], prev: out[1] };
}

/** TCMB 1 hafta repo tablosu: Tarih | borç alma | borç verme. Yalnız değişiklikler listelenir. */
export function parseTcmbRate(html) {
  const re = /<td[^>]*>\s*(\d{2})\.(\d{2})\.(\d{4})\s*<\/td>\s*<td[^>]*>[^<]*<\/td>\s*<td[^>]*>\s*(\d+(?:[.,]\d+)?)\s*<\/td>/g;
  const rows = [...String(html || '').matchAll(re)].map((m) => ({ date: `${m[3]}-${m[2]}-${m[1]}`, rate: Number(m[4].replace(',', '.')) })).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (rows.length < 10 || rows.some((r) => !(r.rate > 0 && r.rate < 200))) throw new Error('TCMB faiz tablosu okunamadı');
  return rows;
}

/** New York Fed EFFR yanıtı → hedef aralık değişiklikleri + verinin son günü. */
export function parseFedTarget(json) {
  const rows = (json?.refRates || []).filter((r) => r.type === 'EFFR' && Number.isFinite(r.targetRateFrom) && Number.isFinite(r.targetRateTo))
    .map((r) => ({ date: r.effectiveDate, from: r.targetRateFrom, to: r.targetRateTo })).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!rows.length) throw new Error('Fed faiz verisi okunamadı');
  const changes = rows.filter((r, i) => !i || r.from !== rows[i - 1].from || r.to !== rows[i - 1].to);
  return { changes, last: rows.at(-1).date };
}

/** BLS API v1 yanıtı → CPI (yıllık %), işsizlik (%), tarım dışı istihdam (aylık değişim, bin kişi). */
export function parseBls(json) {
  if (json?.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS: ${json?.message?.[0] || 'yanıt alınamadı'}`);
  const series = (id) => {
    const s = json.Results?.series?.find((x) => x.seriesID === id);
    const m = new Map((s?.data || []).filter((x) => /^M(0[1-9]|1[0-2])$/.test(x.period) && Number.isFinite(Number(x.value)) && x.value !== '')
      .map((x) => [`${x.year}-${x.period.slice(1)}`, Number(x.value)]));
    if (m.size < 13) throw new Error(`BLS serisi eksik: ${id}`);
    return m;
  };
  // Son değer yoksa (ör. Ekim 2025 yayımlanmadı) hesap yapılmaz; "önceki" hesaplanabilen en yakın aydır
  const pick = (m, fn) => {
    const out = [...m.keys()].sort().reverse().map((k) => ({ period: k, value: fn(k) })).filter((x) => x.value != null);
    if (out.length < 2 || out[0].period !== [...m.keys()].sort().at(-1)) throw new Error('BLS değeri hesaplanamadı');
    return { ...out[0], prev: out[1] };
  };
  const cpi = series('CUUR0000SA0'), un = series('LNS14000000'), nfp = series('CES0000000001');
  return {
    us_cpi: pick(cpi, (k) => { const base = cpi.get(`${Number(k.slice(0, 4)) - 1}${k.slice(4)}`); return base ? r1((cpi.get(k) / base - 1) * 100) : null; }),
    us_unemp: pick(un, (k) => un.get(k)),
    us_nfp: pick(nfp, (k) => { const p = nfp.get(prevMonth(k)); return p ? nfp.get(k) - p : null; }),
  };
}

const beaRows = (html) => [...String(html || '').matchAll(/<tr class="item-fact-row">\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g)]
  .map((m) => ({ label: cell(m[1]), value: /^[+-]?\d+(\.\d+)?%$/.test(cell(m[2])) ? parseFloat(cell(m[2])) : null }));

/** BEA PCE fiyat endeksi: bir yıl öncesine göre %. */
export function parseBeaPce(html) {
  if (!/Change From Month One Year Ago/i.test(html)) throw new Error('BEA PCE tablosu bulunamadı');
  const rows = beaRows(html).map((r) => {
    const m = /^([A-Za-z]+) (\d{4})$/.exec(r.label), i = m ? EN_MONTHS.indexOf(m[1].toLowerCase()) : -1;
    return i < 0 || r.value == null ? null : { period: `${m[2]}-${pad(i + 1)}`, value: r.value };
  }).filter(Boolean).sort((a, b) => (a.period < b.period ? 1 : -1));
  if (rows.length < 2) throw new Error('BEA PCE tablosu okunamadı');
  return { ...rows[0], prev: rows[1] };
}

/** BEA reel GSYH: çeyreklik değişim, yıllıklandırılmış %. estimate: 1 öncü, 2 ikinci, 3 üçüncü tahmin. */
export function parseBeaGdp(html) {
  if (!/increased at an annual rate|decreased at an annual rate|annual rate of/i.test(html)) throw new Error('BEA GSYH metni bulunamadı');
  const rows = beaRows(html).map((r) => {
    const m = /^Q([1-4]) (\d{4})(?:\s*\((.+)\))?$/.exec(r.label);
    return !m || r.value == null ? null : { period: `${m[2]}-Q${m[1]}`, value: r.value, estimate: /3rd|third/i.test(m[3] || '') ? 3 : /2nd|second/i.test(m[3] || '') ? 2 : 1 };
  }).filter(Boolean).sort((a, b) => (a.period < b.period ? 1 : -1));
  if (rows.length < 2) throw new Error('BEA GSYH tablosu okunamadı');
  return { ...rows[0], prev: { period: rows[1].period, value: rows[1].value } };
}

// ── Yayın tarihleri: { id, at (ms), period|null, estimate?, url? } ─────────

const TUIK = [
  ['tr_cpi', /^tüketici fiyat endeksi/],
  ['tr_unemp', /^işgücü istatistikleri$/],
  ['tr_gdp', /^dönemsel gayrisafi yurt içi hasıla$/],
];
/** Resmî veri yayın takvimi (takvim.tuik.gov.tr). Yılın takvimi henüz yayımlanmadıysa boş liste döner. */
export function parseTuikDates(json) {
  const lists = [json?.yayindaOlanlarList, json?.yayindaOlmayanlarList];
  if (!lists.some(Array.isArray)) throw new Error('TÜİK takvimi okunamadı');
  const out = [];
  for (const r of lists.flatMap((l) => l || [])) {
    if (r?.sorumluKisaAd !== 'TÜİK' || (r.dilId != null && Number(r.dilId) !== 1)) continue;
    const name = String(r.adi || '').trim().toLocaleLowerCase('tr');
    const id = TUIK.find(([, re]) => re.test(name))?.[0];
    const at = id && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.gTarih || '') ? Date.parse(`${r.gTarih.slice(0, 16)}:00+03:00`) : NaN;
    if (!Number.isFinite(at)) continue;
    const per = String(r.donemi || '').toLocaleLowerCase('tr');
    const y = /(\d{4})/.exec(per)?.[1], mi = TR_MONTHS.findIndex((m) => per.startsWith(m)), q = /^(iv|i{1,3})\. çeyrek/.exec(per.replace(/ı/g, 'i'))?.[1]; // 'III' Türkçede 'ııı' olur
    const period = !y ? null : id === 'tr_gdp' ? (q ? `${y}-Q${{ i: 1, ii: 2, iii: 3, iv: 4 }[q]}` : null) : mi >= 0 ? `${y}-${pad(mi + 1)}` : null;
    out.push({ id, at, period, url: /^https:\/\/[a-z.]*tuik\.gov\.tr\//.test(r.link || '') ? encodeURI(decodeURI(r.link)) : null });
  }
  return out;
}

export function blsDates(table = BLS_DATES) {
  return Object.entries(table).flatMap(([y, t]) => [['us_unemp', t.jobs], ['us_nfp', t.jobs], ['us_cpi', t.cpi]]
    .flatMap(([id, list]) => list.map((md) => ({ id, at: ny(`${y}-${md}`, '08:30'), period: prevMonth(`${y}-${md.slice(0, 2)}`) }))));
}

/** BEA release_dates.json → PCE ve GSYH yayınları (saatleri UTC olarak verir). */
export function parseBeaDates(json) {
  const list = (k) => { const l = json?.[k]?.release_dates; if (!Array.isArray(l) || !l.length) throw new Error(`BEA takvimi okunamadı: ${k}`); return l.map((x) => Date.parse(x)).filter(Number.isFinite); };
  const pce = list('Personal Income and Outlays').map((at) => ({ id: 'us_pce', at, period: prevMonth(new Date(at).toISOString().slice(0, 7)) }));
  const gdp = list('Gross Domestic Product').map((at) => {
    const d = new Date(at), m = d.getUTCMonth(), q = Math.floor(m / 3); // ocak-mart → önceki yılın 4. çeyreği
    return { id: 'us_gdp', at, period: q ? `${d.getUTCFullYear()}-Q${q}` : `${d.getUTCFullYear() - 1}-Q4`, estimate: (m % 3) + 1 };
  });
  return [...pce, ...gdp];
}

/** FOMC takvimi: karar, toplantının son günü 14.00'te (New York) açıklanır. */
export function parseFomc(html) {
  const out = [];
  for (const [, y, part] of String(html || '').matchAll(/(\d{4}) FOMC Meetings<\/a>([\s\S]*?)(?=\d{4} FOMC Meetings<\/a>|$)/g)) {
    for (const [, mon, days] of part.matchAll(/fomc-meeting__month[^>]*><strong>([^<]+)<\/strong><\/div>\s*<div class="[^"]*fomc-meeting__date[^>]*>([^<]+)</g)) {
      const d = /^(\d{1,2})-(\d{1,2})\*?$/.exec(days.trim());
      if (!d) continue; // yazılı oylama vb.
      const name = mon.trim().split('/').at(-1).toLowerCase();
      const i = EN_MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3)));
      if (i >= 0) out.push({ id: 'us_rate', at: ny(`${y}-${pad(i + 1)}-${pad(d[2])}`, '14:00'), period: null });
    }
  }
  if (out.length < 8) throw new Error('FOMC takvimi okunamadı');
  return out;
}

/** TCMB takvimindeki PPK karar günleri (saat 14.00, İstanbul). */
export const ppkDates = (events) => (events || []).filter((e) => e.type === 'ppk_karar').map((e) => ({ id: 'tr_rate', at: zonedMs(e.date, '14:00', 'Europe/Istanbul'), period: null }));

// ── Yenileme kuralı ve birleştirme ─────────────────────────────────────────

/**
 * Kaynağa yeniden gidilsin mi? 6 saatte bir; ayrıca açıklama saati geçtiyse hemen, rakam değişmediyse
 * açıklamadan sonraki 6 saat boyunca `retryMs` aralıkla.
 * @param {{fetchedAt:number, changedAt:number}|null} rec
 */
export function refreshDue(rec, lastRelease, now, retryMs = 15 * 60_000) {
  if (!rec) return true;
  const age = now - rec.fetchedAt;
  if (age >= 6 * HOUR) return true;
  if (!lastRelease) return false;
  if (rec.fetchedAt < lastRelease) return true;
  return rec.changedAt < lastRelease && now - lastRelease < 6 * HOUR && age >= retryMs;
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
// Faiz kararının sonucu: karar gününden önceki ve sonraki oran. Emin olunamıyorsa null.
function rateOutcome(id, at, values, now) {
  const day = iso(at);
  if (id === 'us_rate') {
    const f = values.us_rate?.history;
    if (!f || f.last <= day) return null; // karardan sonraki ilk veri günü henüz yok
    const before = f.changes.filter((c) => c.date <= day).at(-1), after = f.changes.filter((c) => c.date <= iso(at + 4 * DAY)).at(-1);
    return before && after ? { actual: [after.from, after.to], previous: [before.from, before.to] } : null;
  }
  const h = values.tr_rate?.history;
  if (!h) return null;
  const before = h.filter((c) => c.date <= day).at(-1), after = h.filter((c) => c.date <= iso(at + 5 * DAY)).at(-1);
  if (!before || (after === before && now - at < 7 * DAY)) return null; // değişmedi mi, tablo mu güncellenmedi: bir hafta beklenir
  return { actual: after.rate, previous: before.rate };
}

/** Göstergeler + olay listesi (son 14 gün, gelecek 60 gün). */
export function buildMacro({ now, values, releases }) {
  const cur = {
    ...values,
    tr_rate: values.tr_rate && { since: values.tr_rate.history.at(-1).date, value: values.tr_rate.history.at(-1).rate, prev: { value: values.tr_rate.history.at(-2).rate } },
    us_rate: values.us_rate && { since: values.us_rate.history.changes.at(-1).date, value: [values.us_rate.history.changes.at(-1).from, values.us_rate.history.changes.at(-1).to], prev: values.us_rate.history.changes.length > 1 ? { value: [values.us_rate.history.changes.at(-2).from, values.us_rate.history.changes.at(-2).to] } : null },
  };
  const seen = new Set();
  const rel = releases.filter((r) => { const k = `${r.id}|${r.at}`; return seen.has(k) ? false : seen.add(k); }).sort((a, b) => a.at - b.at);
  const indicators = INDICATORS.map((d) => {
    const mine = rel.filter((r) => r.id === d.id), next = mine.find((r) => r.at > now) || null, last = mine.filter((r) => r.at <= now).at(-1) || null;
    return { ...d, url: (d.bulletin && last?.url) || d.url, current: cur[d.id] || null, next: next && { at: next.at, period: next.period }, last: last && { at: last.at, period: last.period } };
  });
  const events = rel.filter((r) => r.at >= now - 14 * DAY && r.at <= now + 60 * DAY).map((r) => {
    const d = INDICATORS.find((x) => x.id === r.id), v = cur[r.id];
    let actual = null, previous = null;
    if (d.id.endsWith('_rate')) {
      if (r.at > now) previous = rel.some((x) => x.id === r.id && x.at > now && x.at < r.at) ? null : v?.value ?? null;
      else ({ actual, previous } = rateOutcome(r.id, r.at, values, now) || { actual: null, previous: null });
    } else if (v && r.at <= now) {
      // Yalnız dönemi (ABD büyümesinde tahmin sırası da) tutan değer "açıklanan" sayılır
      if (v.period === r.period && (r.estimate == null || r.estimate === v.estimate)) { actual = v.value; previous = v.prev?.value ?? null; }
    } else if (v && !rel.some((x) => x.id === r.id && x.at > now && x.at < r.at) && v.period !== r.period) previous = v.value;
    return { id: r.id, country: d.country, at: r.at, period: r.period, estimate: r.estimate || null, actual, previous, url: r.url || d.url };
  });
  return { now, indicators, events };
}
