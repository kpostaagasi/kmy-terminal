// Sembol → vergi sınıfı. Saf fonksiyon: fon bilgisi (TEFAS) ve evren bilgisi çağıran taraftan gelir.
// Sessiz varsayım yok: emin olunamayan durumda `unknown` döner ve tahmin yapılmaz.
import { loadRules } from './rules.js';

export const TAX_CLASSES = ['bist_share', 'mkyo_share', 'equity_fund', 'fund_bist51', 'gyf_gsyf', 'other_fund', 'out_of_scope', 'unknown'];

// TEFAS unvanı/kategorisi Türkçe büyük harfle gelir; karşılaştırma için katlanır
const fold = (s) => String(s || '').toLocaleUpperCase('tr-TR');
const has = (s, needle) => fold(s).includes(fold(needle));
const MKYO_SECTOR = /MENKUL KIYMET YATIRIM ORTAKLI/;

/**
 * @param {object} x
 * @param {string} x.symbol
 * @param {string} [x.userClass]   kullanıcının seçtiği sınıf (her zaman öncelikli)
 * @param {string} [x.userSubtype] 'reduced' | 'excluded'
 * @param {string} [x.assetType]   kmy varlık tipi (stock, etf, fund, gold, fx, crypto, bond, …)
 * @param {string} [x.currency]
 * @param {boolean} [x.isBist]     BIST'te işlem gören sembol
 * @param {boolean} [x.inUniverse] BIST pay evreninde var
 * @param {string} [x.sector]      evrendeki sektör adı
 * @param {boolean} [x.mkyoListed] sabit MKYO listesinde
 * @param {{title?:string, category?:string, type?:string}|null} [x.fund] TEFAS: fonUnvan, fonKategori, fonTipi (F/N/M)
 * @returns {{taxClass:string, subtype?:string, reason:string, unverified:boolean, source:string}}
 */
export function classify(x, rules = loadRules()) {
  if (x.userClass) {
    if (!TAX_CLASSES.includes(x.userClass)) return { taxClass: 'unknown', reason: 'Geçersiz kullanıcı sınıfı', unverified: true, source: 'kullanıcı' };
    return { taxClass: x.userClass, subtype: x.userSubtype || undefined, reason: 'Kullanıcının seçimi', unverified: false, source: 'kullanıcı' };
  }

  const sym = String(x.symbol || '');
  const type = x.assetType;
  if (sym.endsWith('.US') || (x.currency && x.currency !== 'TRY')) return { taxClass: 'out_of_scope', reason: 'Yurt dışı / döviz cinsi varlık: beyanname konusu', unverified: false, source: 'sembol' };
  if (['gold', 'fx', 'crypto', 'commodity'].includes(type)) return { taxClass: 'out_of_scope', reason: 'Altın, döviz, kripto veya emtia: bu tahminin kapsamı dışında', unverified: false, source: 'varlık tipi' };
  if (type === 'bond') return { taxClass: 'out_of_scope', reason: 'Tahvil / mevduat: stopajı faiz geliri üzerinden ayrı kurala tabi, bu tahminin kapsamı dışında', unverified: false, source: 'varlık tipi' };

  // Fon (TEFAS'ta kaydı var)
  const f = x.fund;
  if (f && (f.title || f.category || f.type)) {
    if (f.type === 'M') return { taxClass: 'out_of_scope', reason: 'Emeklilik (BES) fonu: ayrı vergi kuralına tabi', unverified: false, source: 'TEFAS' };
    if (has(f.title, 'HİSSE SENEDİ YOĞUN')) return { taxClass: 'equity_fund', reason: 'TEFAS unvanında "Hisse Senedi Yoğun Fon"', unverified: false, source: 'TEFAS' };
    if (has(f.category, 'GAYRİMENKUL') || has(f.category, 'GİRİŞİM SERMAYESİ')) return { taxClass: 'gyf_gsyf', reason: `TEFAS kategorisi: ${f.category}`, unverified: false, source: 'TEFAS' };
    const excludedWords = rules.subtypes?.reducedExcluded || [];
    const excluded = ['DEĞİŞKEN', 'KARMA', 'SERBEST'].some((w) => has(f.category, w))
      || excludedWords.some((w) => has(f.title, w === 'döviz' ? '(DÖVİZ)' : w));
    const isByf = f.type === 'N';
    return {
      taxClass: 'other_fund', subtype: excluded ? 'excluded' : 'reduced',
      reason: `${isByf ? 'Borsa yatırım fonu' : 'Yatırım fonu'}${f.category ? ` (${f.category})` : ''}: hisse senedi yoğun değil`,
      // BYF'ler için GİB rehberinde ayrı başlık yok; aracı kurum dökümüyle teyit edilmeli
      unverified: isByf, source: 'TEFAS',
    };
  }

  // BIST payı
  if (x.isBist && x.inUniverse && type !== 'fund' && type !== 'etf') {
    if (x.mkyoListed || MKYO_SECTOR.test(fold(x.sector))) return { taxClass: 'mkyo_share', reason: 'Menkul kıymet yatırım ortaklığı payı', unverified: false, source: x.mkyoListed ? 'liste' : 'sektör' };
    return { taxClass: 'bist_share', reason: 'BIST payı', unverified: false, source: 'evren' };
  }

  return { taxClass: 'unknown', reason: 'Vergi sınıfı belirlenemedi; tahmin yapılmadı. Sınıf seçin.', unverified: true, source: '—' };
}
