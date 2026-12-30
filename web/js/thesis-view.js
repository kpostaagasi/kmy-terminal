// Portföy › Tez Kartı: neden aldım, ne olursa fikrim değişir, sonunda ne oldu? Not tutar ve hatırlatır; kural koymaz (/api/theses).
import { api, on, emit, $, $$, esc, num, price, pct, cls, dateTR, toast, modal, confirmBox, selectSymbol } from './core.js';
import { t, tx } from './i18n.js';
import { parseTr } from './trnum.js';
import { notify } from './chat.js';

const RESULT = { dogru: t('Doğru çıktı'), kismen: t('Kısmen doğru'), yanlis: t('Yanlış çıktı') };
const CAUSE = { bilgi: t('Dayandığım bilgi eksik ya da yanlıştı'), olmadi: t('Bilgim doğruydu ama beklediğim olmadı'), zaman: t('Yön doğruydu, zamanı yanlış hesapladım'), uyari: t('Uyarı işaretini gördüm ama beklemeyi seçtim'), surpriz: t('Öngöremeyeceğim bir şey oldu') };
const KIND = { bist: t('BIST hissesi'), abd: t('Yurt dışı'), fon: t('Fon'), altin: t('Altın'), diger: t('Diğer') };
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
  return `<div class="card ${warn.length || x.news?.length ? 'warn' : ''}"><div class="row"><button class="ghost mono" data-sym="${esc(x.symbol)}"><b>${esc(x.symbol)}</b></button><span class="dim" style="font-size:11px">${esc(tx(x.name || ''))}</span><span class="spacer"></span>${open ? '' : `<span class="pill">${RESULT[x.result]}</span>`}</div>
    ${warn.map((w) => `<div>⚠ ${esc(w)}</div>`).join('')}${newsBlock(x)}
    ${part(t('Fikrim'), x.idea)}${part(t('Neye dayanıyor?'), x.evidence)}${part(t('Ne olursa fikrim değişir?'), x.breaks)}${part(t('Neden yanıldım?'), CAUSE[x.cause])}${part(t('Ne öğrendim?'), x.lesson)}
    <div class="dim num" style="font-size:11px;margin-top:8px">${dateTR(x.created)}: ${price(x.entry_price)}${cur} → ${open ? (x.priceTime ? dateTR(x.priceTime) : t('şimdi')) : dateTR(x.closed)}: ${price(x.price)}${cur} <span class="${cls(x.changePct)}">${pct(x.changePct, 1)}</span>${!open && x.bench_pct != null ? ` · ${t('aynı sürede BIST 100: {v}', { v: pct(x.bench_pct, 1) })}` : ''}${x.split_at ? ` · ${t('bölünmeye göre uyarlandı')}` : ''}${open && x.break_price ? ` · ${t('alarm: {v} altı', { v: price(x.break_price) })}` : ''}${open && x.review_date ? ` · ${t('gözden geçir: {d}', { d: dateTR(x.review_date) })}` : ''}</div>
    <div class="row" style="margin-top:8px;flex-wrap:wrap">${open ? `<button class="btn sec" data-ask="${x.id}">${t('Asistana sor: bu fikir nasıl çöker?')}</button><button class="btn sec" data-deep="${x.id}" title="${esc(t('Rapor ve belge indirip okur: daha uzun sürer, daha çok AI kredisi harcar ve indirmeler için izin ister'))}">${t('Ayrıntılı incelet')}</button><button class="btn sec" data-ed="${x.id}">${t('Düzenle')}</button><button class="btn sec" data-end="${x.id}">${t('Sonuçlandır')}</button>` : `<button class="btn sec" data-end="${x.id}">${t('Otopsiyi düzenle')}</button>`}<button class="ghost" data-del="${x.id}">${t('Sil')}</button></div></div>`;
}

