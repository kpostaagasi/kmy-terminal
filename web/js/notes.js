// Yasal uyarılar tek yerde. Metinler SPK III-37.1 Tebliği'nin eklerinden birebirdir (uyum.js); test/uyari.test.mjs kontrol eder.
// Yer: sayfada önce içeriğin üstünde (spkTop), "Okudum"dan sonra en altta (spkEnd), içerikle aynı yazı boyutunda EK/3; asistan sohbetinde (bire bir sunum) EK/4.
// III-37.1 m.79 uyarının içerikten ÖNCE gösterilmesini ister: uyarı okunmadan alta inmez.
import { esc, localGet, localSet } from './core.js';
import { t, locale } from './i18n.js';
import { SPK_NOTE } from './uyum.js';

export { SPK_NOTE, CHAT_NOTE, TAX_RE } from './uyum.js';

const note = (extra = '', cls = '') => `<div class="spk-note${cls}" role="note"><b>${t('Yasal Uyarı')}:</b> ${t(SPK_NOTE)}${extra}</div>`;
/** Düğmesiz EK/3 uyarısı (ilk açılış onayı). */
export const spkNote = () => note();
/** Sayfa başı ve sonu: hangisinin görüneceğini styles.css html.spk-read sınıfıyla seçer. Bir kez okununca bütün sayfalarda alta iner. */
export const spkTop = () => note(` <button class="ghost xs" data-spk-read>${t('Okudum')}</button>`, ' spk-top');
export const spkEnd = () => note('', ' spk-end');
if (localGet('spkRead', false)) document.documentElement.classList.add('spk-read');
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-spk-read]')) return;
  localSet('spkRead', true);
  document.documentElement.classList.add('spk-read');
});

/** Fiyat zamanı: her bilgisayarda Türkiye saatiyle */
export const stampAt = (ms) => new Date(ms).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Istanbul' });

const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
export const GIB_GUIDE = 'https://www.gib.gov.tr/yardim-ve-kaynaklar/rehberler';
/** Vergi uyarısı: tahminler hata içerebilir; resmî kaynağa yönlendirir. rules: vergi kural setinin kaynağı ve sürümü (varsa) */
export function taxNote(rules) {
  return `<div class="tax-note" role="note">${t('Vergi bilgileri genel niteliktedir, hata içerebilir ve vergi danışmanlığı değildir.')} ${t('Ayrıntı:')} ${link(rules?.source?.url || GIB_GUIDE, t('GİB rehberi'))} · ${link('https://dijital.gib.gov.tr/', t('Dijital Vergi Dairesi'))} · ${t('VİMER 189')}${rules?.version ? ` · <span title="${esc(t('Son kontrol {d}', { d: rules.checkedAt }))}">${t('kurallar {v}', { v: esc(rules.version) })}</span>` : ''}${rules?.stale ? ` · <b class="down">${t('Vergi kuralları güncel olmayabilir')}</b>` : ''}</div>`;
}
