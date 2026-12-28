// Vergi kural dosyası: yükleme, doğrulama ve kural seçimi. Saf modül (ağ ve veritabanı yok).
// Kurallar koddan ayrı tutulur (rules-tr.json); her kuralın kaynağı (ref) ve doğrulama durumu (status) vardır.
import fs from 'node:fs';

const RULES_URL = new URL('./rules-tr.json', import.meta.url);
const CLASSES = new Set(['bist_share', 'mkyo_share', 'equity_fund', 'fund_bist51', 'gyf_gsyf', 'other_fund']);
const STATUSES = new Set(['verified', 'unverified']);

let cached = null;
/** Varsayılan Türkiye kural setini yükler (bir kez okunur). */
export function loadRules() {
  if (!cached) cached = JSON.parse(fs.readFileSync(RULES_URL, 'utf8'));
  return cached;
}

const day = (s) => (s ? Date.parse(`${s}T00:00:00Z`) : NaN);

/**
 * Kural setinin yapısal denetimi. Hatalar dizi olarak döner (boş dizi = geçerli).
 * - Her kuralda id, class, ref ve status zorunlu
 * - Oran 0–1 arası (fallback kurallarında oran yok)
 * - Aynı sınıf + alt türde tarih aralıkları çakışmaz
 */
export function validateRules(set) {
  const errors = [];
  if (!set || !Array.isArray(set.rules)) return ['rules dizisi yok'];
  if (!set.version) errors.push('version eksik');
  if (!set.source?.url) errors.push('source.url eksik');
  const ids = new Set();
  for (const r of set.rules) {
    const tag = r.id || '(id yok)';
    if (!r.id) errors.push('id eksik');
    else if (ids.has(r.id)) errors.push(`${tag}: id tekrarlanıyor`);
    ids.add(r.id);
    if (!CLASSES.has(r.class)) errors.push(`${tag}: bilinmeyen sınıf ${r.class}`);
    if (!r.ref) errors.push(`${tag}: kaynak (ref) eksik`);
    if (!STATUSES.has(r.status)) errors.push(`${tag}: durum (status) verified/unverified olmalı`);
    if (r.fallbackClass) {
      if (!CLASSES.has(r.fallbackClass)) errors.push(`${tag}: bilinmeyen fallbackClass`);
    } else if (!(typeof r.rate === 'number' && r.rate >= 0 && r.rate <= 1)) errors.push(`${tag}: oran 0–1 arası olmalı`);
    if (r.acquiredFrom && Number.isNaN(day(r.acquiredFrom))) errors.push(`${tag}: acquiredFrom tarih değil`);
    if (r.acquiredTo && Number.isNaN(day(r.acquiredTo))) errors.push(`${tag}: acquiredTo tarih değil`);
    if (r.acquiredFrom && r.acquiredTo && day(r.acquiredFrom) > day(r.acquiredTo)) errors.push(`${tag}: başlangıç bitişten sonra`);
  }
  // Çakışma: aynı sınıf, aynı süre koşulu, kesişen alt tür ve kesişen tarih aralığı
  const dated = set.rules.filter((r) => !r.fallbackClass);
  for (let i = 0; i < dated.length; i++) {
    for (let j = i + 1; j < dated.length; j++) {
      const a = dated[i], b = dated[j];
      if (a.class !== b.class || (a.minHoldDays || 0) !== (b.minHoldDays || 0)) continue;
      if (a.subtype && b.subtype && a.subtype !== b.subtype) continue;
      const aFrom = a.acquiredFrom ? day(a.acquiredFrom) : -Infinity, aTo = a.acquiredTo ? day(a.acquiredTo) : Infinity;
      const bFrom = b.acquiredFrom ? day(b.acquiredFrom) : -Infinity, bTo = b.acquiredTo ? day(b.acquiredTo) : Infinity;
      if (aFrom <= bTo && bFrom <= aTo) errors.push(`${a.id} ile ${b.id} tarih aralığı çakışıyor`);
    }
  }
  return errors;
}

/** Kural setinin son kontrol tarihi geçti mi? (arayüz "kurallar güncel olmayabilir" uyarısı için) */
export function isStale(set, today = new Date()) {
  const t = day(set?.reviewBy);
  return !Number.isFinite(t) || today.getTime() > t + 86400_000;
}

/**
 * Bir lot için geçerli kuralı bulur.
 * @param {object} set kural seti
 * @param {{taxClass:string, subtype?:'reduced'|'excluded', acquired:string, holdDays:number}} q
 * @returns {object|null} eşleşen kural (fallback zinciri çözülmüş, `via` alanında izlenen kural id'leri)
 */
export function findRule(set, q, via = []) {
  const acq = day(q.acquired);
  const subtype = q.subtype || 'reduced';
  for (const r of set.rules) {
    if (r.class !== q.taxClass) continue;
    if (r.minHoldDays && !(q.holdDays >= r.minHoldDays)) continue;
    if (r.subtype && r.subtype !== subtype) continue;
    if (r.acquiredFrom && !(acq >= day(r.acquiredFrom))) continue;
    if (r.acquiredTo && !(acq <= day(r.acquiredTo))) continue;
    if (r.fallbackClass) {
      if (via.length > 4) return null; // döngü koruması
      return findRule(set, { ...q, taxClass: r.fallbackClass }, [...via, r.id]);
    }
    return { ...r, via };
  }
  return null;
}
