// FIFO lot motoru (GİB Geçici 67 Rehberi §4): işlem listesinden açık alış lotlarını üretir. Saf fonksiyon.
// Lotlar sembol|platform bazında tutulur: stopajı her aracı kurum kendi işlemleri için ayrı keser.
// Not: portföy K/Z ekranı ortalama maliyetle kalır; bu motor yalnız vergi tahmini içindir.

const EPS = 1e-9;
const key = (sym, plat) => `${sym}|${plat || '—'}`;

/**
 * @param {Array<object>} txs kmy işlem satırları (tarih sırasıyla; aynı gün işlem sırası korunur)
 * @param {Array|null} sales verilirse her satış için { tx, parts, missing } eklenir (parts: satılan lot parçaları)
 * @returns {{ lots: Map<string, Array<{qty:number, unitCost:number, acquired:string, dateSource:string}>>, warnings: string[] }}
 *   unitCost: TL cinsinden birim maliyet; alıştaki komisyon ve BSMV dahil (§3)
 */
export function buildLots(txs, sales = null) {
  const lots = new Map();
  const warnings = [];
  const get = (k) => { if (!lots.has(k)) lots.set(k, []); return lots.get(k); };
  const take = (list, qty) => {
    // En eski lottan başlayarak çıkarır; çıkarılan parçaları döndürür
    const out = [];
    let rest = qty;
    while (rest > EPS && list.length) {
      const l = list[0];
      const q = Math.min(l.qty, rest);
      out.push({ ...l, qty: q });
      l.qty -= q; rest -= q;
      if (l.qty <= EPS) list.shift();
    }
    return { out, missing: rest > EPS ? rest : 0 };
  };

  for (const t of txs) {
    const fx = t.fx_rate || 1;
    const k = key(t.symbol, t.platform);
    const dateSource = t.date_source || 'kayıt';
    switch (t.type) {
      case 'BUY': {
        if (!(t.quantity > 0)) break;
        // Defterle aynı: alıştaki tüm masraflar (komisyon, BSMV/vergi, diğer ücret) maliyete eklenir
        const total = (t.quantity * t.price + (t.fee || 0) + (t.tax || 0) + (t.other_fee || 0)) * fx;
        // Valör varsa paylar hesaba geçtiği gün iktisap edilmiş sayılır (fon oranı bu tarihe göre)
        get(k).push({ qty: t.quantity, unitCost: total / t.quantity, acquired: t.settle_date || t.date, dateSource });
        break;
      }
      case 'DRIP':
        if (t.quantity > 0) get(k).push({ qty: t.quantity, unitCost: (t.price || 0) * fx, acquired: t.date, dateSource });
        break;
      case 'FREE':
      case 'STAKING':
        if (t.quantity > 0) get(k).push({ qty: t.quantity, unitCost: 0, acquired: t.date, dateSource });
        break;
      case 'SELL': {
        const { out, missing } = take(get(k), t.quantity);
        sales?.push({ tx: t, parts: out, missing });
        if (missing) warnings.push(`${t.date} ${t.symbol}: eldekinden fazla satış (${missing} adet için alış lotu yok)`);
        break;
      }
      case 'SPLIT': {
        // Oran `quantity` alanında; platform boşsa sembolün tüm platformlarına uygulanır. Alış tarihi korunur.
        const r = t.quantity;
        if (!(r > 0)) break;
        for (const [kk, list] of lots) {
          const [sym, plat] = kk.split('|');
          if (sym !== t.symbol || (t.platform && t.platform !== plat)) continue;
          for (const l of list) { l.qty *= r; l.unitCost /= r; }
        }
        break;
      }
      case 'TRANSFER': {
        if (!t.symbol) break; // nakit transferi
        const { out, missing } = take(get(k), t.quantity);
        if (missing) warnings.push(`${t.date} ${t.symbol}: transfer kaynağında yeterli lot yok (${missing} adet)`);
        const dst = get(key(t.symbol, t.to_platform));
        // Taşınan lotlar alış tarihleriyle hedefe eklenir; FIFO sırası tarihe göre yeniden kurulur
        dst.push(...out);
        dst.sort((a, b) => (a.acquired < b.acquired ? -1 : a.acquired > b.acquired ? 1 : 0));
        break;
      }
      default: break;
    }
  }
  for (const [k, list] of lots) if (!list.length) lots.delete(k);
  return { lots, warnings };
}

export { key as lotKey };
