// Portföy › Yurt dışı vergi: yurt dışı hisse satışlarının vergiye esas kazancı (server/tax/yurtdisi.js). Vergi tutarı hesaplamaz.
import { api, $, esc, num, pct, money, cls, dateTR } from './core.js';
import { t, tx } from './i18n.js';

let year = null, no = 0;
const rate = (v) => (v == null ? '—' : num(v, 4)), day = (d) => dateTR(`${d}T12:00:00`), link = (u, l) => `<a href="${esc(u)}" target="_blank" rel="noopener">${l}</a>`;

export async function renderForeignTax(body, active) {
  body.innerHTML = `<div class="card dim">${t('Kurlar ve endeks alınıyor…')}</div>`;
  const mine = ++no; // peş peşe yenilemede geç gelen eski yanıt yenisinin üstüne yazılmasın
  let d;
  try { d = await api('/tax/foreign'); } catch (e) { if (active() && mine === no) body.innerHTML = `<div class="card empty">${esc(tx(e.message))}</div>`; return; }
  if (!active() || mine !== no) return;
  paint(body, d);
}

function why(p) {
  if (p.noLot) return t('alış kaydı yok');
  if (p.pending) return t('endeks henüz açıklanmadı');
  return t('TCMB kuru alınamadı');
}
function lot(s, p) {
  const c = s.currency, name = `<b class="mono">${esc(s.symbol)}</b>${s.etf ? ' <span class="pill">ETF</span>' : ''}<div class="dim" style="font-size:11px">${num(p.qty, p.qty % 1 ? 4 : 0)} ${t('adet')}${s.platform ? ` · ${esc(s.platform)}` : ''}</div>`;
  if (p.noLot) return `<tr><td>${name}</td><td colspan="5" class="dim">⚠ ${why(p)}</td><td class="r">—</td></tr>`;
  const idx = p.ratio == null ? '—' : `${pct((p.ratio - 1) * 100, 2, false)}<div class="dim" style="font-size:11px">${p.indexed ? t('maliyet artırıldı') : t('%10’un altında')}${p.border ? ` ⚠ ${t('sınırda, teyit et')}` : ''}</div>`;
  return `<tr><td>${name}</td>
    <td class="r num">${day(p.buyDate)}${p.assumedDate ? ` <span title="${esc(t('Alış tarihi varsayıldı'))}">⚠</span>` : ''}<div>${money(p.cost, c, 2)}</div><div class="dim" style="font-size:11px">${t('kur {r}', { r: rate(p.buyRate) })}${p.buyRateDate ? `<br>(${esc(p.buyRateDate)})` : ''}</div></td>
    <td class="r num">${day(s.date)}<div>${money(p.sale, c, 2)}</div><div class="dim" style="font-size:11px">${t('kur {r}', { r: rate(p.sellRate) })}${p.sellRateDate ? `<br>(${esc(p.sellRateDate)})` : ''}</div></td>
    <td class="r num">${idx}</td><td class="r num">${money(p.costTax, 'TRY', 2)}${p.indexed ? `<div class="dim" style="font-size:11px">${t('artırımdan önce {v}', { v: money(p.costTRY, 'TRY', 2) })}</div>` : ''}${p.zeroCost ? `<div class="dim" style="font-size:11px">⚠ ${t('maliyet 0 kayıtlı')}</div>` : ''}</td>
    <td class="r num">${money(p.saleTRY, 'TRY', 2)}</td><td class="r num">${p.gain == null ? `<span class="dim">⚠ ${why(p)}</span>` : `<b class="${cls(p.gain)}">${money(p.gain, 'TRY', 2)}</b>`}<div class="dim" style="font-size:11px">${money(p.gainNative, c, 2)}</div></td></tr>`;
}

