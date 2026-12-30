// ABD ve diğer yurt dışı hisseler: sembol biçimi, NYSE/Nasdaq seans durumu, kendi para birimiyle K/Z. Saf mantık: ağ ve veritabanı yok.
// kmy'de ABD sembolü ".US" ile biter (AAPL.US). Pay sınıfı taşıyan kodlar Yahoo'da tireyle yazılır (BRK-B).

export const isUS = (s) => String(s || '').endsWith('.US');
/** "BRK-B", "BRK.B" → "BRK-B.US". Başka biçimlere dokunmaz (BTC-USD kripto, APC.F Frankfurt). */
export function canonicalUS(sym) {
  const m = /^([A-Z]{1,5})[-.]([AB])$/.exec(sym) || /^([A-Z]{1,5})-([A-Z]{1,2})$/.exec(sym);
  return m ? `${m[1]}-${m[2]}.US` : sym;
}
export const usMessage = (sym, u) => `${sym} BIST ya da TEFAS listesinde yok. ABD'deki ${u.name} için ${u.symbol} yaz.`;

// ── NYSE/Nasdaq takvimi (kural: nyse.com/trade/hours-calendars) ──
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const wd = (s) => new Date(`${s}T12:00:00Z`).getUTCDay();
const shift = (s, n) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const nth = (y, m, day, n) => { const f = iso(y, m, 1); return shift(f, ((day - wd(f) + 7) % 7) + (n - 1) * 7); };
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return iso(y, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}
const observed = (s) => (wd(s) === 6 ? shift(s, -1) : wd(s) === 0 ? shift(s, 1) : s);
/** O yılın tam gün tatilleri: { tarih: ad } */
export function usHolidays(y) {
  const ny = iso(y, 1, 1), lastMay = iso(y, 5, 31);
  return {
    ...(wd(ny) === 6 ? {} : { [observed(ny)]: 'Yılbaşı' }), // cumartesiye gelirse NYSE tatil yapmaz
    [nth(y, 1, 1, 3)]: 'Martin Luther King Günü', [nth(y, 2, 1, 3)]: 'Başkanlar Günü', [shift(easter(y), -2)]: 'Kutsal Cuma', [shift(lastMay, -((wd(lastMay) + 6) % 7))]: 'Anma Günü',
    [observed(iso(y, 6, 19))]: 'Juneteenth', [observed(iso(y, 7, 4))]: 'Bağımsızlık Günü', [nth(y, 9, 1, 1)]: 'İşçi Bayramı', [nth(y, 11, 4, 4)]: 'Şükran Günü', [observed(iso(y, 12, 25))]: 'Noel',
  };
}
/** 13.00'te (New York) kapanan günler */
export const usHalfDays = (y) => [iso(y, 7, 3), shift(nth(y, 11, 4, 4), 1), iso(y, 12, 24)].filter((d) => ![0, 6].includes(wd(d)) && !usHolidays(y)[d]);

const parts = (now, timeZone) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: (Number(p.hour) % 24) * 60 + Number(p.minute) };
};
/** Normal seans durumu; from/to Türkiye saatiyle (ABD yaz saatine göre değişir). */
export function usMarketStatus(now = new Date()) {
  const n = parts(now, 'America/New_York'), t = parts(now, 'Europe/Istanbul'), y = Number(n.date.slice(0, 4));
  const diff = (t.mins - n.mins + 1440) % 1440, hm = (x) => { const v = (x + diff) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
  const half = usHalfDays(y).includes(n.date), end = half ? 13 * 60 : 16 * 60, base = { from: hm(570), to: hm(end), half };
  if ([0, 6].includes(wd(n.date))) return { ...base, open: false, label: 'Hafta sonu kapalı' };
  const hol = usHolidays(y)[n.date];
  if (hol) return { ...base, open: false, label: `Tatil: ${hol}`, holiday: hol };
  const open = n.mins >= 570 && n.mins < end;
  return { ...base, open, label: open ? 'Seans açık' : 'Seans kapalı' };
}

/**
 * Yurt dışı hisse ve ETF'lerin kendi para birimiyle özeti.
 * TL K/Z = fiyat etkisi (bugünkü kurla) + kur etkisi. Satış ve temettü tutarları işlem para birimindedir.
 * @param {object[]} holdings summary() satırları @param {object[]} closed elde kalmayan semboller { symbol, currency, asset_type }
 * @param {Record<string, number>} realized @param {Record<string, number>} dividends sembol → kendi para biriminde
 */
export function foreignSummary(holdings, closed, realized, dividends) {
  const kinds = ['stock', 'etf'], groups = {};
  const grp = (c) => (groups[c] ||= { currency: c, cost: 0, value: 0, pnl: 0, realized: 0, dividends: 0, valueTRY: 0, pnlTRY: 0, pnlPrice: 0, pnlFx: 0, rows: [] });
  for (const h of holdings) {
    if (h.currency === 'TRY' || h.currencyMismatch || h.value == null || !kinds.includes(h.asset_type)) continue;
    const cost = h.avgCostNative * h.qty, value = h.price * h.qty, g = grp(h.currency);
    const r = { symbol: h.symbol, name: h.name, asset_type: h.asset_type, qty: h.qty, priced: h.priced, cost, value, pnl: value - cost, pnlPct: cost ? (value / cost - 1) * 100 : null, realized: realized[h.symbol] || 0, dividends: dividends[h.symbol] || 0, valueTRY: h.value, pnlTRY: h.pnl, pnlPrice: h.pnlPrice ?? null, pnlFx: h.pnlFx ?? null };
    g.rows.push(r);
    for (const k of ['cost', 'value', 'pnl', 'realized', 'dividends', 'valueTRY', 'pnlTRY', 'pnlPrice', 'pnlFx']) g[k] += r[k] || 0;
  }
  for (const c of closed) if (c.currency !== 'TRY' && kinds.includes(c.asset_type) && (realized[c.symbol] || dividends[c.symbol])) { const g = grp(c.currency); g.realized += realized[c.symbol] || 0; g.dividends += dividends[c.symbol] || 0; }
  return Object.values(groups).map((g) => ({ ...g, pnlPct: g.cost ? (g.value / g.cost - 1) * 100 : null, rows: g.rows.sort((a, b) => b.value - a.value) }));
}
