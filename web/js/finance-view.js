// Portföy › Finansal Durum (isteğe bağlı): gelir, gider, borç, acil fon ve aylık plan. Hesap sunucudadır (/api/finance).
import { state, api, $, $$, esc, num, money, cls, toast, modal, confirmBox } from './core.js';
import { t, tx, locale } from './i18n.js';
import { parseTr } from './trnum.js';
import { SPK_NOTE } from './notes.js';

export const financeOn = () => state.settings?.financeModule === true;
let host = null, active = () => false, toRebalance = () => {}, data = null;

const KIND = {
  income: { title: t('Gelirler'), add: t('＋ Gelir ekle'), one: t('Gelir'), fields: [['name', t('Ad'), t('ör. Maaş')], ['amount', t('Aylık tutar (TL)')], ['day', t('Ayın günü (isteğe bağlı)')], ['regular', t('Her ay düzenli geliyor'), 'check']] },
  expense: { title: t('Giderler'), add: t('＋ Gider ekle'), one: t('Gider'), fields: [['name', t('Ad'), t('ör. Kira, market, ulaşım')], ['amount', t('Aylık tutar (TL)')], ['day', t('Ayın günü (isteğe bağlı)')]] },
  debt: { title: t('Borçlar'), add: t('＋ Borç ekle'), one: t('Borç'), fields: [['name', t('Ad'), t('ör. Kredi kartı')], ['balance', t('Kalan borç (TL)')], ['rate', t('Aylık faiz (%, vergiler dahil)'), '0'], ['min_payment', t('Aylık asgari ödeme ya da taksit (TL)')], ['day', t('Son ödeme günü (isteğe bağlı)')]] },
};
const show = (v) => (v == null ? '' : String(v).replace('.', ','));

