// Fon röntgeni kartı ve portföyün fonların içi dahil dağılımı. Veri: TEFAS (server/funds.js, fon-icerik.js).
import { esc, num, pct, money, compact, cls, dateTR } from './core.js';
import { t, tx } from './i18n.js';

const bar = (p) => `<div style="height:6px;border-radius:2px;background:var(--line);margin-top:3px"><div style="height:6px;border-radius:2px;width:${Math.max(0, Math.min(100, p))}%;background:var(--accent)"></div></div>`;

/** @param {object} x /api/funds/:code/xray yanıtı */
export function xrayHtml(x) {
  const f = x.flow;
  const facts = [
    f && [t('Fon büyüklüğü'), `${compact(f.size)} ₺`],
    f && [t('Net para girişi (4 hafta)'), `<span class="${cls(f.net)}">${f.net < 0 ? '-' : '+'}${compact(Math.abs(f.net))} ₺ (${pct(f.pct, 1)})</span>`],
    f?.investors != null && [t('Yatırımcı sayısı'), `${num(f.investors, 0)}${f.investorsChange ? ` <span class="dim">(${f.investorsChange > 0 ? '+' : '-'}${num(Math.abs(f.investorsChange), 0)})</span>` : ''}`],
    [t('Yıllık yönetim ücreti'), x.fee ? `${pct(x.fee, 2, false)}${x.feeFrom === 'ictuzuk' ? ` <span class="dim">${t('(içtüzükteki)')}</span>` : ''}` : '—'],
    [t('Risk değeri'), x.risk ? `${x.risk} / 7` : '—'],
  ].filter(Boolean);
  return `<table class="t"><tbody>${x.items.map((i) => `<tr><td>${esc(tx(i.label))}${bar(i.pct)}</td><td class="r num" style="width:70px">${pct(i.pct, 1, false)}</td></tr>`).join('')}</tbody></table>
    <div class="stats" style="margin-top:8px">${facts.map(([k, v]) => `<div><span class="muted">${k}</span><b>${v}</b></div>`).join('')}</div>
    <div class="dim" style="font-size:11px;margin-top:6px">${t('Kaynak: TEFAS, {d}. Hisselerin adları TEFAS’ta yayımlanmaz.', { d: dateTR(x.date) })}${x.items.some((i) => i.pct < 0) ? ` ${t('Eksi pay, fonun borçlanarak yatırım yaptığını gösterir.')}` : ''}${f ? ` ${t('Para girişi, fonun iyi ya da kötü olduğunu göstermez.')}` : ''}</div>`;
}

/** Portföy › Dağılım: fonların içi dahil tablo ve fon kartları. Fon yoksa boş döner. */
export function lookthroughHtml(d) {
  if (!d.funds.length && !d.missing.length) return '';
  const from = (g) => g.from.slice(0, 4).map((x) => `${esc(tx(x.symbol))} ${pct(x.pct, 1, false)}`).join(' · ') + (g.from.length > 4 ? ' …' : '');
  return `<div class="card" style="margin-bottom:12px"><h3>${t('Gerçek dağılım (fonların içi dahil)')}</h3>
      <div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Tutar')}</th><th class="r">${t('Pay')}</th><th class="r">${t('Fonlardan gelen')}</th><th>${t('Nereden?')}</th></tr></thead><tbody>
      ${d.groups.map((g) => `<tr><td>${esc(tx(g.label))}${bar(g.pct)}</td><td class="r num">${money(g.value)}</td><td class="r num"><b>${pct(g.pct, 1, false)}</b></td><td class="r num">${g.viaFundsPct ? pct(g.viaFundsPct, 1, false) : '—'}</td><td class="dim" style="white-space:normal">${from(g)}</td></tr>`).join('')}</tbody></table></div>
      ${d.missing.length ? `<div class="dim" style="font-size:11px;margin-top:6px">⚠ ${t('İçeriği alınamayan fonlar: {s}', { s: esc(d.missing.join(', ')) })}</div>` : ''}</div>
    ${d.funds.length ? `<div class="grid g2" style="margin-bottom:12px">${d.funds.map((x) => `<div class="card"><h3>${t('Fon röntgeni')} · ${esc(x.code)}</h3><div class="dim" style="font-size:11px;margin-bottom:6px">${esc(x.title || '')}</div>${xrayHtml(x)}</div>`).join('')}</div>` : ''}`;
}
