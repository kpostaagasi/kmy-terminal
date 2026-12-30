// Portföy › Sanal portföy: gerçek fiyatla, gerçek para olmadan alım satım. Hesap sunucudadır (/api/paper).
import { stampAt } from './notes.js';
import { api, $, $$, esc, num, price, pct, money, cls, dateTR, toast, modal, confirmBox, selectSymbol } from './core.js';
import { t, tx } from './i18n.js';
import { parseTr } from './trnum.js';

let host = null, active = () => false, d = null;
const qtyFmt = (q) => num(q, Number.isInteger(q) ? 0 : 4);

export async function renderPaper(body, isActive) {
  host = body; active = isActive;
  if (!d) host.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  try { d = await api('/paper'); } catch (e) { d = null; if (active()) host.innerHTML = `<div class="card empty">${esc(tx(e.message))}</div>`; return; }
  paint();
}

function paint() {
  if (!active() || !d) return;
  if (!d.account) {
    host.innerHTML = `<div class="card" style="max-width:640px"><h3>${t('Sanal portföy')}</h3>
      <p>${t('Gerçek para kullanmadan alım satım denersin. Fiyatlar gerçektir; emir gönderilmez ve gerçek portföyünü etkilemez.')}</p>
      <form id="ppStart" class="form-grid"><div class="field"><label>${t('Başlangıç tutarı (TL)')}</label><input name="cash" inputmode="decimal" value="100.000"></div><div class="field"><label>${t('Komisyon (%, kurumunun oranı)')}</label><input name="commission" inputmode="decimal" placeholder="0"></div></form>
      <button class="btn" id="ppGo" style="margin-top:10px">${t('Başlat')}</button></div>`;
    const f = $('#ppStart'), go = async () => {
      const cash = parseTr(f.cash.value), commission = parseTr(f.commission.value);
      if (Number.isNaN(cash) || Number.isNaN(commission)) { toast(t('Geçersiz sayı: {k}', { k: t('Başlangıç tutarı (TL)') }), 'err'); return; }
      try { d = await api('/paper/start', { method: 'POST', body: { cash, commission } }); paint(); } catch (e) { toast(tx(e.message), 'err'); }
    };
    $('#ppGo').onclick = go; f.onsubmit = (e) => { e.preventDefault(); go(); };
    return;
  }
  const box = (l, v, s = '', c = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
  host.innerHTML = `<div class="card warn" style="margin-bottom:12px"><b>${t('SANAL')}</b> ${t('Buradaki para gerçek değil. Gerçek portföyünü, vergi ve risk hesaplarını etkilemez.')}</div>
    <div class="grid g4">${box(t('Toplam değer'), money(d.total), t('başlangıç {v} · {d}', { v: money(d.start), d: dateTR(d.account.started) }))}${box(t('Kâr / zarar'), money(d.pnl), pct(d.pnlPct), cls(d.pnl))}${box(t('Sanal nakit'), money(d.cash))}${box(t('Gerçekleşen K/Z'), money(d.realized), t('temettü {d} · komisyon {c}', { d: money(d.dividends), c: money(d.fees) }), cls(d.realized))}</div>
    <div class="grid g2" style="margin-top:12px"><div class="card"><h3>${t('Varlıklar')}</h3>
      ${d.positions.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Adet')}</th><th class="r">${t('Fiyat')}</th><th class="r">${t('Değer')}</th><th class="r">${t('K/Z')}</th><th></th></tr></thead><tbody>${d.positions.map((p) => `<tr><td><button class="ghost mono" data-sym="${esc(p.symbol)}"><b>${esc(p.symbol)}</b></button></td><td class="r num">${qtyFmt(p.qty)}</td><td class="r num">${p.priced ? `${price(p.price)}${p.currency === 'TRY' ? '' : ` ${esc(p.currency)}`}<div class="dim" style="font-size:11px">${dateTR(p.priceTime)}</div>` : `<span title="${esc(t('Fiyat alınamadı, maliyetiyle gösteriliyor'))}">⚠</span>`}</td><td class="r num">${money(p.value)}<div class="dim" style="font-size:11px">${pct(p.weightPct, 1, false)}</div></td><td class="r num ${cls(p.pnl)}">${money(p.pnl)}<div style="font-size:11px">${pct(p.pnlPct, 1)}</div></td><td class="r"><button class="ghost" data-sell="${esc(p.symbol)}">${t('Sat')}</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${t('Henüz sanal varlığın yok.')}</div>`}
      <button class="btn" id="ppBuy" style="margin-top:8px">${t('＋ Sanal alım')}</button></div>
    <div class="card"><h3>${t('Aynı parayı başka yere koysaydın')}</h3><table class="t"><tbody><tr><td><b>${t('Sanal portföyün')}</b></td><td class="r num ${cls(d.pnlPct)}"><b>${pct(d.pnlPct)}</b></td></tr>${d.bench.map((b) => `<tr><td>${esc(tx(b.label))}</td><td class="r num ${cls(b.pct)}">${pct(b.pct)}</td></tr>`).join('')}</tbody></table>
      <div class="dim" style="font-size:11px;margin-top:6px">${t('Başlattığın günden bugüne. Kısa süreli sonuç, yöntemin iyi olduğunu göstermez.')}</div></div></div>
    <div class="card" style="margin-top:12px"><h3>${t('Sanal işlemler')} · ${d.trades.length}</h3>${d.trades.length ? `<div class="table-wrap" style="max-height:320px;overflow:auto"><table class="t"><tbody>${d.trades.map((x) => `<tr><td class="num">${dateTR(x.date)}</td><td>${x.side === 'BUY' ? t('Alış') : t('Satış')}</td><td class="mono">${esc(x.symbol)}</td><td class="r num">${qtyFmt(x.qty)} × ${price(x.price)}${x.currency === 'TRY' ? '' : ` ${esc(x.currency)}`}</td><td class="r num">${money(x.qty * x.price * x.fx, 'TRY', 2)}</td><td class="dim" style="white-space:normal">${esc(x.note || '')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${t('Henüz işlem yok.')}</div>`}</div>
    <p class="muted" style="margin-top:12px">${t('İşlem, kmy’nin gördüğü son fiyattan yazılır; veri gecikmeli olabilir ve gerçekte aynı fiyattan alamayabilirsin. Borsa kapalıyken son kapanış, fonda son açıklanan fiyat kullanılır; valör beklenmez. Vergi düşülmez; BIST temettüsü %15 stopajla eklenir, yabancı hisse temettüsü eklenmez.')}</p>
    <button class="btn sec" id="ppReset">${t('Sanal portföyü sıfırla')}</button>`;
  $('#ppBuy').onclick = () => openTrade('BUY');
  for (const b of $$('[data-sell]', host)) b.onclick = () => openTrade('SELL', b.dataset.sell);
  for (const b of $$('[data-sym]', host)) b.onclick = () => selectSymbol(b.dataset.sym);
  $('#ppReset').onclick = async () => { if (!await confirmBox(t('Tüm sanal işlemler silinecek. Gerçek portföyün etkilenmez.'), { danger: true, ok: t('Sıfırla') })) return; try { d = await api('/paper/reset', { method: 'POST', body: { confirm: 'SIFIRLA' } }); paint(); } catch (e) { toast(tx(e.message), 'err'); } };
}

function openTrade(side, symbol = '') {
  const held = d.positions.find((p) => p.symbol === symbol);
  const m = modal({
    title: side === 'BUY' ? t('Sanal alım') : t('Sanal satış: {s}', { s: symbol }),
    body: `<form class="form-grid" id="ptForm"><div class="field"><label>${t('Sembol')}</label><input name="symbol" value="${esc(symbol)}" ${symbol ? 'readonly' : ''} placeholder="THYAO, TTE, GRAM" autocapitalize="characters"></div>
      <div class="field"><label>${t('Adet')}</label><input name="qty" inputmode="decimal" value="${held ? String(held.qty).replace('.', ',') : ''}"></div>${side === 'BUY' ? `<div class="field"><label>${t('ya da tutar (TL)')}</label><input name="amount" inputmode="decimal"></div>` : ''}
      <div class="field" style="grid-column:1/-1"><label>${t('Neden? (isteğe bağlı)')}</label><input name="note" maxlength="300"></div></form><div id="ptOut" class="dim" style="margin-top:8px;min-height:38px"></div>`,
    footer: `<button class="btn sec" data-no>${t('Vazgeç')}</button><button class="btn sec" data-calc>${t('Hesapla')}</button><button class="btn" data-ok>${side === 'BUY' ? t('Sanal al') : t('Sanal sat')}</button>`,
  });
  const f = $('#ptForm', m.el);
  const send = async (dry) => {
    const qty = parseTr(f.qty.value), amount = f.amount ? parseTr(f.amount.value) : null;
    if (Number.isNaN(qty) || Number.isNaN(amount)) { toast(t('Geçersiz sayı: {k}', { k: t('Adet') }), 'err'); return; }
    if (qty != null && amount != null) { toast(t('Adet ya da tutardan yalnız birini yaz'), 'err'); return; }
    try {
      const r = await api('/paper/trades', { method: 'POST', body: { symbol: f.symbol.value, side, qty, amount, note: f.note.value, dry } });
      if (!dry) { d = r; m.close(); toast(t('Sanal işlem kaydedildi'), 'ok'); paint(); return; }
      $('#ptOut', m.el).innerHTML = `<b>${esc(r.name || r.symbol)}</b><br>${qtyFmt(r.qty)} × ${price(r.price)}${r.currency === 'TRY' ? '' : ` ${esc(r.currency)} × ${price(r.fx)}`} · ${t('komisyon {c}', { c: money(r.fee, 'TRY', 2) })} · <b>${money(r.total, 'TRY', 2)}</b><br>${t('Fiyat zamanı: {d} · sanal nakit {v}', { d: r.priceTime ? stampAt(r.priceTime) : '—', v: money(r.cash) })}`;
    } catch (e) { $('#ptOut', m.el).innerHTML = `<span class="down">${esc(tx(e.message))}</span>`; }
  };
  $('[data-no]', m.el).onclick = () => m.close(); $('[data-calc]', m.el).onclick = () => send(true); $('[data-ok]', m.el).onclick = () => send(false);
  f.onsubmit = (e) => { e.preventDefault(); send(true); };
}
