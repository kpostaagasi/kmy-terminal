// Makro sekmesi: Türkiye ve ABD göstergeleri + açıklama takvimi (GET /api/macro). Veriyi sunucu resmî kaynaktan
// düz kodla çeker; buradaki açıklamalar sabit metindir, yapay zekâ kullanılmaz.
import { spkTop, spkEnd } from './notes.js';
import { on, api, $, esc, num, dateTR, timeTR } from './core.js';
import { t, tx, locale } from './i18n.js';

const NAMES = {
  tr_cpi: t('Enflasyon (TÜFE, yıllık)'), tr_rate: t('TCMB politika faizi'), tr_unemp: t('İşsizlik oranı'), tr_gdp: t('Büyüme (GSYH)'),
  us_cpi: t('Enflasyon (CPI, yıllık)'), us_pce: t('PCE enflasyonu (yıllık)'), us_unemp: t('İşsizlik oranı'), us_nfp: t('Tarım dışı istihdam'), us_gdp: t('Büyüme (GSYH)'), us_rate: t('Fed politika faizi'),
};
const MEANING = {
  tr_cpi: t('Fiyatların bir yılda ne kadar arttığı. Getirin bunun altındaysa alım gücün azalır. Beklenenden yüksek gelirse faizin yüksek kalması beklenir; bu genelde hisseleri baskılar.'),
  tr_rate: t('Merkez Bankası’nın bankalara borç verme faizi. Yükselince mevduat ve para piyasası fonu cazipleşir, kredi pahalanır; düşünce hisse ve altına ilgi artabilir.'),
  tr_unemp: t('İş arayıp bulamayanların oranı. Yükselmesi ekonominin yavaşladığına işaret edebilir.'),
  tr_gdp: t('Ekonominin ne kadar büyüdüğü. Güçlü büyüme şirket kârlarını destekler; fazla hızlısı enflasyonu artırabilir.'),
  us_cpi: t('ABD’de fiyat artışı. Yükselirse Fed faizi yüksek tutabilir; bu genelde doları güçlendirir, altını ve hisseleri baskılar.'),
  us_pce: t('Fed’in %2 hedefinde esas aldığı enflasyon ölçüsü. Etkisi CPI ile aynı yöndedir.'),
  us_unemp: t('ABD’de iş arayıp bulamayanların oranı. Yükselirse Fed’in faiz indirme ihtimali artar.'),
  us_nfp: t('ABD’de bir ayda eklenen ya da kaybedilen iş sayısı. Güçlü gelirse dolar genelde değer kazanır. Rakamlar sonraki aylarda revize edilir.'),
  us_gdp: t('ABD ekonomisinin büyümesi; çeyreklik değişim yıllığa çevrilmiş olarak verilir. Aynı çeyrek için üç tahmin yayımlanır.'),
  us_rate: t('ABD Merkez Bankası’nın faiz hedef aralığı. Yükselince dolar genelde güçlenir, gelişen ülkelere para girişi azalabilir.'),
};
const COUNTRY = { TR: t('Türkiye'), US: t('ABD') };
const day = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const when = (ms) => `${dateTR(day(ms))} ${timeTR(ms)}`;
const weekday = (ms) => new Date(ms).toLocaleDateString(locale, { weekday: 'short', timeZone: 'Europe/Istanbul' });
function per(p) {
  if (!p) return '';
  const q = /^(\d{4})-Q([1-4])$/.exec(p);
  return q ? t('{y} {q}. çeyrek', { y: q[1], q: q[2] }) : new Date(`${p}-15T12:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
const DEC = { tr_cpi: 2, tr_rate: 2, us_rate: 2 };
function val(id, v) {
  if (v == null) return '—';
  if (Array.isArray(v)) return `${num(v[0], 2)}–${num(v[1], 2)}%`;
  if (id === 'us_nfp') return t('{n} bin kişi', { n: `${v > 0 ? '+' : ''}${num(v, 0)}` });
  return `${num(v, DEC[id] ?? 1)}%`;
}
const EST = { 1: t('öncü tahmin'), 2: t('ikinci tahmin'), 3: t('üçüncü tahmin') };
const link = (u, label) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label)}</a>`;

const signed = (v) => `${v > 0 ? '+' : ''}${num(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2)}`;
const KIND = { survey: t('anket'), model: t('model tahmini') };
/** Beklenti hücresi: rakam, neyin beklentisi olduğu, kaynağı ve tarihi. */
function expCell(x) {
  if (!x.expected?.length) return `<span class="dim">—</span>`;
  const e0 = x.expected[0], notes = (e) => [
    e.scope === 'year' ? t('{y} geneli', { y: e.year }) : e.for ? per(e.for) : '', e.scope === 'quarter' ? t('çeyrek ortalaması') : '',
    e.monthly != null ? t('aylık {v}', { v: val('tr_cpi', e.monthly) }) : '', e.derived ? t('yıllığı kmy hesapladı') : '',
  ].filter(Boolean).join(' · ');
  const old = (Date.now() - Date.parse(e0.asOf)) / 86400_000 > 100;
  return `${x.expected.map((e) => `<b class="num">${e.derived ? '≈ ' : ''}${val(x.id, e.value)}</b><div class="dim mk-s">${esc(notes(e))}</div>`).join('')}<div class="dim mk-s">${link(e0.url, e0.source)} · ${KIND[e0.kind]}, ${dateTR(e0.asOf)}${old ? ` ⚠ ${t('eski')}` : ''}</div>`;
}
function indicatorRow(x) {
  const c = x.current, rate = x.id.endsWith('_rate');
  const sub = !c ? '' : rate ? t('{d} tarihinden beri', { d: dateTR(c.since) }) : `${per(c.period)}${x.id === 'tr_cpi' ? ` · ${t('aylık {v}', { v: val(x.id, c.monthlyPct) })}` : ''}${x.id === 'us_gdp' ? ` · ${EST[c.estimate]}` : ''}`;
  const now = c ? `<b class="num">${val(x.id, c.value)}</b><div class="dim mk-s">${esc(sub)}</div>` : `<span class="dim">${t('alınamadı')}</span>${x.bulletin ? `<div class="mk-s">${link(x.url, t('TÜİK’te gör'))}</div>` : ''}`;
  // TÜİK yeni dönemi açıkladı ama OECD henüz işlemediyse eski rakam dönemiyle kalır, bültene bağlantı verilir
  const newer = x.bulletin && c && x.last?.period > c.period ? `<div class="mk-s">${link(x.url, t('{p} açıklandı: TÜİK’te gör', { p: per(x.last.period) }))}</div>` : '';
  const warn = x.error && c ? `<div class="dim mk-s" title="${esc(tx(x.error))}">⚠ ${t('yenilenemedi; son kayıt {d}', { d: when(x.fetchedAt) })}</div>` : '';
  return `<tr><td class="kt-wrap"><b>${NAMES[x.id]}</b><div class="dim mk-s">${MEANING[x.id]} ${t('Kaynak')}: ${link(x.url, x.source)}</div></td>
    <td class="r mk-w">${now}${newer}${warn}</td>
    <td class="r">${c?.prev ? `<span class="num">${val(x.id, c.prev.value)}</span><div class="dim mk-s">${esc(per(c.prev.period))}</div>` : '<span class="dim">—</span>'}</td>
    <td class="r mk-w">${expCell(x)}</td>
    <td class="r mk-w">${x.next ? `<span class="num">${when(x.next.at)}</span><div class="dim mk-s">${esc(per(x.next.period))}</div>` : `<span class="dim">${t('tarih henüz yayımlanmadı')}</span>`}</td></tr>`;
}
const eventRow = (e, now) => `<tr class="${e.at <= now ? 'dim' : ''}"><td class="num" style="white-space:nowrap">${when(e.at)} <span class="dim">${esc(weekday(e.at))}</span></td>
    <td><span class="pill">${COUNTRY[e.country]}</span></td>
    <td class="kt-wrap">${NAMES[e.id]}${e.period ? ` <span class="dim">· ${esc(per(e.period))}${e.estimate ? ` · ${EST[e.estimate]}` : ''}</span>` : ''}</td>
    <td class="r num">${val(e.id, e.previous)}</td>
    <td class="r num">${e.expected ? `<span title="${esc(`${e.expected.source} · ${KIND[e.expected.kind]}, ${dateTR(e.expected.asOf)}`)}">${e.expected.derived ? '≈ ' : ''}${val(e.id, e.expected.value)}</span>${e.expected.scope === 'quarter' ? `<div class="dim mk-s">${t('çeyrek ortalaması')}</div>` : ''}` : '—'}</td>
    <td class="r num">${e.actual != null ? `<b>${val(e.id, e.actual)}</b>${e.surprise != null ? `<div class="dim mk-s">${e.surprise ? t('beklentiden {v} puan', { v: signed(e.surprise) }) : t('beklenen gibi')}</div>` : ''}` : e.at <= now ? link(e.url, t('kaynakta gör')) : `<span class="dim">${t('bekleniyor')}</span>`}</td></tr>`;

let seq = 0, timer = null;
async function loadMacro(host, isVisible) {
  const my = ++seq;
  if (!host.childElementCount) host.innerHTML = `<div class="dim"><span class="spinner"></span> ${t('yükleniyor…')}</div>`;
  let r;
  try { r = await api('/macro'); } catch (e) { if (my === seq) host.innerHTML = `<div class="dim">${esc(tx(e.message))}</div>`; return; }
  if (my !== seq) return;
  const table = (c) => `<div class="kt-mini-h" style="margin-top:10px">${COUNTRY[c]}</div><div class="table-wrap"><table class="t mk-t"><thead><tr><th>${t('Gösterge')}</th><th class="r">${t('Açıklanan')}</th><th class="r">${t('Önceki')}</th><th class="r">${t('Beklenti')}</th><th class="r">${t('Sonraki açıklama')}</th></tr></thead><tbody>${r.indicators.filter((x) => x.country === c).map(indicatorRow).join('')}</tbody></table></div>`;
  const bad = Object.keys(r.dateErrors);
  const future = r.events.filter((e) => e.at > r.now), past = r.events.filter((e) => e.at <= r.now).reverse();
  const evTable = (list) => `<div class="table-wrap"><table class="t mk-t"><thead><tr><th>${t('Türkiye saati')}</th><th>${t('Ülke')}</th><th>${t('Gösterge')}</th><th class="r">${t('Önceki')}</th><th class="r">${t('Beklenti')}</th><th class="r">${t('Açıklanan')}</th></tr></thead><tbody>${list.map((e) => eventRow(e, r.now)).join('')}</tbody></table></div>`;
  const oecdAt = r.indicators.find((x) => x.id === 'tr_unemp')?.fetchedAt;
  const blsAt = r.indicators.find((x) => x.id === 'us_cpi')?.fetchedAt;
  host.innerHTML = `${bad.length ? `<div class="kt-note">${t('Bazı yayın tarihleri yenilenemedi: {s}', { s: bad.map((x) => x.toUpperCase()).join(', ') })}</div>` : ''}
    ${table('TR')}${table('US')}
    <div class="kt-mini-h" style="margin-top:14px">${t('Yaklaşan açıklamalar')} · ${future.length}</div>${evTable(future)}
    ${past.length ? `<div class="kt-mini-h" style="margin-top:14px">${t('Son iki hafta')} · ${past.length}</div>${evTable(past)}` : ''}
    <div class="dim" style="font-size:11px;margin-top:10px">${t('Beklenti, resmî kurumların anket ve model tahminleridir; haberlerde geçen piyasa beklentisinden farklı olabilir ve gerçekleşmeyebilir. ABD enflasyonu anket değil, Cleveland Fed’in günlük model tahminidir. Türkiye işsizliği için resmî beklenti yayımlanmıyor.')} ${Object.keys(r.expErrors || {}).length ? `⚠ ${t('Bazı beklentiler yenilenemedi: {s}', { s: Object.keys(r.expErrors).map((k) => ({ tcmb: 'TCMB', cleveland: 'Cleveland Fed', philly: 'Philadelphia Fed', nyfed: 'New York Fed' })[k]).join(', ') })}. ` : ''}${t('“Bu ne demek?” açıklamaları genel eğilimi anlatır; piyasa her zaman böyle tepki vermez.')}</div>
    <div class="dim" style="font-size:11px;margin-top:4px">${t('Kaynaklar: TÜİK, TCMB, OECD, BLS, BEA, Fed.')} ${oecdAt ? t('Türkiye işsizlik ve büyüme: TÜİK verisi, OECD Data Explorer üzerinden (CC BY 4.0), {d} tarihinde alındı.', { d: when(oecdAt) }) : ''} ${blsAt ? t('BLS verisi {d} tarihinde alındı.', { d: when(blsAt) }) : ''} BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov. ${t('Beklentiler: TCMB Piyasa Katılımcıları Anketi; Federal Reserve Bank of Cleveland, Philadelphia ve New York.')} © Federal Reserve Bank of New York. Content from the New York Fed subject to the Terms of Use at newyorkfed.org.</div>`;
  // Sayfa açık kaldıkça yenilenir; hangi kaynağa gidileceğine sunucu karar verir
  clearInterval(timer);
  timer = setInterval(() => { if (!isVisible()) { clearInterval(timer); timer = null; } else if (!document.hidden) loadMacro(host, isVisible); }, 15 * 60_000);
}

const root = $('#view-macro');
root.innerHTML = `<div class="pad">${spkTop()}<div class="kt-pagehead" style="margin-bottom:8px"><span>${t('Makro')}</span><span class="dim">${t('Türkiye ve ABD ekonomik verileri · resmî kaynaklardan')}</span></div>
  <div class="card" id="mkBody"></div>${spkEnd()}</div>`;
const isActive = () => root.classList.contains('active'), refresh = () => { if (isActive()) loadMacro($('#mkBody'), isActive); };
on('view:shown', refresh);
on('app:refresh', refresh);
