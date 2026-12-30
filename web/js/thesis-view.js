// Portföy › Tez Kartı: neden aldım, ne olursa fikrim değişir, sonunda ne oldu? Not tutar ve hatırlatır; kural koymaz (/api/theses).
import { api, on, emit, $, $$, esc, num, price, pct, cls, dateTR, toast, modal, confirmBox, selectSymbol } from './core.js';
import { t, tx } from './i18n.js';
import { parseTr } from './trnum.js';
import { notify } from './chat.js';

const RESULT = { dogru: t('Doğru çıktı'), kismen: t('Kısmen doğru'), yanlis: t('Yanlış çıktı') };
const IND = { us_rate: t('Fed politika faizi'), us_cpi: t('ABD enflasyonu (CPI, yıllık)') };
const rateOf = (v) => (Array.isArray(v) ? `%${num(v[0], 2)}–${num(v[1], 2)}` : pct(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2, false));
/** Haber satırı: KAP bildirimi ya da altın kartındaki fiyat hareketi / beklentiden sapma. */
const newsText = (k) => (k.kind === 'price' ? t('Fiyat bir haftada {v} değişti', { v: pct(k.pct, 1) })
  : k.kind === 'macro' ? t('{i} beklentiden {y} çıktı: {a}, beklenti {b}', { i: IND[k.indicator], y: k.surprise > 0 ? t('yüksek') : t('düşük'), a: rateOf(k.actual), b: rateOf(k.expected) }) : k.summary || k.subject);
let host = null, active = () => false, d = null;

export async function renderThesis(body, isActive) {
  host = body; active = isActive;
  if (!d) host.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  try { d = await api('/theses'); } catch (e) { d = null; if (active()) host.innerHTML = `<div class="card empty">${esc(tx(e.message))}</div>`; return; }
  paint();
}
on('ws:thesis.kap', (m) => {
  const h = m?.hits || [];
  if (!h.length) return;
  const x = h[0];
  const body = h.length === 1
    ? `${x.symbol}: ${newsText(x.latest)}${x.count > 1 ? ` (+${x.count - 1})` : ''}. ${t('Fikrin hâlâ geçerli mi?')}`
    : t('Tez kartı olan {n} varlıkta önemli olabilecek gelişme var: {s}', { n: h.length, s: h.map((y) => y.symbol).join(', ') });
  notify(body, [{ label: t('Kartı aç'), run: () => { emit('view', 'portfolio'); emit('pf:go', 'tez'); } }], t('Tez Kartı'));
  if (host && active()) renderThesis(host, active);
});
const newsBlock = (x) => (x.news?.length ? `<div style="margin-top:6px"><b>⚠ ${x.gold ? t('{n} yeni gelişme bu tezi etkileyebilir. Fikrin hâlâ geçerli mi?', { n: x.news.length }) : t('{n} yeni KAP haberi bu tezi etkileyebilir. Fikrin hâlâ geçerli mi?', { n: x.news.length })}</b>
    ${x.news.slice(0, 5).map((k) => `<div style="margin-top:4px">${k.kind ? `<span class="dim num">${dateTR(k.date)}</span> ${esc(newsText(k))}` : `<button class="ghost" style="text-align:left;white-space:normal" data-kap="${k.id}"><span class="dim num">${dateTR(k.date)}</span> ${esc(newsText(k))}</button>`}</div>`).join('')}${x.news.length > 5 ? `<div class="dim">${t('ve {n} haber daha', { n: x.news.length - 5 })}</div>` : ''}
    <div class="row" style="margin-top:6px;flex-wrap:wrap"><button class="btn sec" data-seen="${x.id}">${t('Gördüm')}</button><button class="btn sec" data-effect="${x.id}">${t('Asistana sor: tezimi etkiler mi?')}</button></div></div>` : x.kapError ? `<div class="dim" style="font-size:11px">${x.gold ? t('Fiyat hareketi şu an kontrol edilemedi.') : t('KAP haberleri şu an kontrol edilemedi.')}</div>` : '');
const send = async (path, opt, m) => { try { d = await api(path, opt); m?.close(); paint(); } catch (e) { toast(tx(e.message), 'err'); } };
const part = (l, v) => (v ? `<div style="margin-top:6px"><div class="dim" style="font-size:11px">${l}</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(v)}</div></div>` : '');