function paint(body, d) {
  const mixed = d.mixed.length ? `<div class="card warn" style="margin-bottom:12px">⚠ ${t('Para birimi karışık kaydedildiği için hesaplanmadı: {s}', { s: esc(d.mixed.join(', ')) })}</div>` : '';
  if (!d.years.length) { body.innerHTML = `${mixed}<div class="card empty">${d.held ? t('Yurt dışı hissen var ama henüz satış yok. Vergiye esas kazanç satış yapınca oluşur.') : t('Yurt dışı hisse satışı yok.')}</div>`; return; }
  const y = d.years.find((x) => x.year === year) || d.years[0], plats = new Set(y.sales.map((s) => s.platform)).size > 1, etf = y.sales.some((s) => s.etf);
  const box = (l, v, c = '', s = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
  body.innerHTML = `${mixed}<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><label>${t('Satış yılı')} <select id="ftYear">${d.years.map((x) => `<option ${x === y ? 'selected' : ''}>${esc(x.year)}</option>`).join('')}</select></label><span class="spacer"></span><a class="btn sec" href="/api/export/yurt-disi-kazanc.csv?year=${encodeURIComponent(y.year)}" download>${t('Tabloyu indir (Excel)')}</a></div>
    <div class="grid g3">${box(t('Vergiye esas net kazanç'), money(y.net, 'TRY', 2), cls(y.net), y.open ? `⚠ ${t('{n} satır hesaplanamadı, toplama girmedi', { n: y.open })}` : t('kâr ve zarar netleşti'))}${box(t('Kârlı satışlar'), money(y.profit, 'TRY', 2))}${box(t('Zararlı satışlar'), money(y.loss, 'TRY', 2))}</div>
    <p style="margin:12px 0">${y.net > 0 ? t('Bu kazanç için istisna ya da alt sınır yok: {y} yılının beyannamesi {n} Mart ayında verilir.', { y: esc(y.year), n: Number(y.year) + 1 }) : t('Bu yıl net kazanç görünmüyor. Zarar sonraki yıla devretmez ve başka gelirden düşülmez.')} ${t('Ödenecek vergi burada hesaplanmaz; yıllık toplam gelirine bağlıdır.')}</p>
    <div class="card"><h3>${t('Satış satış hesap')}</h3><div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Alış')}</th><th class="r">${t('Satış')}</th><th class="r">${t('Yİ-ÜFE artışı')}</th><th class="r">${t('Vergiye esas maliyet')}</th><th class="r">${t('Net satış')}</th><th class="r">${t('Kazanç')}</th></tr></thead><tbody>${y.sales.map((s) => s.parts.map((p) => lot(s, p)).join('')).join('')}</tbody></table></div></div>
    <div class="card" style="margin-top:12px"><h3>${t('Nasıl hesaplandı?')}</h3><ul style="margin:0;padding-left:18px;line-height:1.6">
      <li>${t('Kur: alış ve satış günündeki TCMB döviz alış kuru; tatil gününde önceki iş gününün kuru (kurun tarihi parantezde). Portföydeki kâr/zarar farklı kurla hesaplandığı için aynı çıkmaz.')}</li>
      <li>${t('Maliyet artırımı: alıştan önceki ay ile satıştan önceki ay arasında Yİ-ÜFE %10 ve üzeri arttıysa alış maliyeti o oranda artırılır.')}</li>
      <li>${t('Komisyon: alıştaki maliyete eklenir, satıştaki satıştan düşülür.')}</li>
      <li>⚠ ${t('Sıra: ilk alınan ilk satılmış sayılır. Kanunda bu kural yalnız yurt içi stopaj için açıkça yazıyor; yurt dışı için yaygın uygulamadır. Mali müşavirinle teyit et.')}${plats ? ` ${t('Birden çok kurumda işlemin var: sıra her kurum için ayrı kuruldu.')}` : ''}</li>
      ${etf ? `<li>⚠ ${t('ETF’ler hisse gibi hesaplandı; fonun yapısına göre vergisi farklı olabilir. Teyit et.')}</li>` : ''}
    </ul><div class="dim" style="font-size:12px;margin-top:8px">${t('Kaynak:')} ${link(d.rules.links.kanun, t('GVK mük. m.81'))} · ${link(d.rules.links.ozelge, t('GİB özelgesi (19.12.2025)'))} · ${t('son kontrol {d}', { d: day(d.rules.checkedAt) })}</div></div>`;
  $('#ftYear', body).onchange = (e) => { year = e.target.value; paint(body, d); };
}