function openItem(kind, row = null) {
  const k = KIND[kind];
  const m = modal({
    title: row ? t('{x}: düzenle', { x: k.one }) : k.add.replace('＋ ', ''),
    body: `<form class="form-grid" id="fnForm">${k.fields.map(([f, l, p]) => (p === 'check'
      ? `<label class="row" style="grid-column:1/-1"><input type="checkbox" name="${f}" ${!row || row[f] ? 'checked' : ''}> ${l}</label>`
      : `<div class="field"><label>${l}</label><input name="${f}" ${f === 'name' ? 'maxlength="80"' : 'inputmode="decimal"'} value="${esc(f === 'name' ? row?.[f] ?? '' : show(row?.[f]))}" placeholder="${esc(p || '')}"></div>`)).join('')}</form>
      ${kind === 'debt' ? `<p class="muted" style="margin-top:8px">${t('Kart ve ek hesapta faize KKDF ve BSMV eklenir; ekstrendeki vergiler dahil oranı yaz. Taksitli ve faizsiz borçta faizi 0 bırak, aylık taksiti gir.')}</p>` : ''}
      <p class="muted" style="margin-top:8px">${t('Kart, hesap ya da kimlik numarası yazma.')}</p>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#fnForm', m.el);
  const save = async () => {
    const body = {};
    for (const [n, l, p] of k.fields) {
      if (p === 'check') { body[n] = f[n].checked; continue; }
      if (n === 'name') { body[n] = f[n].value; continue; }
      const v = parseTr(f[n].value);
      if (Number.isNaN(v)) { toast(t('Geçersiz sayı: {k}', { k: l }), 'err'); return; }
      body[n] = v;
    }
    try { data = await api(`/finance/items/${kind}${row ? `/${row.id}` : ''}`, { method: row ? 'PUT' : 'POST', body }); m.close(); paint(); } catch (e) { toast(tx(e.message), 'err'); }
  };
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-ok]', m.el).onclick = save;
  f.onsubmit = (e) => { e.preventDefault(); save(); };
  f.name.focus?.();
}

function list(kind, rows) {
  const k = KIND[kind];
  const line = (x) => (kind === 'debt'
    ? `<td style="white-space:normal">${esc(x.name)}<div class="dim" style="font-size:11px">${x.rate ? t('aylık faiz %{r}', { r: num(x.rate, 2) }) : t('faizsiz')}${x.min_payment ? ` · ${t('ayda {v}', { v: money(x.min_payment) })}` : ''}${x.day ? ` · ${t('ayın {d}. günü', { d: x.day })}` : ''}</div></td><td class="r num">${money(x.balance)}</td>`
    : `<td style="white-space:normal">${esc(x.name)}<div class="dim" style="font-size:11px">${[x.day ? t('ayın {d}. günü', { d: x.day }) : '', kind === 'income' && !x.regular ? t('düzensiz: plana katılmaz') : ''].filter(Boolean).join(' · ')}</div></td><td class="r num">${money(x.amount)}</td>`);
  return `<div class="card"><h3>${k.title}</h3><table class="t"><tbody>${rows.map((x) => `<tr>${line(x)}<td class="r" style="white-space:nowrap"><button class="ghost" data-ed="${kind}:${x.id}">${t('Düzenle')}</button> <button class="ghost" data-del="${kind}:${x.id}">${t('Sil')}</button></td></tr>`).join('') || `<tr><td class="dim">${t('Henüz kayıt yok')}</td></tr>`}</tbody></table>
    <button class="btn sec" data-add="${kind}" style="margin-top:8px">${k.add}</button></div>`;
}

// Kaçıncı ay → takvim ayı (1 = bu ay)
function monthOf(n) { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + n - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' }); }

function planCard(p, f) {
  if (!p.ready) return `<div class="card"><h3>${t('Aylık plan')}</h3><div class="empty">${t('Planı görmek için en az bir gelir ve bir gider ekle. Market ve ulaşım gibi değişken harcamaları da yaklaşık tutarla gir; yoksa yatırıma ayrılabilir tutar olduğundan yüksek çıkar.')}</div></div>`;
  const row = (l, v, sub = '', strong = false) => `<tr><td>${strong ? '<b>' : ''}${l}${strong ? '</b>' : ''}${sub ? `<div class="dim" style="font-size:11px">${sub}</div>` : ''}</td><td class="r num ${strong ? cls(v) : ''}">${strong ? '<b>' : ''}${money(v)}${strong ? '</b>' : ''}</td></tr>`;
  const extra = p.debtPayments.filter((d) => d.extra > 0);
  const rows = [
    row(t('Düzenli gelir'), p.income), row(t('Giderler'), -p.expenses),
    ...(p.minPayments ? [row(t('Borçların asgari ödemeleri ve taksitleri'), -p.minPayments)] : []),
  ];
  if (p.shortfall) rows.push(row(t('Açık'), -p.shortfall, t('Gelir, gider ve asgari ödemelere yetmiyor.'), true));
  else {
    if (p.extraDebt) rows.push(row(t('1. Faizli borca ek ödeme'), -p.extraDebt, extra.map((d) => `${esc(d.name)}: ${money(d.extra)}`).join(' · ')));
    if (p.emergencyGap) rows.push(row(t('2. Acil fona'), -p.emergency, p.emergency ? '' : t('Sıra faizli borç bitince gelecek.')));
    rows.push(row(t('3. Yatırıma ayrılabilir'), p.invest, p.invest ? '' : t('Önce faizli borç ve acil fon geliyor.'), true));
  }
  const j = p.projection, when = [];
  if (j && !p.shortfall) {
    if (j.interestDebtFree) when.push([t('Faizli borç biter'), monthOf(j.interestDebtFree)]);
    if (j.allDebtFree && j.allDebtFree !== j.interestDebtFree) when.push([t('Tüm borçlar biter'), monthOf(j.allDebtFree)]);
    if (j.emergencyDone) when.push([t('Acil fon dolar'), monthOf(j.emergencyDone)]);
    if (j.investStart) when.push([t('Yatırıma para kalmaya başlar'), monthOf(j.investStart)]);
    if (j.interestDebtFree == null) when.push([t('Faizli borç biter'), t('bu bütçeyle bitmiyor')]);
    if (j.totalInterest) when.push([t('O zamana kadar ödenecek faiz (yaklaşık)'), money(j.totalInterest)]);
  }
  return `<div class="card"><h3>${t('Aylık plan')}</h3><table class="t"><tbody>${rows.join('')}</tbody></table>
      ${p.invest >= 1 ? `<button class="btn" id="fnReb" style="margin-top:10px">${t('Dengeleme’ye aktar')}</button>` : ''}
      ${!f.emergency_target ? `<div class="dim" style="font-size:11px;margin-top:6px">⚠ ${t('Acil fon hedefi girilmedi; tutar acil fon düşülmeden hesaplandı.')}</div>` : ''}
      ${p.irregular ? `<div class="dim" style="font-size:11px;margin-top:6px">${t('Düzensiz gelir ({v}) plana katılmadı.', { v: money(p.irregular) })}</div>` : ''}</div>
    <div class="card"><h3>${t('Böyle giderse')}</h3>${when.length ? `<table class="t"><tbody>${when.map(([l, v]) => `<tr><td>${l}</td><td class="r"><b>${esc(v)}</b></td></tr>`).join('')}</tbody></table>` : `<div class="empty">${p.shortfall ? t('Önce açığın kapanması gerekiyor: gideri azalt ya da gelir ekle.') : t('Borç yok, acil fon tamam.')}</div>`}
      <div class="dim" style="font-size:11px;margin-top:6px">${t('Her ay aynı gelir ve gider varsayılır, yeni borç eklenmez. Bu ay yaptığın ödemeler otomatik düşülmez; borç ve acil fon tutarlarını güncel tut.')}</div></div>`;
}

function paint() {
  if (!active() || !data) return;
  const { plan: p, profile: f } = data;
  const ratio = f.emergency_target ? Math.min(100, (f.emergency_current / f.emergency_target) * 100) : 0;
  host.innerHTML = `<div class="grid g2">${planCard(p, f)}</div>
    <div class="grid g2" style="margin-top:12px">${list('income', data.income)}${list('expense', data.expenses)}${list('debt', data.debts)}
      <div class="card"><h3>${t('Acil fon')}</h3>${f.emergency_target ? `<div class="num">${money(f.emergency_current)} / ${money(f.emergency_target)}</div><div style="height:8px;border-radius:2px;background:var(--line);margin:8px 0"><div style="height:8px;border-radius:2px;width:${ratio}%;background:var(--accent)"></div></div>${p.emergencyMonths != null ? `<div class="dim" style="font-size:11px">${t('Yaklaşık {n} aylık gideri karşılar.', { n: num(p.emergencyMonths, 1) })}</div>` : ''}` : `<div class="dim">${t('Henüz hedef yok. Genelde 3–6 aylık gider önerilir.')}</div>`}
        <form class="row" id="fnEm" style="margin-top:8px;align-items:flex-end"><div class="field" style="width:130px"><label>${t('Şu an (TL)')}</label><input name="cur" inputmode="decimal" value="${esc(show(f.emergency_current || ''))}"></div><div class="field" style="width:130px"><label>${t('Hedef (TL)')}</label><input name="tar" inputmode="decimal" value="${esc(show(f.emergency_target || ''))}"></div><button class="btn sec">${t('Kaydet')}</button></form></div></div>
    <p class="muted" style="margin-top:12px">${t('Bu bilgiler yalnız bu bilgisayarda, kmy’nin veri dosyasında durur. Öncelik sırası genel bir yöntemdir, kişisel mali danışmanlık değildir.')}</p>
    <p class="muted">${t(SPK_NOTE)}</p>`;
  for (const b of $$('[data-add]', host)) b.onclick = () => openItem(b.dataset.add);
  const find = (v) => { const [k, id] = v.split(':'); return [k, { income: data.income, expense: data.expenses, debt: data.debts }[k].find((x) => x.id === Number(id))]; };
  for (const b of $$('[data-ed]', host)) b.onclick = () => openItem(...find(b.dataset.ed));
  for (const b of $$('[data-del]', host)) b.onclick = async () => {
    const [k, x] = find(b.dataset.del);
    if (!await confirmBox(t('“{x}” silinsin mi?', { x: x.name }), { danger: true, ok: t('Sil') })) return;
    try { data = await api(`/finance/items/${k}/${x.id}`, { method: 'DELETE' }); paint(); } catch (e) { toast(tx(e.message), 'err'); }
  };
  $('#fnEm', host).onsubmit = async (e) => {
    e.preventDefault();
    const cur = parseTr(e.target.cur.value), tar = parseTr(e.target.tar.value);
    if (Number.isNaN(cur) || Number.isNaN(tar)) { toast(t('Geçersiz sayı: {k}', { k: t('Acil fon') }), 'err'); return; }
    try { data = await api('/finance/profile', { method: 'PUT', body: { emergency_current: cur, emergency_target: tar } }); toast(t('Kaydedildi'), 'ok'); paint(); } catch (x) { toast(tx(x.message), 'err'); }
  };
  if ($('#fnReb', host)) $('#fnReb', host).onclick = () => toRebalance(p.invest);
}

/** Sekme gövdesini çizer (portfolio-view.js çağırır). */
export async function renderFinance(body, isActive, onRebalance) {
  host = body; active = isActive; toRebalance = onRebalance;
  if (!data) host.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  try { data = await api('/finance'); } catch (e) { data = null; if (active()) host.innerHTML = `<div class="card empty">${esc(tx(e.message))}</div>`; return; }
  paint();
}

/** Portföy › Ayarlar içindeki aç/kapat kartı. */
export const financeSettingsCard = () => `<div class="card"><h3>${t('Finansal Durum (isteğe bağlı)')}</h3>
    <p class="muted">${t('Gelir, gider, borç ve acil fonunu girersin; kmy bu ay yatırıma ne kadar ayırabileceğini hesaplar.')}</p>
    <button class="btn ${financeOn() ? 'sec' : ''}" id="fnToggle">${financeOn() ? t('Finansal Durum’u kapat') : t('Finansal Durum’u aç')}</button></div>`;
export function bindFinanceSettings(done) {
  $('#fnToggle').onclick = () => {
    const on = financeOn();
    const apply = async (path, body) => {
      try { const r = await api(path, { method: 'POST', body }); state.settings = { ...state.settings, financeModule: r.enabled }; data = null; m.close(); done(r.enabled); } catch (e) { toast(tx(e.message), 'err'); }
    };
    const m = modal({
      title: on ? t('Finansal Durum’u kapat') : t('Finansal Durum’u aç'),
      body: on ? `<p>${t('Verilerin kalsın mı? Gizlersen sekme kaybolur, yeniden açınca kayıtların yerinde olur.')}</p>`
        : `<ul><li>${t('Gelir, gider, borç ve acil fon tutarlarını sen girersin; bankana bağlanılmaz.')}</li><li>${t('Kayıtlar yalnız bu bilgisayarda durur, internete gönderilmez.')}</li><li>${t('Aldığın kmy yedeğinde bu kayıtlar da bulunur ve şifreli değildir; yedeği güvenli yerde sakla.')}</li><li>${t('İstediğin zaman kapatabilir ya da tüm kayıtları silebilirsin.')}</li></ul>`,
      footer: on ? `<button class="btn danger" data-wipe>${t('Tüm finansal verileri sil')}</button><button class="btn" data-hide>${t('Gizle, verileri koru')}</button>` : `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-yes>${t('Aç')}</button>`,
    });
    if (!on) { $('[data-no]', m.el).onclick = () => m.close(); $('[data-yes]', m.el).onclick = () => apply('/finance/enable', {}); return; }
    $('[data-hide]', m.el).onclick = () => apply('/finance/disable', {});
    $('[data-wipe]', m.el).onclick = async () => { if (await confirmBox(t('Tüm gelir, gider, borç ve acil fon kayıtları silinecek. Geri alınamaz.'), { danger: true, ok: t('Sil') })) apply('/finance/disable', { wipe: true, confirm: 'SIL' }); };
  };
}
