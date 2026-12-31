// Riske katkı ve alpha. Saf mantık: ağ ve veritabanı yok; veriyi portfolio.js hazırlar.
const DAY = 86400_000;
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Haftalık tarih ızgarası (son `weeks` hafta, `end` dahil). Haftalık bakış, geç açıklanan fon fiyatı ve hafta sonu işlem gören kriptodan doğan kaymayı azaltır. */
export function weeklyGrid(end, weeks = 52) {
  const e = Date.parse(end);
  return Array.from({ length: weeks + 1 }, (_, i) => iso(e - (weeks - i) * 7 * DAY));
}

/** Izgara günlerindeki son bilinen değer; `maxAge` günden eskiyse null (fiyat uydurulmaz). */
export function sampleAt(map, grid, maxAge = 10) {
  const days = [...(map?.keys() || [])].sort();
  let i = 0, last = null;
  return grid.map((d) => {
    while (i < days.length && days[i] <= d) last = days[i++];
    return last && (Date.parse(d) - Date.parse(last)) / DAY <= maxAge && map.get(last) > 0 ? map.get(last) : null;
  });
}

/**
 * Her varlığın portföy dalgalanmasındaki payı: wᵢ · cov(rᵢ, rₚ) / var(rₚ). Hesaplanan payların toplamı %100'dür;
 * eksi pay, varlığın diğerlerinin dalgalanmasını dengelediği anlamına gelir.
 * @param {Array<{key:string, label:string, weight:number, levels:(number|null)[]|null}>} assets weight: 0-1 (nakit dahil toplamın payı);
 *   levels: ızgaradaki TL değerler; null = TL nakit (dalgalanmaz)
 */
export function riskContribution(assets, { minWeeks = 26 } = {}) {
  const missing = [], used = [];
  for (const a of assets) {
    if (!a.levels) { used.push({ ...a, start: 0 }); continue; }
    // Sondan geriye kesintisiz veri aralığı
    let s = a.levels.length;
    while (s > 0 && a.levels[s - 1] != null) s--;
    if (a.levels.length - 1 - s < minWeeks) missing.push({ key: a.key, label: a.label, weightPct: a.weight * 100 });
    else used.push({ ...a, start: s });
  }
  const risky = used.filter((a) => a.levels);
  if (!risky.length) return { rows: [], missing, weeks: 0, limitedBy: [] };
  const start = Math.max(...risky.map((a) => a.start)), n = risky[0].levels.length;
  const rets = used.map((a) => { const r = []; for (let i = start + 1; i < n; i++) r.push(a.levels ? a.levels[i] / a.levels[i - 1] - 1 : 0); return r; });
  const weeks = n - 1 - start;
  const limitedBy = start > 0 ? risky.filter((a) => a.start === start).map((a) => a.label) : []; // ortak dönemi kısaltan varlıklar
  const p = Array.from({ length: weeks }, (_, k) => used.reduce((x, a, j) => x + a.weight * rets[j][k], 0));
  const mp = mean(p), varP = p.reduce((x, v) => x + (v - mp) ** 2, 0);
  if (!(varP > 1e-18)) return { rows: [], missing, weeks, limitedBy };
  const rows = used.map((a, j) => {
    const m = mean(rets[j]);
    return { key: a.key, label: a.label, weightPct: a.weight * 100, contributionPct: (a.weight * rets[j].reduce((x, v, k) => x + (v - m) * (p[k] - mp), 0) / varP) * 100 };
  }).sort((a, b) => b.contributionPct - a.contributionPct);
  return { rows, missing, weeks, limitedBy };
}

/** Jensen alpha (yıllık): portföy getirisi − [risksiz faiz + beta × (ölçüt getirisi − risksiz faiz)]. Oranlar 0-1 ölçeğinde. */
export const jensenAlpha = ({ ret, bench, rf, beta }) => ([ret, bench, rf, beta].every(Number.isFinite) ? ret - (rf + beta * (bench - rf)) : null);

/** Enflasyona göre Sharpe: yıllığa çevrilmiş reel getiri / yıllık volatilite. En az 21 günlük getiri gerekir. */
export function inflationSharpe({ realPct, days, vol, count }) {
  return count > 20 && days > 0 && vol > 0 && Number.isFinite(realPct) ? ((1 + realPct / 100) ** (365 / days) - 1) / vol : null;
}
