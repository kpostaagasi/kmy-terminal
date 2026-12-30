// Uyum kuralları: yasal metinler ve getiri vaadi/abartı kontrolü (SPK III-37.1 m.48/2-b ve e). Saf modül: tarayıcı, sunucu ve test birlikte kullanır.
export const SPK_NOTE = 'Burada yer alan yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Yatırım danışmanlığı hizmeti, yetkili kuruluşlar tarafından kişilerin risk ve getiri tercihleri dikkate alınarak kişiye özel sunulmaktadır. Burada yer alan yorum ve tavsiyeler ise genel niteliktedir. Bu tavsiyeler mali durumunuz ile risk ve getiri tercihlerinize uygun olmayabilir. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';
export const CHAT_NOTE = 'Size sunduğum yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Bu tavsiyeler genel nitelikte olup, özel olarak sizin mali durumunuz ile risk ve getiri tercihlerinize uygun olarak hazırlanmadı. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';
/** Asistan yanıtı vergiden söz ediyor mu? ("vergi öncesi kâr" gibi bilanço kalemleri sayılmaz) */
export const TAX_RE = /stopaj|beyanname|gelir vergisi|vergi dilimi|tevkifat|withholding tax|tax return|capital gains tax/i;

const W = '\\p{L}*', END = '(?!\\p{L})', GAIN = `(?:kazanç|kazanc|getiri|kâr|kar${END}|kazandır)${W}`;
const RULES = [
  `garanti(?:li)?\\s+${GAIN}`, `${GAIN}\\s+garanti${W}`,
  `(?:kesin|kesinlikle|mutlaka)\\s+(?:${GAIN}|kazan${W}|yüksel${W}|artacak${W}|çıkacak${W}|değerlenecek${W})`,
  `(?:kesinlikle|mutlaka|hemen)\\s+(?:al|alın|alınmalı|sat|satın|satılmalı)${END}(?!\\s+al)`, `(?:kesinlikle|mutlaka|hemen)\\s+satın\\s+al(?:ın|ınmalı)?${END}`,
  `risksiz\\s+(?:kazanç|getiri|kâr|yatırım)${W}(?!\\s+oran)`,
  `en\\s+(?:iyi|güvenilir|sağlam|kârlı|garanti)\\s+(?:yatırım|hisse|fon|fırsat)${W}`,
  `kaçırılma${W}\\s+fırsat${W}`, `fırsat${W}\\s+kaçırma${W}`, `fırsat\\s+listesi`, `(?<!\\p{L})(?:kaybetmezsin${W}|zengin\\s+ol${W})`,
  `guaranteed\\s+(?:returns?|profits?|gains?|income)`, `(?:returns?|profits?)\\s+(?:is|are)\\s+guaranteed`, `risk-?\\s?free\\s+(?:returns?|profits?|investments?|gains?)(?!\\s+rate)`,
  `(?:sure|certain)\\s+(?:profits?|wins?|gains?)`, `can(?:'|’)?t\\s+lose`, `best\\s+(?:stocks?|investments?|funds?)\\s+to\\s+buy`, `opportunity\\s+list`,
].map((r) => new RegExp(`(?<!\\p{L})${r}`, 'giu'));
// "garanti etmez", "kesin yükselir denemez" gibi olumsuz kullanım vaat değildir
const NEG_AFTER = /^[^.!?\n,;]{0,40}?(?<!\p{L})(?:değil|etmez|etmiyor|edilmez|edilemez|edemez|vermez|verilmez|yok|olmaz|olamaz|denemez|diyemem|söylenemez|söyleyemem|mümkün değil|is not|are not|does not exist)/iu;
const NEG_BEFORE = /(?:\bnot?|\bnever|\bwithout|n['’]t)\s+(?:\p{L}+\s+){0,3}$/iu;

/** Metindeki getiri vaadi ya da abartılı yatırım ifadeleri (olumsuz kullanımlar hariç). @returns {string[]} */
export function findClaims(text) {
  const s = String(text || ''), low = s.replace(/İ/g, 'i').replace(/I(?=\p{Ll}*[ığşçöü])/gu, 'ı');
  const out = new Set();
  for (const re of RULES) for (const m of low.matchAll(re)) {
    if (!NEG_AFTER.test(low.slice(m.index + m[0].length)) && !NEG_BEFORE.test(low.slice(Math.max(0, m.index - 40), m.index))) out.add(m[0].replace(/\s+/g, ' ').trim());
  }
  return [...out];
}