function card(x) {
  const open = x.status === 'open', cur = x.currency === 'TRY' ? '' : ` ${x.currency}`;
  const warn = [x.flags.includes('seviye') && t('Fiyat, belirlediğin seviyenin altında ({v}). Fikrin hâlâ geçerli mi?', { v: price(x.break_price) }), x.flags.includes('tarih') && t('Gözden geçirme günü geldi ({d}).', { d: dateTR(x.review_date) })].filter(Boolean);
  return `<div class="card ${warn.length || x.news?.length ? 'warn' : ''}"><div class="row"><button class="ghost mono" data-sym="${esc(x.symbol)}"><b>${esc(x.symbol)}</b></button><span class="dim" style="font-size:11px">${esc(x.name || '')}</span><span class="spacer"></span>${open ? '' : `<span class="pill">${RESULT[x.result]}</span>`}</div>
    ${warn.map((w) => `<div>⚠ ${esc(w)}</div>`).join('')}${newsBlock(x)}
    ${part(t('Fikrim'), x.idea)}${part(t('Neye dayanıyor?'), x.evidence)}${part(t('Ne olursa fikrim değişir?'), x.breaks)}${part(t('Ne öğrendim?'), x.lesson)}
    <div class="dim num" style="font-size:11px;margin-top:8px">${dateTR(x.created)}: ${price(x.entry_price)}${cur} → ${open ? (x.priceTime ? dateTR(x.priceTime) : t('şimdi')) : dateTR(x.closed)}: ${price(x.price)}${cur} <span class="${cls(x.changePct)}">${pct(x.changePct, 1)}</span>${open && x.break_price ? ` · ${t('alarm: {v} altı', { v: price(x.break_price) })}` : ''}${open && x.review_date ? ` · ${t('gözden geçir: {d}', { d: dateTR(x.review_date) })}` : ''}</div>
    <div class="row" style="margin-top:8px;flex-wrap:wrap">${open ? `<button class="btn sec" data-ask="${x.id}">${t('Asistana sor: bu fikir nasıl çöker?')}</button><button class="btn sec" data-ed="${x.id}">${t('Düzenle')}</button><button class="btn sec" data-end="${x.id}">${t('Sonuçlandır')}</button>` : ''}<button class="ghost" data-del="${x.id}">${t('Sil')}</button></div></div>`;
}

function paint() {
  if (!active() || !d) return;
  const open = d.items.filter((x) => x.status === 'open'), done = d.items.filter((x) => x.status !== 'open'), s = d.stats;
  host.innerHTML = `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><button class="btn" id="tzAdd">${t('＋ Yeni tez')}</button>${s.closed ? `<span class="dim">${t('{n} sonuçlanan tez: {a} doğru, {b} kısmen, {c} yanlış', { n: s.closed, a: s.dogru, b: s.kismen, c: s.yanlis })}</span>` : ''}</div>
    ${open.length ? `<div class="grid g2">${open.map(card).join('')}</div>` : `<div class="card empty">${t('Bir varlığı neden aldığını ya da almayı düşündüğünü yaz; sonra dönüp haklı çıkıp çıkmadığına bak. kmy kural koymaz, yalnız not tutar ve istersen hatırlatır.')}</div>`}
    ${done.length ? `<h3 style="margin:16px 0 8px">${t('Sonuçlananlar')}</h3><div class="grid g2">${done.map(card).join('')}</div>` : ''}
    <p class="muted" style="margin-top:12px">${t('BIST hissesi kartı, KAP’ta TEZ işaretli yeni haber çıkınca; fon kartı ise izahname, strateji ya da ücret değişikliği ve yatırımcı duyurusu gibi bildirimlerde uyarır. Haberler kelimelere göre ayrılır; önemsizler karışabilir, önemli bir haber de kaçabilir.')} ${t('Altın kartı, fiyat bir haftada %5 ya da daha çok oynarsa ve Fed faizi ya da ABD enflasyonu beklentiden en az 0,1 puan farklı çıkarsa uyarır; fiyat hareketi gün bitince hesaplanır.')}</p>`;
  const get = (id) => d.items.find((x) => x.id === Number(id));
  $('#tzAdd').onclick = () => edit();
  for (const b of $$('[data-sym]', host)) b.onclick = () => selectSymbol(b.dataset.sym);
  for (const b of $$('[data-ed]', host)) b.onclick = () => edit(get(b.dataset.ed));
  for (const b of $$('[data-end]', host)) b.onclick = () => finish(get(b.dataset.end));
  for (const b of $$('[data-del]', host)) b.onclick = async () => { if (await confirmBox(t('“{x}” silinsin mi?', { x: get(b.dataset.del).symbol }), { danger: true, ok: t('Sil') })) send(`/theses/${b.dataset.del}`, { method: 'DELETE' }); };
  for (const b of $$('[data-kap]', host)) b.onclick = () => emit('kap:open', Number(b.dataset.kap));
  for (const b of $$('[data-seen]', host)) b.onclick = () => send(`/theses/${b.dataset.seen}/seen`, { method: 'POST', body: { upTo: get(b.dataset.seen).news[0].id } });
  for (const b of $$('[data-effect]', host)) b.onclick = () => {
    const x = get(b.dataset.effect);
    if (x.gold) { emit('chat:prefill', t('{s} tezim: “{i}” Fikrimi değiştirecek şey: “{b}” Şu gelişmeler bu tezi etkiler mi: {n}? Her biri için destekliyor, zayıflatıyor ya da ilgisiz de; nedenini güncel verilerle ve kaynağıyla kısaca yaz. Alım ya da satım önerme.', { s: x.symbol, i: x.idea, b: x.breaks, n: x.news.slice(0, 5).map((k) => `${dateTR(k.date)} ${newsText(k)}`).join('; ') })); return; }
    emit('chat:prefill', t('{s} tezim: “{i}” Fikrimi değiştirecek şey: “{b}” Şu KAP bildirimleri bu tezi etkiler mi (id: {ids})? İçeriklerini get_kap_detail ile oku; her biri için destekliyor, zayıflatıyor ya da ilgisiz de ve nedenini kısaca yaz. Alım ya da satım önerme.', { s: x.symbol, i: x.idea, b: x.breaks, ids: x.news.slice(0, 5).map((k) => k.id).join(', ') }));
  };
  for (const b of $$('[data-ask]', host)) b.onclick = () => {
    const x = get(b.dataset.ask);
    emit('chat:prefill', t('{s} için yazdığım tezi eleştir. Fikrim: “{i}” Dayanağım: “{e}” Fikrimi değiştirecek şey: “{b}” En güçlü 3 karşı argümanı güncel verilerle ve kaynağıyla yaz; dayanaklarımdan hangisi doğrulanıyor, hangisi doğrulanmıyor, ayır. Alım ya da satım önerme.', { s: x.symbol, i: x.idea, e: x.evidence || '—', b: x.breaks }));
  };
}

