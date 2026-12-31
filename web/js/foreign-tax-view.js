// Portföy › Yurt dışı vergi: yurt dışı hisse satışlarının vergiye esas kazancı (server/tax/yurtdisi.js). temettü beyan sınırı ve beyan özeti. Vergi tutarı hesaplamaz.
import { api, localGet, localSet, $, esc, num, pct, money, cls, dateTR } from './core.js';
import { t, tx } from './i18n.js';
import { parseTr } from './trnum.js';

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

/** Temettünün sınıra göre durumu. other: kullanıcının yazdığı, aynı gruptaki diğer gelirler (yalnız bu tarayıcıda saklanır) */
function limitState(y) {
  const other = localGet(`ftOther.${y.year}`, 0) || 0, total = y.dividends.gross + other;
  return { other, total, ratio: y.limit ? total / y.limit : null, over: y.limit ? total > y.limit : null };
}
/** Beyanname özeti: neyin girdiği, neyin girmediği, ne zaman, hangi belgeyle. */
function summaryHtml(y) {
  if (!y.sales.length && !y.dividends.rows.length) return '';
  const v = y.dividends, L = limitState(y), next = Number(y.year) + 1, gain = Math.max(0, y.net), open = y.open + v.open;
  const row = (l, val, note, b) => `<tr><td>${l}<div class="dim" style="font-size:12px;white-space:normal">${note}</div></td><td class="r num">${b ? `<b>${val}</b>` : val}</td></tr>`;
  const lines = [];
  if (y.sales.length) lines.push(row(t('Hisse satış kazancı'), money(gain, 'TRY', 2), y.net > 0 ? t('Alt sınırı yok, tamamı beyan edilir.') : t('Net kazanç yok. Zarar temettüden düşülmez.'), y.net > 0));
  if (v.rows.length) lines.push(row(t('Yurt dışı temettü (brüt)'), money(v.gross, 'TRY', 2), L.over == null ? t('{y} yılının sınırı kmy’de kayıtlı değil; GİB’den kontrol et.', { y: esc(y.year) }) : L.over ? t('Sınır aşıldı, tamamı beyan edilir.') : t('Sınırın altında, beyannameye girmez.'), L.over));
  if (v.rows.length && L.over !== false) lines.push(row(t('Yurt dışında kesilen vergi'), money(v.withheld, 'TRY', 2), t('Belgelersen Türkiye’deki vergiden düşülebilir; bu gelire düşen Türk vergisini aşan kısmı düşülmez.')));
  const need = gain > 0 || L.over;
  return `<div class="card" style="margin-bottom:12px"><h3>${t('{y} beyan özeti', { y: esc(y.year) })}</h3><table class="t"><tbody>${lines.join('')}</tbody></table>
    <p style="margin:10px 0 0">${open ? `⚠ ${t('{n} satır hesaplanamadı; özet eksik.', { n: open })} ` : ''}${need ? `<b>${t('Beyanname gerekiyor görünüyor.')}</b> ${t('{n} Mart ayında verilir; vergi Mart ve Temmuz’da iki eşit taksitle ödenir.', { n: next })}` : L.over == null && v.rows.length ? t('Temettü sınırı bilinmediği için sonuç yazılmadı.') : t('Yurt dışı hisse ve temettü için beyan gerekmiyor görünüyor.')} ${t('Ödenecek vergi burada hesaplanmaz; yıllık toplam gelirine bağlıdır.')}</p>
    ${need ? `<p class="dim" style="font-size:12px;margin:6px 0 0">${t('Hazırla: aracı kurumun işlem dökümü ve bu tablo.')}${v.withheld > 0 && L.over ? ` ${t('Kesilen vergi için ABD’de 1042-S formu: apostil onaylıysa konsolosluk onayı aranmaz.')}` : ''}</p>` : ''}</div>`;
}
function dividendHtml(y) {
  const v = y.dividends;
  if (!v.rows.length) return '';
  const L = limitState(y), w = L.ratio == null ? 0 : Math.min(100, L.ratio * 100), left = y.limit - L.total;
  const state = L.over == null ? '' : `<div style="height:8px;border-radius:2px;background:var(--line);margin:8px 0"><div style="height:8px;border-radius:2px;width:${w}%;background:var(${L.ratio >= 0.8 ? '--down' : '--accent'})"></div></div>
    <p style="margin:0 0 8px">${L.over ? `<b>⚠ ${t('Sınır aşıldı: {v} / {l}. Yalnız aşan kısım değil, tamamı beyan edilir.', { v: money(L.total), l: money(y.limit) })}</b>` : `${L.ratio >= 0.8 ? '<b>⚠ ' : ''}${t('{v} / {l}. Sınıra {k} kaldı.', { v: money(L.total), l: money(y.limit), k: money(left) })}${L.ratio >= 0.8 ? '</b>' : ''}`}</p>`;
  const flag = (r) => [r.overTreaty && t('kesinti %20’yi aşıyor: aşan kısım düşülemeyebilir, aracı kurumuna W-8BEN formunu sor'), r.noTax && t('kesilen vergi yazılmamış: tutarın brüt olduğunu kontrol et')].filter(Boolean).map((x) => `<div class="dim" style="font-size:11px;white-space:normal">⚠ ${x}</div>`).join('');
  return `<div class="card" style="margin-top:12px"><h3>${t('Yurt dışı temettü ve beyan sınırı')}</h3>${state}
    <div class="row" style="flex-wrap:wrap;margin-bottom:8px"><label style="font-size:12px">${t('Bu yıl aynı gruptaki başka gelirin (TL, ör. alacak faizi, kesintisiz işyeri kirası)')} <input id="ftOther" inputmode="decimal" style="width:120px" value="${L.other ? num(L.other, 2) : ''}" placeholder="0"></label></div>
    <div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Tarih')}</th><th class="r">${t('Brüt')}</th><th class="r">${t('Kesilen vergi')}</th><th class="r">${t('Brüt (TL)')}</th></tr></thead><tbody>${v.rows.map((r) => `<tr><td><b class="mono">${esc(r.symbol)}</b>${r.drip ? ` <span class="pill">${t('hisse olarak')}</span>` : ''}${flag(r)}</td><td class="r num">${day(r.date)}</td><td class="r num">${money(r.gross, r.currency, 2)}</td><td class="r num">${r.withheld ? `${money(r.withheld, r.currency, 2)}<div class="dim" style="font-size:11px">${pct((r.withheld / r.gross) * 100, 0, false)}</div>` : '—'}</td><td class="r num">${r.grossTRY == null ? `<span class="dim">⚠ ${t('TCMB kuru alınamadı')}</span>` : money(r.grossTRY, 'TRY', 2)}${r.rateDate ? `<div class="dim" style="font-size:11px">${t('kur {r}', { r: rate(r.rate) })}<br>(${esc(r.rateDate)})</div>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}
/** İçinde bulunulan yıl: şimdiye kadarki sonuç ve elde duranlar bugün satılsaydı ne olurdu. Öneri değildir. */
function yearEndHtml(y, d) {
  if (y.year !== d.today.slice(0, 4) || !d.open.rows.length) return '';
  const left = Math.round((Date.UTC(Number(y.year), 11, 31) - Date.parse(`${d.today}T00:00:00Z`)) / 86400_000);
  return `<div class="card" style="margin-bottom:12px"><h3>${t('Yıl bitmeden')} · ${left ? t('{n} gün kaldı', { n: left }) : t('bugün son gün')}</h3>
    <p style="margin:0 0 8px">${t('Bu yılki satışların neti: {v}. Elindekiler bugün satılsaydı vergiye esas sonuç şöyle olurdu:', { v: `<b class="${cls(y.net)}">${money(y.net, 'TRY', 2)}</b>` })}</p>
    <div class="table-wrap"><table class="t"><tbody>${d.open.rows.map((r) => `<tr><td><b class="mono">${esc(r.symbol)}</b> <span class="dim" style="font-size:11px">${num(r.qty, r.qty % 1 ? 4 : 0)} ${t('adet')}${r.platform && r.platform !== '—' ? ` · ${esc(r.platform)}` : ''}</span></td><td class="r num">${r.gain == null ? `<span class="dim">⚠ ${t('hesaplanamadı')}</span>` : `<span class="${cls(r.gain)}">${money(r.gain, 'TRY', 2)}</span>`}</td></tr>`).join('')}</tbody></table></div>
    ${d.open.unpriced.length ? `<div class="dim" style="font-size:12px">⚠ ${t('Fiyatı alınamadı: {s}', { s: esc(d.open.unpriced.join(', ')) })}</div>` : ''}
    <div class="dim" style="font-size:12px;margin-top:6px">${t('Kâr ve zarar yalnız aynı yıl içinde birbirinden düşülür. Bu tablo satış önerisi değildir; komisyon hariçtir. Yılın son günlerindeki satışın takası ertesi yıla sarkabilir: hangi yıla yazılacağını mali müşavirine sor.')}</div></div>`;
}

function paint(body, d) {
  const mixed = d.mixed.length ? `<div class="card warn" style="margin-bottom:12px">⚠ ${t('Para birimi karışık kaydedildiği için hesaplanmadı: {s}', { s: esc(d.mixed.join(', ')) })}</div>` : '';
  if (!d.years.some((x) => x.sales.length || x.dividends.rows.length) && !d.open.rows.length) { body.innerHTML = `${mixed}<div class="card empty">${t('Yurt dışı hisse satışı ya da temettüsü yok.')}</div>`; return; }
  const y = d.years.find((x) => x.year === year) || d.years[0], plats = new Set(y.sales.map((s) => s.platform)).size > 1, etf = [...y.sales.map((s) => s.etf), ...y.dividends.rows.map((r) => r.etf)].some(Boolean), any = y.sales.length || y.dividends.rows.length;
  const box = (l, v, c = '', s = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
  body.innerHTML = `${mixed}<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><label>${t('Yıl')} <select id="ftYear">${d.years.map((x) => `<option ${x === y ? 'selected' : ''}>${esc(x.year)}</option>`).join('')}</select></label><span class="spacer"></span>${any ? `<a class="btn sec" href="/api/export/yurt-disi-kazanc.csv?year=${encodeURIComponent(y.year)}" download>${t('Tabloyu indir (Excel)')}</a>` : ''}</div>
    ${summaryHtml(y)}${yearEndHtml(y, d)}
    ${y.sales.length ? `    <div class="grid g3">${box(t('Vergiye esas net kazanç'), money(y.net, 'TRY', 2), cls(y.net), y.open ? `⚠ ${t('{n} satır hesaplanamadı, toplama girmedi', { n: y.open })}` : t('kâr ve zarar netleşti'))}${box(t('Kârlı satışlar'), money(y.profit, 'TRY', 2))}${box(t('Zararlı satışlar'), money(y.loss, 'TRY', 2))}</div>
    <p style="margin:12px 0">${y.net > 0 ? t('Bu kazanç için istisna ya da alt sınır yok: {y} yılının beyannamesi {n} Mart ayında verilir.', { y: esc(y.year), n: Number(y.year) + 1 }) : t('Bu yıl net kazanç görünmüyor. Zarar sonraki yıla devretmez ve başka gelirden düşülmez.')} ${t('Ödenecek vergi burada hesaplanmaz; yıllık toplam gelirine bağlıdır.')}</p>
    <div class="card"><h3>${t('Satış satış hesap')}</h3><div class="table-wrap"><table class="t"><thead><tr><th>${t('Varlık')}</th><th class="r">${t('Alış')}</th><th class="r">${t('Satış')}</th><th class="r">${t('Yİ-ÜFE artışı')}</th><th class="r">${t('Vergiye esas maliyet')}</th><th class="r">${t('Net satış')}</th><th class="r">${t('Kazanç')}</th></tr></thead><tbody>${y.sales.map((s) => s.parts.map((p) => lot(s, p)).join('')).join('')}</tbody></table></div></div>` : ''}
    ${dividendHtml(y)}
    <div class="card" style="margin-top:12px"><h3>${t('Nasıl hesaplandı?')}</h3><ul style="margin:0;padding-left:18px;line-height:1.6">
      <li>${t('Kur: alış ve satış günündeki TCMB döviz alış kuru; tatil gününde önceki iş gününün kuru (kurun tarihi parantezde). Portföydeki kâr/zarar farklı kurla hesaplandığı için aynı çıkmaz.')}</li>
      <li>${t('Maliyet artırımı: alıştan önceki ay ile satıştan önceki ay arasında Yİ-ÜFE %10 ve üzeri arttıysa alış maliyeti o oranda artırılır.')}</li>
      <li>${t('Komisyon: alıştaki maliyete eklenir, satıştaki satıştan düşülür.')}</li>
      <li>⚠ ${t('Sıra: ilk alınan ilk satılmış sayılır. Kanunda bu kural yalnız yurt içi stopaj için açıkça yazıyor; yurt dışı için yaygın uygulamadır. Mali müşavirinle teyit et.')}${plats ? ` ${t('Birden çok kurumda işlemin var: sıra her kurum için ayrı kuruldu.')}` : ''}</li>
      <li>${t('Temettü: brüt tutar, ödeme günündeki TCMB döviz alış kuruyla TL’ye çevrilir. Sınır brüt toplamla karşılaştırılır.')}</li>
      ${etf ? `<li>⚠ ${t('ETF’ler hisse gibi hesaplandı; fonun yapısına göre vergisi farklı olabilir. Teyit et.')}</li>` : ''}
    </ul><div class="dim" style="font-size:12px;margin-top:8px">${t('Kaynak:')} ${link(d.rules.links.kanun, t('GVK mük. m.81'))} · ${link(d.rules.links.ozelge, t('GİB özelgesi (19.12.2025)'))} · ${t('son kontrol {d}', { d: day(d.rules.checkedAt) })}</div></div>`;
  const other = $('#ftOther', body);
  if (other) other.onchange = () => { const v = parseTr(other.value); if (Number.isNaN(v) || v < 0) { other.value = ''; return; } localSet(`ftOther.${y.year}`, v || 0); paint(body, d); };
  $('#ftYear', body).onchange = (e) => { year = e.target.value; paint(body, d); };
}