/** "Nerede yanılıyorum?": yalnız sayım. Üç sonuçtan önce gösterilmez, ondan az örnekte uyarır. */
function autopsyHtml(a) {
  if (!a?.n) return '';
  const head = `<h3 style="margin-top:0">${t('Nerede yanılıyorum?')}</h3>`;
  if (!a.enough) return `<div class="card" style="margin-top:16px">${head}<div class="dim">${t('En az 3 sonuçlanan tez gerekiyor; şu an {n} var.', { n: a.n })}</div></div>`;
  const L = a.luck, max = Math.max(1, ...a.causes.map((c) => c.n)), li = [];
  if (L.wrongUp) li.push(t('{n} kez fikrin yanlıştı ama fiyat yükseldi: bu şans, yöntemin doğru olduğunu göstermez.', { n: L.wrongUp }));
  if (L.rightDown) li.push(t('{n} kez fikrin doğruydu ama fiyat düştü: fikir ile fiyat aynı şey değil.', { n: L.rightDown }));
  if (a.days.dogru != null && a.days.yanlis != null) li.push(t('Doğru çıkan tezler ortanca {a} gün, yanlış çıkanlar {b} gün sürdü.', { a: num(a.days.dogru, 0), b: num(a.days.yanlis, 0) }));
  if (a.bench) li.push(t('BIST 100 ile kıyaslanabilen {n} hissenin {k} tanesi endeksten iyi gitti.', { n: a.bench.n, k: a.bench.beat }));
  if (a.kinds.length > 1) li.push(a.kinds.map((k) => t('{k}: {n} tezin {d} tanesi doğru', { k: KIND[k.kind], n: k.n, d: k.dogru })).join(' · '));
  return `<div class="card" style="margin-top:16px">${head}
    ${a.causes.length ? `${a.top ? `<p style="margin:0 0 8px">${t('En sık neden: {c}', { c: `<b>${CAUSE[a.top]}</b>` })}</p>` : ''}${a.causes.map((c) => `<div style="margin-top:6px"><div class="row"><span>${CAUSE[c.cause]}</span><span class="spacer"></span><b class="num">${c.n}</b></div><div style="height:6px;border-radius:2px;background:var(--line)"><div style="height:6px;border-radius:2px;width:${(c.n / max) * 100}%;background:var(--accent)"></div></div></div>`).join('')}` : ''}
    ${a.noCause ? `<div class="dim" style="font-size:12px;margin-top:6px">${t('{n} tezde neden yazılmamış; karttaki “Otopsiyi düzenle” ile ekleyebilirsin.', { n: a.noCause })}</div>` : ''}
    ${li.length ? `<ul style="margin:10px 0 0;padding-left:18px;line-height:1.6">${li.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
    ${a.few ? `<div class="dim" style="font-size:12px;margin-top:8px">⚠ ${t('Yalnız {n} sonuç var: bunlar henüz kalıp sayılmaz, tesadüf olabilir.', { n: a.n })}</div>` : ''}
    <div class="row" style="margin-top:10px"><button class="btn sec" id="tzAutopsy">${t('Asistana sor: ortak hatam ne?')}</button></div></div>`;
}
function autopsyPrompt() {
  const cut = (v, n) => { const c = String(v || '—').replace(/\s+/g, ' '); return c.length > n ? `${c.slice(0, n)}…` : c; };
  const l = d.items.filter((x) => x.status !== 'open').slice(0, 12).map((x, i) => `${i + 1}) ${x.symbol}, ${dateTR(x.created)}–${dateTR(x.closed)}, ${RESULT[x.result]}, ${t('fiyat')} ${pct(x.changePct, 1)}${x.bench_pct != null ? ` (BIST 100 ${pct(x.bench_pct, 1)})` : ''}. ${t('Fikrim')}: ${cut(x.idea, 200)} ${t('Neye dayanıyor?')} ${cut(x.evidence, 150)} ${t('Ne olursa fikrim değişir?')} ${cut(x.breaks, 150)}${x.cause ? ` ${t('Neden yanıldım?')} ${CAUSE[x.cause]}.` : ''} ${t('Ne öğrendim?')} ${cut(x.lesson, 150)}`);
  return `${t('Sonuçlanan tezlerimin otopsisini yap. Bir denetçi gibi davran: düşünme biçimimdeki ortak hataları bul, her birini hangi numaralı tezlere dayandırdığını yaz. Tek örneğe kalıp deme; örnek azsa açıkça söyle. Sonunda bir sonraki kartımda kendime soracağım 3 soru öner. Yalnız aşağıdaki kayıtları kullan, araştırma yapma; alım ya da satım önerme.')}\n\n${l.join('\n')}`;
}

function paint() {
  if (!active() || !d) return;
  const open = d.items.filter((x) => x.status === 'open'), done = d.items.filter((x) => x.status !== 'open'), s = d.stats;
  host.innerHTML = `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><button class="btn" id="tzAdd">${t('＋ Yeni tez')}</button>${s.closed ? `<span class="dim">${t('{n} sonuçlanan tez: {a} doğru, {b} kısmen, {c} yanlış', { n: s.closed, a: s.dogru, b: s.kismen, c: s.yanlis })}</span>` : ''}</div>
    ${open.length ? `<div class="grid g2">${open.map(card).join('')}</div>` : `<div class="card empty">${t('Bir varlığı neden aldığını ya da almayı düşündüğünü yaz; sonra dönüp haklı çıkıp çıkmadığına bak. kmy kural koymaz, yalnız not tutar ve istersen hatırlatır.')}</div>`}
    ${done.length ? `<h3 style="margin:16px 0 8px">${t('Sonuçlananlar')}</h3><div class="grid g2">${done.map(card).join('')}</div>` : ''}
    ${autopsyHtml(d.autopsy)}
    <p class="muted" style="margin-top:12px">${t('BIST hissesi kartı, KAP’ta TEZ işaretli yeni haber çıkınca; fon kartı ise izahname, strateji ya da ücret değişikliği ve yatırımcı duyurusu gibi bildirimlerde uyarır. Haberler kelimelere göre ayrılır; önemsizler karışabilir, önemli bir haber de kaçabilir.')} ${t('Altın kartı, fiyat bir haftada %5 ya da daha çok oynarsa ve Fed faizi ya da ABD enflasyonu beklentiden en az 0,1 puan farklı çıkarsa uyarır; fiyat hareketi gün bitince hesaplanır.')}</p>`;
  const get = (id) => d.items.find((x) => x.id === Number(id));
  $('#tzAdd').onclick = () => edit();
  const au = $('#tzAutopsy', host);
  if (au) au.onclick = () => emit('chat:prefill', autopsyPrompt());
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
  const about = (x) => ({ s: x.symbol, i: x.idea, e: x.evidence || '—', b: x.breaks });
  for (const b of $$('[data-ask]', host)) b.onclick = () => emit('chat:prefill', t('{s} için yazdığım tezi eleştir. Fikrim: “{i}” Dayanağım: “{e}” Fikrimi değiştirecek şey: “{b}” Hızlı inceleme yap: yalnız kmy’deki hazır verileri kullan (fiyat, oranlar, mali tablolar, fon verisi, KAP bildirim listesi ve en çok 2 bildirimin metni). Rapor ya da dosya indirme, web’de arama yapma, komut çalıştırma, alt ajan kullanma, hafızaya kaydetme. En çok 250 kelimeyle yaz: dayanağım doğrulanıyor mu, en güçlü 3 karşı argüman (rakam, tarih ve kaynakla), fikrimi değiştirecek şeyi nasıl daha ölçülebilir yazarım. Bakamadığın önemli bir şey varsa bir cümleyle söyle. Alım ya da satım önerme.', about(get(b.dataset.ask))));
  for (const b of $$('[data-deep]', host)) b.onclick = () => emit('chat:prefill', t('{s} için yazdığım tezi eleştir. Fikrim: “{i}” Dayanağım: “{e}” Fikrimi değiştirecek şey: “{b}” En güçlü 3 karşı argümanı güncel verilerle ve kaynağıyla yaz; dayanaklarımdan hangisi doğrulanıyor, hangisi doğrulanmıyor, ayır. Alım ya da satım önerme.', about(get(b.dataset.deep))));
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
  const done = x.status !== 'open', opt = (list, v, none) => `<option value="">${none}</option>${Object.entries(list).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('')}`;
  const m = modal({
    title: done ? t('{x}: otopsi', { x: x.symbol }) : t('{x}: sonuçlandır', { x: x.symbol }),
    body: `<p>${esc(x.idea)}</p>${part(t('Ne olursa fikrim değişir?'), x.breaks)}<form id="tzEnd"><div class="field" style="margin-top:8px"><label>${t('Fikrin doğru çıktı mı?')}</label><select name="result">${opt(RESULT, x.result, t('Seçin…'))}</select></div>
      <div class="field" style="margin-top:8px" data-cause hidden><label>${t('Neden yanıldın? (isteğe bağlı)')}</label><select name="cause">${opt(CAUSE, x.cause, t('Emin değilim'))}</select></div>
      <div class="field" style="margin-top:8px"><label>${t('Ne öğrendim? (isteğe bağlı)')}</label><textarea name="lesson" rows="3" maxlength="2000">${esc(x.lesson || '')}</textarea></div></form><p class="muted">${t('Fiyatın yükselmesi tek başına fikrin doğru olduğunu göstermez: yazdığın neden gerçekleşti mi, ona bak.')}</p>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#tzEnd', m.el), sync = () => { $('[data-cause]', f).hidden = !['kismen', 'yanlis'].includes(f.result.value); };
  f.result.onchange = sync; sync();
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-ok]', m.el).onclick = () => send(`/theses/${x.id}/${done ? 'review' : 'close'}`, { method: done ? 'PUT' : 'POST', body: { result: f.result.value, cause: f.cause.value || null, lesson: f.lesson.value } }, m);
}
