// Asistanın kaydettiği raporlar: getiri vaadi içeren rapor kaydedilmez; yasal uyarı ve hazırlanma zamanı eksikse başa eklenir (AI kredisi harcamaz).
import { SPK_NOTE, findClaims } from '../web/js/uyum.js';
import EN from '../web/js/lang/en/portfolio.js';

const plain = (s) => String(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

/** @param {{title:string, content:string, format?:string}} r @returns aynı rapor, content tamamlanmış */
export function prepareReport(r, { lang = 'tr', now = new Date() } = {}) {
  const claims = findClaims(`${r.title}. ${plain(r.content)}`);
  if (claims.length) throw new Error(`Rapor kaydedilmedi: getiri vaadi ya da abartılı ifade var (${claims.join(', ')}). Bu ifadeleri olasılık ve risk diliyle yeniden yazıp tekrar kaydet.`);
  const en = lang === 'en', at = now.toLocaleString(en ? 'en-GB' : 'tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
  const stamp = en ? `Prepared: ${at} (Istanbul)` : `Hazırlanma: ${at}`, head = en ? 'Legal notice' : 'Yasal Uyarı';
  const has = [SPK_NOTE, EN[SPK_NOTE]].some((x) => plain(r.content).includes(x)), note = en ? EN[SPK_NOTE] : SPK_NOTE;
  const md = r.format === 'md' || r.format === 'markdown';
  const add = md ? `\n${stamp}\n${has ? '' : `\n> **${head}:** ${note}\n`}\n` : `<p class="meta">${stamp}</p>${has ? '' : `<div class="callout"><b>${head}:</b> ${note}</div>`}`;
  // Başlıktan hemen sonra; başlık yoksa gövdenin başına
  const at0 = md ? /^#\s.*(?:\n|$)/m : /<\/h1\s*>/i, m = at0.exec(r.content) || (md ? null : /<body[^>]*>/i.exec(r.content)), i = m ? m.index + m[0].length : 0;
  return { ...r, content: r.content.slice(0, i) + add + r.content.slice(i) };
}
