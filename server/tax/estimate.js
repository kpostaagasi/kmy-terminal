// Satış senaryosunda tahmini stopaj (geçici 67). Saf fonksiyon.
// Matrah = satış bedeli − alış bedeli; satış masrafı (komisyon, BSMV) düşülür (§3). Lotlar FIFO ile seçilir (§4).
// Fonlarda oran her lotun alış tarihine göre bulunur (§20). Sonuç bir TAHMİNDİR; aracı kurumun kestiği tutar esastır.
import { loadRules, findRule } from './rules.js';

const DAY = 86400_000;
const r2 = (n) => Math.round(n * 100) / 100;
const holdDays = (acquired, today) => Math.floor((today.getTime() - Date.parse(`${acquired}T00:00:00Z`)) / DAY);

/**
 * @param {object} p
 * @param {Array<{qty:number, unitCost:number, acquired:string, dateSource?:string}>} p.lots FIFO sırasında açık lotlar
 * @param {number} p.qty satılacak adet
 * @param {number} p.price satış fiyatı (işlem para biriminde)
 * @param {number} [p.fx=1] TL kuru
 * @param {number} [p.sellCosts=0] satış masrafı toplamı (TL: komisyon + BSMV)
 * @param {string} p.taxClass classify() sonucu
 * @param {string} [p.subtype] 'reduced' | 'excluded'
 * @param {Date} [p.today]
 * @param {object} [rules]
 */
export function estimateSale(p, rules = loadRules()) {
  const today = p.today || new Date();
  const base = { tax: null, matrah: null, gross: null, effectiveRate: null, perLot: [], unverified: false, assumedDates: false, missingQty: 0, ruleIds: [] };
  if (!(p.qty > 0) || !(p.price >= 0)) return { ...base, reason: 'Geçersiz adet veya fiyat' };
  if (p.taxClass === 'out_of_scope') return { ...base, reason: 'Kapsam dışı (beyanname konusu veya ayrı kural)' };
  if (!p.taxClass || p.taxClass === 'unknown') return { ...base, unverified: true, reason: 'Vergi sınıfı bilinmiyor; tahmin yapılmadı' };

  const fx = p.fx || 1;
  const gross = p.qty * p.price * fx;
  const costPerUnit = (p.sellCosts || 0) / p.qty;
  let rest = p.qty;
  const perLot = [];
  for (const l of p.lots || []) {
    if (rest <= 1e-9) break;
    const q = Math.min(l.qty, rest);
    rest -= q;
    const gain = q * (p.price * fx - costPerUnit - l.unitCost);
    const rule = findRule(rules, { taxClass: p.taxClass, subtype: p.subtype, acquired: l.acquired, holdDays: holdDays(l.acquired, today) });
    perLot.push({ qty: q, acquired: l.acquired, dateSource: l.dateSource || 'kayıt', gain: r2(gain), rate: rule ? rule.rate : null, ruleId: rule?.id || null, unverified: !rule || rule.status !== 'verified' });
  }
  const missingQty = rest > 1e-9 ? rest : 0;
  const matrah = perLot.reduce((a, x) => a + x.gain, 0);
  const noRule = perLot.some((x) => x.rate == null);
  // Aynı satıştaki lotlar netleşir; net matrah ≤ 0 ise stopaj yoktur. Farklı oranlı lotlarda
  // zarar lotu kendi oranıyla mahsup edilir (yaklaşım); sonuç hiçbir zaman eksi olmaz.
  const raw = perLot.reduce((a, x) => a + x.gain * (x.rate || 0), 0);
  const tax = noRule ? null : matrah <= 0 ? 0 : Math.max(0, r2(raw));
  return {
    tax, matrah: r2(matrah), gross: r2(gross),
    effectiveRate: tax != null && matrah > 0 ? tax / matrah : 0,
    perLot,
    unverified: perLot.some((x) => x.unverified) || missingQty > 0,
    assumedDates: perLot.some((x) => x.dateSource === 'varsayılan'),
    missingQty,
    ruleIds: [...new Set(perLot.map((x) => x.ruleId).filter(Boolean))],
    reason: noRule ? 'Bu alış tarihi için kural bulunamadı' : missingQty ? 'Satılan adedin bir kısmı için alış lotu yok' : null,
  };
}