function edit(x = null) {
  const area = (n, l, v, ph) => `<div class="field" style="grid-column:1/-1"><label>${l}</label><textarea name="${n}" rows="2" maxlength="${n === 'idea' ? 1000 : 2000}" placeholder="${esc(ph)}">${esc(v || '')}</textarea></div>`;
  const m = modal({
    title: x ? t('{x}: düzenle', { x: x.symbol }) : t('Yeni tez'),
    body: `<form class="form-grid" id="tzForm">${x ? '' : `<div class="field" style="grid-column:1/-1"><label>${t('Sembol')}</label><input name="symbol" placeholder="THYAO, TTE, GRAM" autocapitalize="characters"></div>`}
      ${area('idea', t('Fikrim'), x?.idea, t('ör. Yolcu sayısı arttığı için gelirleri büyüyecek'))}${area('evidence', t('Neye dayanıyor? (isteğe bağlı)'), x?.evidence, t('ör. Son 3 bilanço, KAP bildirimi'))}${area('breaks', t('Ne olursa fikrim değişir?'), x?.breaks, t('ör. İki çeyrek üst üste gelir düşerse'))}
      <div class="field"><label>${t('Fiyat şunun altına inerse hatırlat (isteğe bağlı)')}</label><input name="break_price" inputmode="decimal" value="${x?.break_price != null ? String(x.break_price).replace('.', ',') : ''}"></div><div class="field"><label>${t('Gözden geçirme günü (isteğe bağlı)')}</label><input type="date" name="review_date" value="${esc(x?.review_date || '')}"></div></form>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#tzForm', m.el);
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-ok]', m.el).onclick = () => {
    const break_price = parseTr(f.break_price.value);
    if (Number.isNaN(break_price)) { toast(t('Geçersiz sayı: {k}', { k: t('Fiyat') }), 'err'); return; }
    send(x ? `/theses/${x.id}` : '/theses', { method: x ? 'PUT' : 'POST', body: { symbol: f.symbol?.value, idea: f.idea.value, evidence: f.evidence.value, breaks: f.breaks.value, break_price, review_date: f.review_date.value || null } }, m);
  };
}

function finish(x) {
  const m = modal({
    title: t('{x}: sonuçlandır', { x: x.symbol }),
    body: `<p>${esc(x.idea)}</p><form id="tzEnd"><div class="field"><label>${t('Fikrin doğru çıktı mı?')}</label><select name="result"><option value="">${t('Seçin…')}</option>${Object.entries(RESULT).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="field" style="margin-top:8px"><label>${t('Ne öğrendim? (isteğe bağlı)')}</label><textarea name="lesson" rows="3" maxlength="2000"></textarea></div></form><p class="muted">${t('Fiyatın yükselmesi tek başına fikrin doğru olduğunu göstermez: yazdığın neden gerçekleşti mi, ona bak.')}</p>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#tzEnd', m.el);
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-ok]', m.el).onclick = () => send(`/theses/${x.id}/close`, { method: 'POST', body: { result: f.result.value, lesson: f.lesson.value } }, m);
}
