// Fon röntgeni: TEFAS varlık dağılımı kodları, para akışı ve portföyün "fonların içi dahil" dağılımı. Saf mantık: ağ yok (funds.js).
// Kod adları TEFAS'ın kendi sayfalarındaki adlarla eşleştirilmiş açık kaynak listelerden (borsapy, pytefas) alınıp
// 29.12.2026'da 2.412 fonun unvanıyla karşılaştırıldı. Tanınmayan kod atılmaz, "Diğer"e yazılır.

export const GROUPS = {
  hisse: 'Türk hisseleri', yhisse: 'Yabancı hisse ve fonlar', maden: 'Altın ve kıymetli maden', dborc: 'Döviz cinsi tahvil ve kira sertifikası', dnakit: 'Döviz ve döviz mevduatı',
  borc: 'TL tahvil, bono ve kira sertifikası', nakit: 'TL mevduat, repo ve nakit', fon: 'Başka fonlar (içi görünmüyor)', gayri: 'Gayrimenkul ve girişim sermayesi', teminat: 'Vadeli işlem teminatı', kripto: 'Kripto', diger: 'Diğer',
};
export const CODES = {
  hs: ['Hisse senedi', 'hisse'], yhs: ['Yabancı hisse senedi', 'yhisse'], ybyf: ['Yabancı borsa yatırım fonu', 'yhisse'], ymk: ['Yabancı menkul kıymet', 'yhisse'],
  km: ['Kıymetli maden', 'maden'], kmbyf: ['Kıymetli maden borsa yatırım fonu', 'maden'], kmkba: ['Altına dayalı devlet tahvili', 'maden'], kmkks: ['Altına dayalı kira sertifikası', 'maden'], vmau: ['Altın mevduatı', 'maden'], khau: ['Altın katılma hesabı', 'maden'],
  kba: ['Devletin dış borçlanması (eurobond)', 'dborc'], kibd: ['Döviz cinsi devlet iç borçlanması', 'dborc'], osdb: ['Özel sektör dış borçlanması', 'dborc'], eut: ['Eurobond', 'dborc'], db: ['Döviz ödemeli tahvil', 'dborc'], dot: ['Döviz ödemeli bono', 'dborc'],
  kksd: ['Devlet kira sertifikası (döviz)', 'dborc'], kksyd: ['Devlet yurt dışı kira sertifikası', 'dborc'], oksyd: ['Özel sektör yurt dışı kira sertifikası', 'dborc'], yba: ['Yabancı borçlanma aracı', 'dborc'], ybkb: ['Yabancı devlet tahvili', 'dborc'], ybosb: ['Yabancı özel sektör tahvili', 'dborc'],
  vmd: ['Döviz mevduatı', 'dnakit'], khd: ['Döviz katılma hesabı', 'dnakit'],
  dt: ['Devlet tahvili', 'borc'], hb: ['Hazine bonosu', 'borc'], fb: ['Finansman bonosu', 'borc'], ost: ['Özel sektör tahvili', 'borc'], bb: ['Banka bonosu', 'borc'], vdm: ['Varlığa dayalı menkul kıymet', 'borc'], kks: ['Devlet kira sertifikası', 'borc'], kkstl: ['Devlet kira sertifikası (TL)', 'borc'], osks: ['Özel sektör kira sertifikası', 'borc'],
  tr: ['Ters repo', 'nakit'], r: ['Repo (borçlanma)', 'nakit'], tpp: ['Takasbank para piyasası', 'nakit'], bpp: ['Borsa para piyasası', 'nakit'], btas: ['Taahhütlü işlem pazarı (satım)', 'nakit'], btaa: ['Taahhütlü işlem pazarı (alım)', 'nakit'], vm: ['Vadeli mevduat', 'nakit'], vmtl: ['TL mevduat', 'nakit'], kh: ['Katılma hesabı', 'nakit'], khtl: ['TL katılma hesabı', 'nakit'],
  yyf: ['Yatırım fonu', 'fon'], byf: ['Borsa yatırım fonu', 'fon'], fkb: ['Fon katılma belgesi', 'fon'],
  gykb: ['Gayrimenkul yatırım fonu', 'gayri'], gyy: ['Gayrimenkul yatırımı', 'gayri'], gsykb: ['Girişim sermayesi yatırım fonu', 'gayri'], gsyy: ['Girişim sermayesi yatırımı', 'gayri'], gas: ['Gayrimenkul sertifikası', 'gayri'],
  vint: ['Vadeli işlem nakit teminatı', 'teminat'], t: ['Türev araç', 'teminat'], d: ['Diğer', 'diger'],
};
const SKIP = new Set(['fonKodu', 'fonUnvan', 'tarih', 'bilFiyat', 'rn', 'fonTipi']);

