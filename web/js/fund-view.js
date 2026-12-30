// Fon röntgeni kartı ve portföyün fonların içi dahil dağılımı. Veri: TEFAS (server/funds.js, fon-icerik.js).
import { esc, num, pct, money, compact, cls, dateTR, emit } from './core.js';
import { t, tx } from './i18n.js';

const bar = (p) => `<div style="height:6px;border-radius:2px;background:var(--line);margin-top:3px"><div style="height:6px;border-radius:2px;width:${Math.max(0, Math.min(100, p))}%;background:var(--accent)"></div></div>`;

// Hisse adları TEFAS'ta yoktur: ayrıntıyı isteyen kullanıcı, fonun aylık KAP raporunu kendi asistanına okutur. Mesaj yazılır, göndermek kullanıcıya kalır
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fund-ask], [data-fund-kap]');
  if (!b) return;
  if (b.dataset.fundKap) { emit('kap:filter', { scope: 'symbol', symbol: b.dataset.fundKap, days: 90, q: '', cls: '', signal: '' }); emit('rtab', 'kap'); return; }
  const [a, c] = b.dataset.fundAsk.split(',');
  emit('chat:prefill', c
    ? t('{list} fonlarının KAP’taki son Portföy Dağılım Raporlarını oku ve ortak hisselerini bul. Her ortak hissenin iki fondaki payını tablo yap, örtüşme oranını (küçük payların toplamı) ve raporların ait olduğu ayı yaz. Fon ya da hisse önerme.', { list: b.dataset.fundAsk.split(',').join(', ') })
    : t('{code} fonunun KAP’taki son Portföy Dağılım Raporunu oku. En büyük 10 varlığını paylarıyla tablo yap, raporun ait olduğu ayı yaz. Fon ya da hisse önerme.', { code: a }));
});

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
    <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn sec" data-fund-ask="${esc(x.code)}">${t('İçindeki hisseleri asistana sor')}</button><button class="btn sec" data-fund-kap="${esc(x.code)}">${t('KAP raporları')}</button></div>
    <div class="dim" style="font-size:11px;margin-top:6px">${t('Kaynak: TEFAS, {d}. Hisse adları TEFAS’ta yok; fonun aylık KAP raporunda bulunur.', { d: dateTR(x.date) })}${x.items.some((i) => i.pct < 0) ? ` ${t('Eksi pay, fonun borçlanarak yatırım yaptığını gösterir.')}` : ''}${f ? ` ${t('Para girişi, fonun iyi ya da kötü olduğunu göstermez.')}` : ''}</div>`;
}

/** KARŞ sayfası: fonlar yan yana (yalnız TEFAS). */
export function compareHtml({ funds, missing }) {
  const groups = [...new Map(funds.flatMap((f) => f.groups).sort((a, b) => b.pct - a.pct).map((g) => [g.group, g.label])).entries()];
  const ret = (v) => (v == null ? '—' : `<span class="${cls(v)}">${pct(v, 1)}</span>`);
  const row = (l, fn) => `<tr><td>${l}</td>${funds.map((f) => `<td class="r num">${fn(f)}</td>`).join('')}</tr>`;
  const head = (l) => `<tr><td colspan="${funds.length + 1}" class="dim"><b>${l}</b></td></tr>`;
  return `<thead><tr><th></th>${funds.map((f) => `<th class="r" title="${esc(f.title || '')}">${esc(f.code)}</th>`).join('')}</tr></thead><tbody>
    ${row(t('Fon türü'), (f) => `<span style="white-space:normal">${esc(f.category ? tx(f.category) : '—')}</span>`)}
    ${head(t('Getiri (TL)'))}${row(t('1 ay'), (f) => ret(f.returns.m1))}${row(t('3 ay'), (f) => ret(f.returns.m3))}${row(t('6 ay'), (f) => ret(f.returns.m6))}${row(t('1 yıl'), (f) => ret(f.returns.y1))}
    ${head(t('İçerik'))}${groups.map(([g, l]) => row(esc(tx(l)), (f) => { const x = f.groups.find((y) => y.group === g); return x ? pct(x.pct, 1, false) : '—'; })).join('')}
    ${head(t('Maliyet, risk, büyüklük'))}${row(t('Yıllık yönetim ücreti'), (f) => (f.fee ? pct(f.fee, 2, false) : '—'))}${row(t('Risk değeri'), (f) => (f.risk ? `${f.risk} / 7` : '—'))}
    ${row(t('Fon büyüklüğü'), (f) => (f.flow ? `${compact(f.flow.size)} ₺` : '—'))}${row(t('Net para girişi (4 hafta)'), (f) => (f.flow ? `<span class="${cls(f.flow.net)}">${pct(f.flow.pct, 1)}</span>` : '—'))}${row(t('Yatırımcı sayısı'), (f) => (f.flow?.investors != null ? num(f.flow.investors, 0) : '—'))}
    </tbody><tfoot><tr><td colspan="${funds.length + 1}" style="white-space:normal">
      ${funds.length > 1 ? `<button class="btn sec" data-fund-ask="${esc(funds.map((f) => f.code).join(','))}">${t('Ortak hisseleri asistana sor')}</button>` : `<span class="dim">${t('Karşılaştırmak için yukarıdan fon kodu ekle (en fazla 5).')}</span>`}
      <div class="dim" style="font-size:11px;margin-top:6px">${t('Kaynak: TEFAS, {d}. Geçmiş getiri geleceği göstermez.', { d: dateTR(funds.map((f) => f.date).sort()[0]) })}${missing.length ? ` ${t('Verisi alınamayan: {s}', { s: esc(missing.join(', ')) })}` : ''}</div></td></tr></tfoot>`;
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
