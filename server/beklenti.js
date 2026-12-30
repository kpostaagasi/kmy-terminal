// Makro beklentileri: TCMB anketi (PDF), Philadelphia Fed ve New York Fed anketleri, Cleveland Fed tahmini. Saf mantık: ağ yok (makro-kaynak.js).
// Biçim beklenenden farklıysa hata verilir; beklenti uydurulmaz. Her kayıt: { id, period|date|month, value, kind, asOf, source, url, scope, ... }
//  kind: 'survey' (anket) | 'model' (model tahmini) · scope: null (açıklanan rakamla aynı ölçü) | 'quarter' (çeyrek ortalaması) | 'year' (yıl geneli)

export const EXP_URL = {
  tcmb: 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Egilim+Anketleri/Piyasa+Katilimcilari+Anketi',
  cleveland: 'https://www.clevelandfed.org/indicators-and-data/inflation-nowcasting',
  philly: 'https://www.philadelphiafed.org/surveys-and-data/real-time-data-research/survey-of-professional-forecasters',
  nyfed: 'https://www.newyorkfed.org/markets/market-intelligence/survey-of-market-expectations',
};
const TR = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
export const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number), k = y * 12 + mo - 1 + n; return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}`; };
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const month = (list, s) => { const i = list.indexOf(s.toLocaleLowerCase(list === TR ? 'tr' : 'en')); if (i < 0) throw new Error('ay okunamadı'); return i + 1; };
const within = (v, lo, hi) => { if (!Number.isFinite(v) || v < lo || v > hi) throw new Error('beklenti rakamı aralık dışında'); return v; };

/** TCMB Piyasa Katılımcıları Anketi raporu (pdfLines çıktısı). */
export function parsePka(pages) {
  // Düz yazıda boşluklar güvenilir değil: boşluksuz aranır
  const all = pages.map((p) => p.join('')).join('').replace(/\s+/g, ''), bad = (x) => { throw new Error(`TCMB anketi okunamadı: ${x}`); };
  const d = /(\d{4})yılı(\p{L}+)ayıPiyasaKatılımcılarıAnketi,?\d{1,2}\p{L}*[–-](\d{1,2})(\p{L}+?)(\d{4})tarihleri/u.exec(all) || bad('tarih');
  const survey = `${d[1]}-${pad(month(TR, d[2]))}`, asOf = `${d[5]}-${pad(month(TR, d[4]))}-${pad(d[3])}`;
  const table = pages.find((p) => p.some((l) => /^Tüketici enflasyonu beklentiniz/.test(l)) && p.some((l) => /^İlk Toplantı İkinci Toplantı Üçüncü Toplantı/.test(l))) || bad('tablo');
  // Satır sonundaki her parça tam bir ondalık sayı olmalı: "2 9,93" gibi bölünmüş rakam kabul edilmez
  const nums = (l, n, k) => { const v = (l || '').replace(/^.*\(%\)/, '').trim().split(' '); if (v.length !== n || v.some((x) => !/^-?\d+,\d+$/.test(x))) bad(k); return v.map((x) => Number(x.replace(',', '.'))); };
  const cpi = nums(table.find((l) => /^Tüketici enflasyonu/.test(l)), 8, 'TÜFE'), gdp = nums(table.find((l) => /^Yıllık GSYH büyüme/.test(l)), 2, 'büyüme');
  if (!/Cari Ay 1 Ay Sonrası 2 Ay Sonrası/.test(table.join(' '))) bad('TÜFE başlığı');
  const at = table.findIndex((l) => /^İlk Toplantı/.test(l)), rate = nums(table.slice(at + 1, at + 4).find((l) => /^[\d, ]+$/.test(l)), 7, 'faiz');
  const first = /([A-ZÇĞİÖŞÜ][a-zçğıöşü]+)ayıParaPolitikasıKurulutoplantısıiçinTCMBpolitikafaizoranıbeklentisi/u.exec(all) || bad('ilk toplantı');
  // Rapor metnindeki yıl sonu rakamı tabloyla aynı olmalı
  const prose = /cariyılsonutüketicienflasyonu\(TÜFE\)beklentisi.*?buanketdönemindeyüzde(\d+,\d\d)/.exec(all);
  if (!prose || Number(prose[1].replace(',', '.')) !== cpi[3]) bad('sağlama');
  cpi.forEach((v) => within(v, -10, 200)); rate.forEach((v) => within(v, 0, 200)); gdp.forEach((v) => within(v, -30, 30));
  const fm = month(TR, first[1]), sm = Number(survey.slice(5));
  return { survey, asOf, monthly: cpi.slice(0, 3), yearEnd: cpi[3], gdp, rates: rate.slice(0, 3), firstMeeting: `${Number(survey.slice(0, 4)) + (fm < sm ? 1 : 0)}-${pad(fm)}` };
}

/** Cleveland Fed sayfasındaki yıllık CPI ve PCE tahminleri (açıklanan ay boş gelir). */
export function parseCleveland(html) {
  const t = /<caption>Inflation, year-over-year percent change<\/caption>([\s\S]*?)<\/table>/.exec(String(html || ''))?.[1];
  const head = t && [...t.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]));
  if (head?.join() !== 'Month,CPI,Core CPI,PCE,Core PCE,Updated') throw new Error('Cleveland Fed tablosu okunamadı');
  const out = [];
  for (const [, tr] of t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1])), p = /^([A-Z][a-z]+) (\d{4})$/.exec(c[0] || ''), u = /^(\d{1,2})\/(\d{1,2})$/.exec(c[5] || '');
    if (!p || !u) continue;
    const mo = month(EN, p[1].slice(0, 3)), asOf = `${Number(p[2]) + (Number(u[1]) < mo ? 1 : 0)}-${pad(u[1])}-${pad(u[2])}`;
    for (const [id, v] of [['us_cpi', c[1]], ['us_pce', c[3]]]) if (v) out.push({ id, period: `${p[2]}-${pad(mo)}`, value: within(Number(v), -10, 30), kind: 'model', scope: null, asOf, source: 'Cleveland Fed', url: EXP_URL.cleveland });
  }
  if (!out.length) throw new Error('Cleveland Fed tablosu boş');
  return out;
}

/** Philadelphia Fed ana sayfasındaki en yeni anketin adresi. */
export function spfLink(html) {
  const l = [...String(html || '').matchAll(/href="([^"]*\/spf-q([1-4])-(\d{4}))"/g)].sort((a, b) => b[3] - a[3] || b[2] - a[2])[0];
  if (!l) throw new Error('Philadelphia Fed anketi bulunamadı');
  return new URL(l[1], EXP_URL.philly).href;
}
export function parseSpf(html, url) {
  const s = String(html || ''), t = /Median Forecasts for Selected Variables in the Current and Previous Surveys([\s\S]*?)<\/table>/.exec(s)?.[1], d = /datePublished">\s*(\d{1,2}) ([A-Z][a-z]{2})\w* [’'](\d{2})/.exec(s);
  if (!t || !d || !/Real GDP \(%\)[\s\S]*Unemployment Rate \(%\)[\s\S]*Payrolls \(000s\/month\)/.test(t)) throw new Error('Philadelphia Fed anketi okunamadı');
  const asOf = `20${d[3]}-${pad(month(EN, d[2]))}-${pad(d[1])}`, out = [];
  for (const [, tr] of t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1])), p = /^(\d{4}):Q([1-4])$/.exec(c[0] || '');
    if (!p || c.length !== 7) continue;
    const base = { period: `${p[1]}-Q${p[2]}`, kind: 'survey', asOf, source: 'Philadelphia Fed', url };
    out.push({ ...base, id: 'us_gdp', value: within(Number(c[2]), -40, 40), scope: null }, { ...base, id: 'us_unemp', value: within(Number(c[4]), 0, 30), scope: 'quarter' }, { ...base, id: 'us_nfp', value: within(Number(c[6]), -30000, 30000), scope: 'quarter' });
  }
  if (!out.length) throw new Error('Philadelphia Fed tablosu boş');
  return out;
}

/** New York Fed anketinin en yeni veri dosyası. */
export function smeLink(html) {
  const l = /href="([^"]*\/survey\/(\d{4})\/[a-z]{3}-\d{4}-data\.xlsx)"/.exec(String(html || ''));
  if (!l) throw new Error('New York Fed anketi bulunamadı');
  return new URL(l[1], EXP_URL.nyfed).href;
}
/** Toplantı başına en olası faiz (katılımcıların ortancası). Aralık bekleniyorsa orta nokta verilir → aralığa çevrilir. */
export function parseSme(rows) {
  const h = rows[0] || [], col = Object.fromEntries(['survey_due_date', 'panel_type', 'question_tag', 'horizon_date', 'aggregation', 'aggregation_value'].map((k) => [k, h.indexOf(k)]));
  if (Object.values(col).some((i) => i < 0)) throw new Error('New York Fed verisi okunamadı');
  const out = [];
  for (const r of rows.slice(1)) {
    if (r[col.question_tag] !== 'fftr_pathofmodes' || r[col.panel_type] !== 'Combined' || r[col.aggregation] !== 'pctl50' || !/^\d{4}-\d{2}-\d{2}$/.test(r[col.horizon_date])) continue;
    const v = within(Number(r[col.aggregation_value]) * 100, 0, 25), lo = Math.floor(v / 0.25 + 1e-6) * 0.25;
    out.push({ id: 'us_rate', date: r[col.horizon_date], value: Math.abs(v - lo - 0.125) < 0.011 ? [lo, lo + 0.25] : Math.round(v * 100) / 100, kind: 'survey', scope: null, asOf: r[col.survey_due_date], source: 'New York Fed', url: EXP_URL.nyfed });
  }
  if (!out.length) throw new Error('New York Fed verisinde faiz beklentisi yok');
  return out;
}

/**
 * TCMB anketi → gösterge beklentileri. Anket aylık TÜFE sorar; ekrandaki yıllık orana son açıklanan TÜFE'den zincirlenerek çevrilir (derived).
 * Yıl sonu ayı için anketin kendi yıllık rakamı kullanılır.
 * @param {{month, yearlyPct, monthlyPct}[]} tufe açıklanan TÜFE satırları @param {{id, at}[]} releases
 */
export function pkaExpectations(p, tufe, releases) {
  const base = { kind: 'survey', asOf: p.asOf, source: 'TCMB', url: EXP_URL.tcmb }, out = [], by = Object.fromEntries((tufe || []).map((r) => [r.month, r])), last = tufe?.at(-1);
  let y = last?.yearlyPct;
  for (let i = 0; i < 3; i++) {
    const period = addMonths(p.survey, i), m = p.monthly[i], ago = by[addMonths(period, -12)];
    if (last && period <= last.month) continue;
    // Arada açıklanmamış ve sorulmamış ay varsa zincir kopar
    y = y != null && ago && addMonths(period, -1) === (out.at(-1)?.period || last.month) ? ((1 + y / 100) * (1 + m / 100) / (1 + ago.monthlyPct / 100) - 1) * 100 : null;
    const own = period === `${p.survey.slice(0, 4)}-12`;
    if (own) y = p.yearEnd;
    if (y == null) break;
    out.push({ ...base, id: 'tr_cpi', period, value: Math.round(y * 100) / 100, monthly: m, derived: !own, scope: null });
  }
  p.gdp.forEach((value, i) => out.push({ ...base, id: 'tr_gdp', year: String(Number(p.survey.slice(0, 4)) + i), value, scope: 'year' }));
  // İlk toplantının ayı raporda yazar; sonrakiler takvimden sayılır. İki aydan uzun boşluk varsa eşleştirilmez
  let prev = p.firstMeeting, k = 0;
  for (const r of releases.filter((x) => x.id === 'tr_rate').map((x) => new Date(x.at).toISOString().slice(0, 10)).sort()) {
    const m = r.slice(0, 7);
    if (m < p.firstMeeting) continue;
    if (m > p.firstMeeting && k === 0) k = 1;
    if (k > 2 || m > addMonths(prev, 2)) break;
    out.push({ ...base, id: 'tr_rate', date: r, value: p.rates[k++], scope: null });
    prev = m;
  }
  return out;
}

const quarter = (p) => (/^\d{4}-\d{2}$/.test(p || '') ? `${p.slice(0, 4)}-Q${Math.ceil(Number(p.slice(5)) / 3)}` : p);
const dayOf = (id, at) => new Date(at).toLocaleDateString('sv-SE', { timeZone: id.startsWith('us_') ? 'America/New_York' : 'Europe/Istanbul' });
export const expKey = (id, period, at) => `${id}|${period || dayOf(id, at)}`;
/** Bir açıklamanın beklentisi. Yıl geneli beklenti tek çeyrekle eşleştirilmez. */
export function findExp(list, id, period, at) {
  return list.find((e) => e.id === id && e.scope !== 'year' && (e.date ? at && e.date === dayOf(id, at) : e.period === (e.scope === 'quarter' ? quarter(period) : period))) || null;
}
const mid = (v) => (Array.isArray(v) ? (v[0] + v[1]) / 2 : v);
/** Açıklanan − beklenen (puan). Ölçüsü farklı beklentide (çeyrek ortalaması) hesaplanmaz. */
export const surprise = (actual, e) => (actual == null || !e || e.scope ? null : Math.round((mid(actual) - mid(e.value)) * 100) / 100);

/**
 * buildMacro çıktısına beklentileri ekler. Kayıt defteri (log): açıklamadan önce görülen son beklenti saklanır; açıklandıktan sonra
 * kaynak rakamı silse ya da değiştirse de sapma açıklama öncesi beklentiye göre hesaplanır.
 * @returns {{macro, log}} log değişmediyse aynı nesne
 */
export function attachExpectations(macro, list, log) {
  const { now } = macro, next = { ...log };
  const keep = (k, e) => { if (e && JSON.stringify(next[k]) !== JSON.stringify(e)) next[k] = e; };
  const events = macro.events.map((e) => {
    if (e.estimate > 1) return { ...e, expected: null, surprise: null }; // aynı çeyreğin sonraki tahminleri için ayrı beklenti yok
    const k = expKey(e.id, e.period, e.at), cur = findExp(list, e.id, e.period, e.at);
    if (e.at > now) keep(k, cur);
    const exp = e.at > now ? cur : log[k] || (cur && cur.asOf < dayOf(e.id, e.at) ? cur : null);
    return { ...e, expected: exp, surprise: surprise(e.actual, exp) };
  });
  const indicators = macro.indicators.map((x) => {
    if (x.id === 'tr_gdp') return { ...x, expected: list.filter((e) => e.id === 'tr_gdp').sort((a, b) => (a.year < b.year ? -1 : 1)) };
    // Yayın tarihi henüz bilinmiyorsa son açıklanandan sonraki ay
    const period = x.next?.period || (x.id.endsWith('_rate') || !/^\d{4}-\d{2}$/.test(x.current?.period || '') ? null : addMonths(x.current.period, 1));
    const later = x.id === 'us_gdp' && x.next?.period === x.current?.period, e = later ? null : findExp(list, x.id, period, x.next?.at);
    if (e && period && !x.next) keep(expKey(x.id, period), e);
    return { ...x, expected: e ? [{ ...e, for: period }] : [] };
  });
  const changed = Object.keys(next).length !== Object.keys(log).length || Object.keys(next).some((k) => next[k] !== log[k]);
  const trimmed = changed ? Object.fromEntries(Object.entries(next).slice(-300)) : log;
  return { macro: { ...macro, indicators, events }, log: trimmed };
}