/** TEFAS dağılım satırı → büyükten küçüğe kalemler. Eksi değer olabilir (repo ile borçlanan, kaldıraçlı fon). */
export function breakdown(row) {
  return Object.entries(row).filter(([k, v]) => !SKIP.has(k) && typeof v === 'number' && v)
    .map(([code, pct]) => ({ code, label: CODES[code]?.[0] || `TEFAS kodu: ${code}`, group: CODES[code]?.[1] || 'diger', pct })).sort((a, b) => b.pct - a.pct);
}

/**
 * Net para girişi = Σ (pay sayısı değişimi × o günün fiyatı). Fiyat hareketinden etkilenmez.
 * Fiyatı ya da payı olmayan gün gözlem sayılmaz; fiyatın bir günde %40'tan fazla oynadığı gün (pay bölünmesi olabilir) sonucu geçersiz kılar.
 */
export function flow(rows) {
  const g = rows.filter((r) => r.fiyat > 0 && r.tedPaySayisi > 0).sort((a, b) => (a.tarih < b.tarih ? -1 : 1));
  if (g.length < 2) return null;
  let net = 0;
  for (let i = 1; i < g.length; i++) {
    if (Math.abs(g[i].fiyat / g[i - 1].fiyat - 1) > 0.4) return null;
    net += (g[i].tedPaySayisi - g[i - 1].tedPaySayisi) * g[i].fiyat;
  }
  const a = g[0], b = g.at(-1), start = a.portfoyBuyukluk || a.tedPaySayisi * a.fiyat;
  return { from: a.tarih, to: b.tarih, net, pct: (net / start) * 100, size: b.portfoyBuyukluk || b.tedPaySayisi * b.fiyat, investors: b.kisiSayisi ?? null, investorsChange: a.kisiSayisi != null && b.kisiSayisi != null ? b.kisiSayisi - a.kisiSayisi : null };
}

const DIRECT = { gold: 'maden', fx: 'dnakit', crypto: 'kripto', bond: 'borc', fund: 'fon', etf: 'fon' };
/** Fon dışı varlığın grubu; fon için içeriği alınamadığında kullanılır. */
export function directGroup(h) {
  if (h.asset_type === 'cash') return h.currency === 'TRY' ? 'nakit' : 'dnakit';
  if (h.asset_type === 'stock') return h.currency === 'TRY' ? 'hisse' : 'yhisse';
  return DIRECT[h.asset_type] || 'diger';
}

/**
 * Portföyün fonların içi dahil dağılımı.
 * @param {Array<{symbol, asset_type, currency, value}>} items nakit dahil, TL değer
 * @param {Record<string, {items:{group,pct}[]}|null>} xrays fon kodu → röntgen
 */
export function lookThrough(items, xrays) {
  const m = {}, missing = [];
  let total = 0;
  const add = (group, value, from, viaFund) => { const g = (m[group] ||= { group, value: 0, viaFunds: 0, from: {} }); g.value += value; if (viaFund) g.viaFunds += value; g.from[from] = (g.from[from] || 0) + value; };
  for (const h of items) {
    if (!(h.value > 0)) continue;
    total += h.value;
    const x = xrays[h.symbol];
    if (x?.items?.length) for (const i of x.items) add(i.group, (h.value * i.pct) / 100, h.symbol, true);
    else { if (['fund', 'etf'].includes(h.asset_type)) missing.push(h.symbol); add(directGroup(h), h.value, h.symbol, false); }
  }
  const groups = Object.values(m).map((g) => ({ group: g.group, label: GROUPS[g.group], value: g.value, pct: (g.value / total) * 100, viaFundsPct: (g.viaFunds / total) * 100, from: Object.entries(g.from).sort((a, b) => b[1] - a[1]).map(([symbol, value]) => ({ symbol, pct: (value / total) * 100 })) }))
    .sort((a, b) => b.value - a.value);
  return { total, groups, missing };
}

export function groupTotals(items) {
  const m = {};
  for (const i of items) m[i.group] = (m[i.group] || 0) + i.pct;
  return Object.entries(m).map(([group, pct]) => ({ group, label: GROUPS[group], pct })).sort((a, b) => b.pct - a.pct);
}

/** Dönem getirileri (%): dönem başındaki ya da ondan önceki en yakın fiyata göre. O tarihte (10 gün içinde) fiyat yoksa null. */
export function periodReturns(px) {
  const last = px.at(-1), out = {};
  for (const [k, days] of [['m1', 30], ['m3', 91], ['m6', 182], ['y1', 365]]) {
    const at = last ? last.t - days * 86400_000 : 0;
    // 1 yıllık seri tam dönem başında başlayabilir: 5 güne kadar sonrası da kabul edilir
    const base = last && (px.findLast((p) => p.t <= at && at - p.t <= 10 * 86400_000) || px.find((p) => p.t > at && p.t - at <= 5 * 86400_000));
    out[k] = base ? (last.c / base.c - 1) * 100 : null;
  }
  return out;
}
