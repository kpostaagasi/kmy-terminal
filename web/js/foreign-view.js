// Portföy › Varlıklar: yurt dışı hisse ve ETF'lerin kendi para birimiyle K/Z'si ve TL etkisi (server/abd.js).
import { esc, num, pct, money, cls } from './core.js';
import { t, tx } from './i18n.js';

export function foreignHtml(f) {
  if (!f?.groups?.length) return '';
  const s = f.usMarket, m2 = (v, c) => money(v, c, 2), sg = (v, c) => `<span class="${cls(v)}">${m2(v, c)}</span>`;
  return f.groups.map((g) => {
    const c = g.currency, usd = c === 'USD';
    const cells = (x) => `<td class="r num">${m2(x.cost, c)}</td><td class="r num">${m2(x.value, c)}</td><td class="r num">${sg(x.pnl, c)}<div class="${cls(x.pnl)}" style="font-size:11px">${pct(x.pnlPct, 1)}</div></td>
      <td class="r num">${x.pnlTRY == null ? '—' : `<span class="${cls(x.pnlTRY)}">${money(x.pnlTRY)}</span>`}${x.pnlFx != null ? `<div class="dim" style="font-size:11px">${t('fiyat {p} · kur {f}', { p: money(x.pnlPrice), f: money(x.pnlFx) })}</div>` : ''}</td>
      <td class="r num">${x.realized ? sg(x.realized, c) : '—'}</td><td class="r num">${x.dividends ? m2(x.dividends, c) : '—'}</td>`;
    return `<div class="card" style="margin-top:12px"><h3>${usd ? t('Yurt dışı hisse ve ETF (dolar bazında)') : t('Yurt dışı hisse ve ETF ({c})', { c: esc(c) })}</h3>
      ${usd ? `<div class="dim" style="font-size:12px;margin-bottom:6px">${t('ABD borsası: {l} · seans {a}–{b} (Türkiye saati)', { l: `<b>${esc(tx(s.label))}</b>`, a: s.from, b: s.to })}${s.half ? ` · ${t('bugün erken kapanıyor')}` : ''}</div>` : ''}
      <div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Maliyet')}</th><th class="r">${t('Değer')}</th><th class="r">${t('K/Z ({c})', { c: esc(c) })}</th><th class="r">${t('K/Z ₺')}</th><th class="r">${t('Satıştan K/Z')}</th><th class="r">${t('Net temettü')}</th></tr></thead>
      <tbody>${g.rows.map((x) => `<tr><td><b class="mono">${esc(x.symbol)}</b> <span class="pill">${x.asset_type === 'etf' ? 'ETF' : t('Hisse')}</span><div class="dim" style="font-size:11px">${esc(x.name || '')} · ${num(x.qty, x.qty % 1 ? 4 : 0)} ${t('adet')}</div></td>${cells(x)}</tr>`).join('')}</tbody>
      <tfoot><tr><td><b>${t('Toplam')}</b></td>${cells(g)}</tr></tfoot></table></div>
      <div class="dim" style="font-size:12px;margin-top:6px">${t('TL kâr/zarar iki parçadır: fiyat etkisi hissenin kendi hareketi, kur etkisi dövizin TL karşısındaki değişimi. Toplam satırındaki satış ve temettü, elinde kalmayan hisseleri de içerir.')} ${t('Yurt dışı kazancın vergisi burada hesaplanmaz; yıllık beyannamenin konusudur.')}</div></div>`;
  }).join('');
}
