// Tez otopsisi: sonuçlanan kartlardan sayım çıkarır (en sık neden, şans payı, süre). Saf mantık; yorum ve öneri yapmaz, az örnekte kalıp söylemez.
export const CAUSES = ['bilgi', 'olmadi', 'zaman', 'uyari', 'surpriz'];
export const MIN_CASES = 3, FEW_CASES = 10;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** @param {{result, cause, changePct:number|null, bench_pct:number|null, days:number, kind:string}[]} rows sonuçlanan kartlar */
export function autopsy(rows) {
  const by = (r) => rows.filter((x) => x.result === r), miss = rows.filter((x) => x.result !== 'dogru');
  const up = (l) => l.filter((x) => x.changePct > 0).length, down = (l) => l.filter((x) => x.changePct < 0).length;
  const causes = CAUSES.map((c) => ({ cause: c, n: miss.filter((x) => x.cause === c).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const comp = rows.filter((x) => x.changePct != null && x.bench_pct != null);
  return {
    n: rows.length, enough: rows.length >= MIN_CASES, few: rows.length < FEW_CASES,
    // Fikir ile fiyat ayrı şeylerdir: yanlış fikir kazandırabilir (şans), doğru fikir kaybettirebilir
    luck: { rightUp: up(by('dogru')), rightDown: down(by('dogru')), wrongUp: up(by('yanlis')), wrongDown: down(by('yanlis')) },
    causes, noCause: miss.filter((x) => !CAUSES.includes(x.cause)).length,
    // En az iki kez görülmüş ve tek başına önde olan neden
    top: causes[0]?.n >= 2 && causes[0].n > (causes[1]?.n || 0) ? causes[0].cause : null,
    days: { dogru: median(by('dogru').map((x) => x.days)), yanlis: median(by('yanlis').map((x) => x.days)) },
    kinds: [...new Set(rows.map((x) => x.kind))].map((k) => { const l = rows.filter((x) => x.kind === k); return { kind: k, n: l.length, dogru: l.filter((x) => x.result === 'dogru').length }; }).sort((a, b) => b.n - a.n),
    bench: comp.length ? { n: comp.length, beat: comp.filter((x) => x.changePct > x.bench_pct).length } : null,
  };
}
