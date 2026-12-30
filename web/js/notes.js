// Yasal uyarılar tek yerde. Metinler SPK III-37.1 Tebliği'nin eklerinden birebirdir; değiştirme (test/uyari.test.mjs kontrol eder).
// Yer (m.79): uyarı içerikten ÖNCE ve içerikle aynı yazı boyutunda gösterilir. Sayfalarda EK/3, asistan sohbetinde (bire bir sunum) EK/4.
import { esc } from './core.js';
import { t } from './i18n.js';

export const SPK_NOTE = 'Burada yer alan yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Yatırım danışmanlığı hizmeti, yetkili kuruluşlar tarafından kişilerin risk ve getiri tercihleri dikkate alınarak kişiye özel sunulmaktadır. Burada yer alan yorum ve tavsiyeler ise genel niteliktedir. Bu tavsiyeler mali durumunuz ile risk ve getiri tercihlerinize uygun olmayabilir. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';
export const CHAT_NOTE = 'Size sunduğum yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Bu tavsiyeler genel nitelikte olup, özel olarak sizin mali durumunuz ile risk ve getiri tercihlerinize uygun olarak hazırlanmadı. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';

/** Sayfa başındaki EK/3 uyarısı. */
export const spkTop = () => `<div class="spk-note" role="note"><b>${t('Yasal Uyarı')}:</b> ${t(SPK_NOTE)}</div>`;

const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
export const GIB_GUIDE = 'https://www.gib.gov.tr/yardim-ve-kaynaklar/rehberler';
/** Vergi uyarısı: tahminler hata içerebilir; resmî kaynağa yönlendirir. rules: vergi kural setinin kaynağı ve sürümü (varsa) */
export function taxNote(rules) {
  return `<div class="tax-note" role="note">${t('Vergi bilgileri genel niteliktedir, hata içerebilir ve vergi danışmanlığı değildir.')} ${t('Ayrıntı:')} ${link(rules?.source?.url || GIB_GUIDE, t('GİB rehberi'))} · ${link('https://dijital.gib.gov.tr/', t('Dijital Vergi Dairesi'))} · ${t('VİMER 189')}${rules?.version ? ` · <span title="${esc(t('Son kontrol {d}', { d: rules.checkedAt }))}">${t('kurallar {v}', { v: esc(rules.version) })}</span>` : ''}${rules?.stale ? ` · <b class="down">${t('Vergi kuralları güncel olmayabilir')}</b>` : ''}</div>`;
}
/** Asistan yanıtı vergiden söz ediyor mu? ("vergi öncesi kâr" gibi bilanço kalemleri sayılmaz) */
export const TAX_RE = /stopaj|beyanname|gelir vergisi|vergi dilimi|tevkifat|withholding tax|tax return|capital gains tax/i;
