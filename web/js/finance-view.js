// Finansal Durum sekmesi: harcamalar, kategori bütçeleri, ekstre onayı; gelir, gider, borç, acil fon ve aylık plan.
// Hesap sunucudadır (/api/finance). Sekme Ayarlar › Görünüm'den gizlenir.
import { state, on, emit, api, $, $$, esc, num, money, cls, dateTR, today, toast, modal, confirmBox } from './core.js';
import { setExtraCash } from './rebalance-view.js';
import { t, tx, locale } from './i18n.js';
import { parseTr } from './trnum.js';
import { spkTop, spkEnd } from './notes.js';

export const financeOn = () => state.settings?.financeModule === true;
const root = $('#view-finance');
root.innerHTML = '<div class="pad" id="fnBody"></div>';
const host = $('#fnBody');
const active = () => root.classList.contains('active');
const toRebalance = (v) => { setExtraCash(v); emit('view', 'portfolio'); emit('pf:go', 'dengeleme'); };
let data = null, month = null, openBatch = null;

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
    try { await api(`/finance/items/${kind}${row ? `/${row.id}` : ''}`, { method: row ? 'PUT' : 'POST', body }); m.close(); load(); } catch (e) { toast(tx(e.message), 'err'); }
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
    let no = 0; // borç ya da acil fon satırı yoksa numara atlamasın
    if (p.extraDebt) rows.push(row(`${++no}. ${t('Faizli borca ek ödeme')}`, -p.extraDebt, extra.map((d) => `${esc(d.name)}: ${money(d.extra)}`).join(' · ')));
    if (p.emergencyGap) rows.push(row(`${++no}. ${t('Acil fona')}`, -p.emergency, p.emergency ? '' : t('Sıra faizli borç bitince gelecek.')));
    rows.push(row(`${++no}. ${t('Yatırıma ayrılabilir')}`, p.invest, p.invest ? '' : t('Önce faizli borç ve acil fon geliyor.'), true));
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

// ── Harcamalar ve bütçeler ──
const catName = (c) => t(data.categories[c] || c);
const KIND_NAME = { transfer: t('Harcama değil (aktarım / borç ödemesi)'), income: t('Gelen para'), refund: t('İade') };
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const catSelect = (i) => `<select data-cat="${i.id}" aria-label="${esc(t('Kategori'))}" style="width:132px">${Object.keys(data.categories).map((c) => `<option value="${c}" ${['expense', 'refund'].includes(i.kind) && i.category === c ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}<option disabled>──</option>${Object.entries(KIND_NAME).map(([k, l]) => `<option value="${k}" ${i.kind === k && k !== 'refund' ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const itemRows = (items) => items.map((i) => `<tr><td style="white-space:normal;overflow-wrap:anywhere">${esc(i.description)}<div class="dim num" style="font-size:11px">${dateTR(i.date)}${i.kind === 'refund' ? ` · ${t('İade')}` : ''}</div></td><td>${catSelect(i)}</td><td class="r num ${i.kind === 'refund' ? 'up' : i.kind === 'expense' ? '' : 'dim'}">${i.kind === 'refund' ? '−' : ''}${money(i.amount, 'TRY', 2)}</td><td class="r"><button class="ghost" data-sdel="${i.id}" aria-label="${esc(t('Sil'))}">✕</button></td></tr>`).join('');

function batchCard(b) {
  const open = openBatch === b.id, unsure = b.items.filter((i) => i.kind === 'expense' && i.category === 'diger').length;
  return `<div class="card warn" style="margin-bottom:12px"><h3>${t('Onay bekleyen ekstre')}: ${esc(b.name)}</h3>
    <div>${t('{n} hareket · bütçeye girecek toplam {v}', { n: b.items.length, v: money(b.total, 'TRY', 2) })}</div>
    ${b.mismatch ? `<div class="down">⚠ ${t('Ekstrede yazan toplamla {v} fark var. Eksik ya da yanlış satır olabilir, kontrol et.', { v: money(b.mismatch, 'TRY', 2) })}</div>` : b.stated ? `<div class="up">✓ ${t('Ekstrede yazan toplamla uyuşuyor.')}</div>` : ''}
    ${unsure ? `<div>${t('{n} harcamanın kategorisi bulunamadı, “Diğer” yazıldı. Bir kez düzeltirsen o yer hatırlanır.', { n: unsure })}</div>` : ''}
    ${b.duplicates ? `<div class="dim">${t('{n} hareket daha önce eklendiği için atlandı.', { n: b.duplicates })}</div>` : ''}
    ${b.skipped ? `<div class="dim">${t('{n} satır okunamadı ya da hareket değildi.', { n: b.skipped })}</div>` : ''}
    <div class="row" style="margin-top:8px"><button class="btn" data-ok="${b.id}">${t('Onayla')}</button><button class="btn sec" data-look="${b.id}">${open ? t('Listeyi kapat') : t('Listeyi gör ve düzelt')}</button><button class="btn sec" data-no="${b.id}">${t('Vazgeç, sil')}</button></div>
    ${open ? `<div class="table-wrap" style="margin-top:8px;max-height:420px;overflow:auto"><table class="t"><tbody>${itemRows(b.items)}</tbody></table></div>` : ''}</div>`;
}

function spendingCards() {
  const s = data.spending;
  const line = (c) => {
    const p = c.budget ? (c.spent / c.budget) * 100 : 0, left = c.budget == null ? null : c.budget - c.spent;
    return `<tr><td>${esc(catName(c.category))}${c.budget != null ? `<div style="height:6px;border-radius:2px;background:var(--line);margin-top:4px"><div style="height:6px;border-radius:2px;width:${Math.max(0, Math.min(100, p))}%;background:var(--${left < 0 ? 'down' : 'accent'})"></div></div>` : ''}</td>
      <td class="r num">${money(c.spent)}</td><td class="r num">${c.budget == null ? '<span class="dim">—</span>' : money(c.budget)}</td><td class="r num ${left < 0 ? 'down' : ''}">${left == null ? '<span class="dim">—</span>' : left < 0 ? t('{v} aşıldı', { v: money(-left) }) : money(left)}</td></tr>`;
  };
  return `<div class="card"><h3>${t('Harcamalar ve bütçe')}</h3>
      <div class="row" style="flex-wrap:wrap"><select id="fnMonth" aria-label="${esc(t('Ay'))}">${s.months.map((m) => `<option value="${m}" ${m === s.month ? 'selected' : ''}>${esc(monthName(m))}</option>`).join('')}</select>
        <span class="num"><b>${money(s.total)}</b>${s.budget ? ` / ${money(s.budget)}` : ''}</span><span class="spacer"></span></div>
      ${s.byCategory.length ? `<table class="t" style="margin-top:8px"><thead><tr><th>${t('Kategori')}</th><th class="r">${t('Harcanan')}</th><th class="r">${t('Bütçe')}</th><th class="r">${t('Kalan')}</th></tr></thead><tbody>${s.byCategory.map(line).join('')}</tbody></table>` : `<div class="empty">${t('Bu ay için harcama ya da bütçe yok.')}</div>`}
      <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn" id="fnUp">${t('Ekstre yükle')}</button><button class="btn sec" id="fnAdd">${t('＋ Harcama ekle')}</button><button class="btn sec" id="fnBud">${t('Bütçeleri ayarla')}</button></div></div>
    <div class="card"><h3>${t('Hareketler')} · ${s.items.length}</h3>${s.items.length ? `<div class="table-wrap" style="max-height:380px;overflow:auto"><table class="t"><tbody>${itemRows(s.items)}</tbody></table></div>` : `<div class="empty">${t('Ekstreni sağdaki asistan sohbetine ekleyip “harcamalarımı Finansal Durum’a yükle” diyebilirsin.')}</div>`}</div>`;
}

function openUpload() {
  const m = modal({
    title: t('Ekstre yükle'),
    body: `<div class="field"><label>${t('Ekstre türü')}</label><select id="fuType"><option value="card">${t('Kredi kartı ekstresi')}</option><option value="account">${t('Banka hesap hareketleri')}</option></select></div>
      <ul style="margin-top:10px"><li>${t('<b>Excel (XLS, XLSX) ya da CSV:</b> bu bilgisayarda okunur, yapay zekâ kullanılmaz.')}</li><li>${t('<b>PDF ya da fotoğraf:</b> sohbete eklenir ve asistan okur. Dosyanın içeriği kullandığın yapay zekâ sağlayıcısına gider ve asistan kredisi harcar.')}</li><li>${t('Hareketler önce onayına gelir; onaylamadan bütçeye girmez.')}</li></ul>
      <input type="file" id="fuFile" hidden accept=".csv,.txt,.xls,.xlsx,.pdf,image/*">`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-pick>${t('Dosya seç')}</button>`,
  });
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-pick]', m.el).onclick = () => $('#fuFile', m.el).click();
  $('#fuFile', m.el).onchange = async (e) => {
    const f = e.target.files[0], type = $('#fuType', m.el).value;
    if (!f) return;
    m.close();
    if (!/\.(csv|txt|xlsx?)$/i.test(f.name)) {
      emit('chat:attach', { files: [f], text: type === 'card' ? t('Bu kredi kartı ekstresindeki harcamalarımı Finansal Durum’a yükle.') : t('Bu hesap hareketlerindeki harcamalarımı Finansal Durum’a yükle.') });
      return;
    }
    try {
      const u = await api(`/chat/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, raw: true });
      const r = await api('/finance/import', { method: 'POST', body: { path: u.path, type } });
      toast(r.added ? t('{n} hareket onayını bekliyor', { n: r.added }) : t('Bu ekstredeki hareketlerin hepsi zaten kayıtlı'), 'ok');
      load();
    } catch (x) { toast(tx(x.message), 'err', 8000); }
  };
}

function openSpend() {
  const m = modal({
    title: t('Harcama ekle'),
    body: `<form class="form-grid" id="fsForm"><div class="field"><label>${t('Tarih')}</label><input type="date" name="date" value="${today()}"></div><div class="field"><label>${t('Nerede / ne için')}</label><input name="description" maxlength="80"></div><div class="field"><label>${t('Tutar (TL)')}</label><input name="amount" inputmode="decimal"></div><div class="field"><label>${t('Kategori')}</label><select name="category"><option value="">${t('Otomatik')}</option>${Object.keys(data.categories).map((c) => `<option value="${c}">${esc(catName(c))}</option>`).join('')}</select></div></form>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#fsForm', m.el);
  const save = async () => {
    const amount = parseTr(f.amount.value);
    if (!(amount > 0)) { toast(t('Geçersiz sayı: {k}', { k: t('Tutar (TL)') }), 'err'); return; }
    try { data = await api('/finance/spending', { method: 'POST', body: { date: f.date.value, description: f.description.value, amount, category: f.category.value || null } }); month = data.spending.month; m.close(); paint(); } catch (e) { toast(tx(e.message), 'err'); }
  };
  $('[data-no]', m.el).onclick = () => m.close(); $('[data-ok]', m.el).onclick = save;
  f.onsubmit = (e) => { e.preventDefault(); save(); };
}

function openBudgets() {
  const cur = Object.fromEntries(data.spending.byCategory.map((c) => [c.category, c]));
  const m = modal({
    title: t('Aylık bütçeler'),
    body: `<p class="muted">${t('Her ay için geçerlidir. Boş bıraktığın kategoriye sınır konmaz.')}</p><form class="form-grid" id="fbForm">${Object.keys(data.categories).map((c) => `<div class="field"><label>${esc(catName(c))}</label><input name="${c}" inputmode="decimal" value="${esc(show(cur[c]?.budget))}" placeholder="—"></div>`).join('')}</form>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn" data-ok>${t('Kaydet')}</button>`,
  });
  const f = $('#fbForm', m.el);
  const save = async () => {
    const vals = {};
    for (const c of Object.keys(data.categories)) { const v = parseTr(f.elements[c].value); if (Number.isNaN(v) || v < 0) { toast(t('Geçersiz sayı: {k}', { k: catName(c) }), 'err'); return; } vals[c] = v || 0; }
    try { for (const [c, v] of Object.entries(vals)) if (v !== (cur[c]?.budget || 0)) await api(`/finance/budgets/${c}`, { method: 'PUT', body: { amount: v } }); m.close(); load(); } catch (e) { toast(tx(e.message), 'err'); }
  };
  $('[data-no]', m.el).onclick = () => m.close(); $('[data-ok]', m.el).onclick = save;
  f.onsubmit = (e) => { e.preventDefault(); save(); };
}

function bindSpending() {
  const q = `?month=${data.spending.month}`;
  const act = async (path, opt, after) => { try { data = await api(path, opt); after?.(); paint(); } catch (e) { toast(tx(e.message), 'err'); load(); } };
  $('#fnMonth').onchange = (e) => { month = e.target.value; load(); };
  $('#fnUp').onclick = openUpload; $('#fnAdd').onclick = openSpend; $('#fnBud').onclick = openBudgets;
  for (const x of $$('[data-cat]', host)) x.onchange = () => act(`/finance/spending/${x.dataset.cat}${q}`, { method: 'PUT', body: { set: x.value } });
  for (const b of $$('[data-sdel]', host)) b.onclick = async () => { if (await confirmBox(t('Bu hareket silinsin mi?'), { danger: true, ok: t('Sil') })) act(`/finance/spending/${b.dataset.sdel}${q}`, { method: 'DELETE' }); };
  for (const b of $$('[data-look]', host)) b.onclick = () => { openBatch = openBatch === Number(b.dataset.look) ? null : Number(b.dataset.look); paint(); };
  for (const b of $$('.warn [data-ok]', host)) b.onclick = () => act(`/finance/batches/${b.dataset.ok}/approve`, { method: 'POST', body: {} }, () => { month = data.spending.month; toast(t('Harcamalar bütçeye eklendi'), 'ok'); });
  for (const b of $$('.warn [data-no]', host)) b.onclick = async () => { if (await confirmBox(t('Bu ekstreden gelen kayıtlar silinsin mi?'), { danger: true, ok: t('Sil') })) act(`/finance/batches/${b.dataset.no}`, { method: 'DELETE' }); };
}

function paint() {
  if (!active() || !data) return;
  const { plan: p, profile: f } = data;
  const ratio = f.emergency_target ? Math.min(100, (f.emergency_current / f.emergency_target) * 100) : 0;
  const scroll = root.scrollTop;
  host.innerHTML = `${spkTop()}${data.batches.map(batchCard).join('')}<div class="grid g2">${spendingCards()}</div>
    <div class="grid g2" style="margin-top:12px">${planCard(p, f)}</div>
    <div class="grid g2" style="margin-top:12px">${list('income', data.income)}${list('expense', data.expenses)}${list('debt', data.debts)}
      <div class="card"><h3>${t('Acil fon')}</h3>${f.emergency_target ? `<div class="num">${money(f.emergency_current)} / ${money(f.emergency_target)}</div><div style="height:8px;border-radius:2px;background:var(--line);margin:8px 0"><div style="height:8px;border-radius:2px;width:${ratio}%;background:var(--accent)"></div></div>${p.emergencyMonths != null ? `<div class="dim" style="font-size:11px">${t('Yaklaşık {n} aylık gideri karşılar.', { n: num(p.emergencyMonths, 1) })}</div>` : ''}` : `<div class="dim">${t('Henüz hedef yok. Genelde 3–6 aylık gider önerilir.')}</div>`}
        <form class="row" id="fnEm" style="margin-top:8px;align-items:flex-end"><div class="field" style="width:130px"><label>${t('Şu an (TL)')}</label><input name="cur" inputmode="decimal" value="${esc(show(f.emergency_current || ''))}"></div><div class="field" style="width:130px"><label>${t('Hedef (TL)')}</label><input name="tar" inputmode="decimal" value="${esc(show(f.emergency_target || ''))}"></div><button class="btn sec">${t('Kaydet')}</button></form></div></div>
    <p class="muted" style="margin-top:12px">${t('Kayıtlar bu bilgisayarda, kmy’nin veri dosyasında durur; aldığın kmy yedeğine de şifresiz girer. Öncelik sırası genel bir yöntemdir, kişisel mali danışmanlık değildir.')}</p>${spkEnd()}`;
  root.scrollTop = scroll;
  bindSpending();
  for (const b of $$('[data-add]', host)) b.onclick = () => openItem(b.dataset.add);
  const find = (v) => { const [k, id] = v.split(':'); return [k, { income: data.income, expense: data.expenses, debt: data.debts }[k].find((x) => x.id === Number(id))]; };
  for (const b of $$('[data-ed]', host)) b.onclick = () => openItem(...find(b.dataset.ed));
  for (const b of $$('[data-del]', host)) b.onclick = async () => {
    const [k, x] = find(b.dataset.del);
    if (!await confirmBox(t('“{x}” silinsin mi?', { x: x.name }), { danger: true, ok: t('Sil') })) return;
    try { await api(`/finance/items/${k}/${x.id}`, { method: 'DELETE' }); load(); } catch (e) { toast(tx(e.message), 'err'); }
  };
  $('#fnEm', host).onsubmit = async (e) => {
    e.preventDefault();
    const cur = parseTr(e.target.cur.value), tar = parseTr(e.target.tar.value);
    if (Number.isNaN(cur) || Number.isNaN(tar)) { toast(t('Geçersiz sayı: {k}', { k: t('Acil fon') }), 'err'); return; }
    try { await api('/finance/profile', { method: 'PUT', body: { emergency_current: cur, emergency_target: tar } }); toast(t('Kaydedildi'), 'ok'); load(); } catch (x) { toast(tx(x.message), 'err'); }
  };
  if ($('#fnReb', host)) $('#fnReb', host).onclick = () => toRebalance(p.invest);
}

async function load() {
  if (!active() || !financeOn()) return;
  if (!data) host.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  try { data = await api(`/finance${month ? `?month=${month}` : ''}`); } catch (e) { data = null; if (active()) host.innerHTML = `<div class="card empty">${esc(tx(e.message))}</div>`; return; }
  paint();
}
on('view:shown', (v) => { if (v === 'finance') load(); });
on('app:refresh', load);
on('settings', () => { if (active()) load(); });
on('ws:finance.changed', () => { toast(t('Ekstre Finansal Durum sekmesinde onayını bekliyor'), 'ok', 7000); load(); });

/** Ayarlar › Görünüm: sekmeyi gizler (veriler kalır) ya da tüm finansal verileri siler. done(açık mı) */
export async function setFinance(show, done) {
  const apply = async (path, body) => { try { const r = await api(path, { method: 'POST', body }); data = null; month = null; done(r.enabled); } catch (e) { toast(tx(e.message), 'err'); done(!show); } };
  if (show) { apply('/finance/enable', {}); return; }
  const m = modal({
    title: t('Finansal Durum’u gizle'), onClose: () => done(true),
    body: `<p>${t('Verilerin kalsın mı? Gizlersen sekme kaybolur, yeniden açınca kayıtların yerinde olur.')}</p>`,
    footer: `<button class="btn danger" data-wipe>${t('Tüm finansal verileri sil')}</button><button class="btn" data-hide>${t('Gizle, verileri koru')}</button>`,
  });
  $('[data-hide]', m.el).onclick = () => { m.close(true); apply('/finance/disable', {}); };
  $('[data-wipe]', m.el).onclick = async () => { if (await confirmBox(t('Tüm gelir, gider, borç, bütçe, harcama ve acil fon kayıtları silinecek. Geri alınamaz.'), { danger: true, ok: t('Sil') })) { m.close(true); apply('/finance/disable', { wipe: true, confirm: 'SIL' }); } };
}
