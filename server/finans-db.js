// Finansal Durum: veri katmanı. Sekme varsayılan olarak görünür, Ayarlar'dan gizlenir; tablolar ilk kayıtta oluşur.
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_DIR } from './paths.js';
import { CATEGORIES, KINDS, readStatement, cleanItem, merchantKey, guessCategory, mismatch } from './ekstre.js';
import { db, tx, getSettings, putSettings, createFinanceTables, FIN_TABLES } from './db.js';
import { VALIDATE, plan } from './finans.js';

const TABLE = { income: 'fin_income_sources', expense: 'fin_expenses', debt: 'fin_debts' };
export const enabled = () => getSettings().financeModule === true;
function open() { if (!enabled()) throw new Error('Finansal Durum kapalı'); createFinanceTables(); }
const started = () => FIN_TABLES.some((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));
const table = (kind) => { if (!Object.hasOwn(TABLE, kind)) throw new Error('Geçersiz kayıt türü'); return TABLE[kind]; };

export function enable() { return putSettings({ financeModule: true }); }
/** Kapatır; `wipe` ise tüm finansal veriler tablolarıyla birlikte silinir (geri alınamaz). */
export function disable({ wipe = false } = {}) {
  if (wipe) tx(() => { for (const t of FIN_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`); });
  return putSettings({ financeModule: false });
}

const EMPTY = { emergency_target: 0, emergency_current: 0 };
const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7);
/** @param {string|null} month YYYY-AA; boşsa harcaması olan son ay (yoksa bu ay) */
export function overview(month = null) {
  if (!enabled()) throw new Error('Finansal Durum kapalı');
  if (month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Ay geçersiz');
  const none = { income: [], expenses: [], debts: [], profile: EMPTY };
  if (!started()) return { ...none, plan: plan(none), categories: CATEGORIES, spending: { month: month || thisMonth(), months: [month || thisMonth()], byCategory: [], total: 0, budget: 0, items: [] }, batches: [] };
  createFinanceTables();
  const all = (k, order) => db.prepare(`SELECT * FROM ${TABLE[k]} ORDER BY ${order}`).all();
  const data = {
    income: all('income', 'regular DESC, amount DESC'), expenses: all('expense', 'amount DESC'), debts: all('debt', 'rate DESC, balance DESC'),
    profile: db.prepare('SELECT emergency_target, emergency_current FROM fin_profile WHERE id = 1').get() || EMPTY,
  };
  return { ...data, plan: plan(data), categories: CATEGORIES, spending: spending(month), batches: batches() };
}

const net = (r) => (r.kind === 'expense' ? r.amount : r.kind === 'refund' ? -r.amount : 0);
function spending(month) {
  const have = db.prepare("SELECT DISTINCT substr(date, 1, 7) AS m FROM fin_transactions WHERE status = 'ok' ORDER BY m DESC").all().map((r) => r.m);
  const m = month || have[0] || thisMonth();
  const items = db.prepare("SELECT id, date, description, amount, kind, category FROM fin_transactions WHERE status = 'ok' AND substr(date, 1, 7) = ? ORDER BY date DESC, id DESC").all(m);
  const budgets = Object.fromEntries(db.prepare('SELECT category, amount FROM fin_budgets').all().map((r) => [r.category, r.amount]));
  const byCategory = Object.keys(CATEGORIES).map((c) => ({ category: c, spent: items.filter((i) => i.category === c).reduce((a, i) => a + net(i), 0), budget: budgets[c] ?? null }))
    .filter((c) => c.spent || c.budget != null).sort((a, b) => b.spent - a.spent);
  return { month: m, months: [...new Set([m, thisMonth(), ...have])].sort().reverse(), items, byCategory, total: items.reduce((a, i) => a + net(i), 0), budget: byCategory.reduce((a, c) => a + (c.budget || 0), 0) };
}
function batches() {
  return db.prepare('SELECT * FROM fin_batches ORDER BY id DESC').all().map((b) => {
    const items = db.prepare("SELECT id, date, description, amount, kind, category FROM fin_transactions WHERE batch_id = ? ORDER BY (kind = 'expense' AND category = 'diger') DESC, date DESC, id DESC").all(b.id);
    return { id: b.id, name: b.name, duplicates: b.duplicates, skipped: b.skipped, stated: b.stated, mismatch: b.mismatch, items, total: items.reduce((a, i) => a + net(i), 0) };
  });
}

export function save(kind, body, id = null) {
  open();
  const t = table(kind), row = VALIDATE[kind](body || {}), cols = Object.keys(row);
  if (id == null) db.prepare(`INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...Object.values(row));
  else if (!db.prepare(`UPDATE ${t} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(row), id).changes) throw new Error('Kayıt bulunamadı');
  return overview();
}
export function remove(kind, id) { open(); db.prepare(`DELETE FROM ${table(kind)} WHERE id = ?`).run(id); return overview(); }
export function saveProfile(body) {
  open();
  const p = VALIDATE.profile(body || {});
  db.prepare('INSERT INTO fin_profile(id, emergency_target, emergency_current) VALUES(1, ?, ?) ON CONFLICT(id) DO UPDATE SET emergency_target = excluded.emergency_target, emergency_current = excluded.emergency_current').run(p.emergency_target, p.emergency_current);
  return overview();
}

// ── Harcamalar, bütçeler, ekstre ──
export function setBudget(category, amount) {
  open();
  if (!Object.hasOwn(CATEGORIES, category)) throw new Error('Geçersiz kategori');
  const n = Number(amount || 0);
  if (!Number.isFinite(n) || n < 0 || n > 1e10) throw new Error('Bütçe tutarı geçersiz');
  if (!n) db.prepare('DELETE FROM fin_budgets WHERE category = ?').run(category);
  else db.prepare('INSERT INTO fin_budgets(category, amount) VALUES(?, ?) ON CONFLICT(category) DO UPDATE SET amount = excluded.amount').run(category, n);
}
const ruleFor = (d) => { const k = merchantKey(d); return k ? db.prepare('SELECT category FROM fin_rules WHERE merchant = ?').get(k)?.category : null; };
const known = (d) => { const c = ruleFor(d); return c === 'transfer' ? null : c; };
const categorize = (i) => (['expense', 'refund'].includes(i.kind) ? known(i.description) || guessCategory(i.description) || i.category || 'diger' : null);
const insert = (i, batch, status) => db.prepare('INSERT INTO fin_transactions(date, description, amount, kind, category, batch_id, status) VALUES(?,?,?,?,?,?,?)').run(i.date, i.description, i.amount, i.kind, i.category, batch, status);

export function addSpending(body) {
  open();
  const i = cleanItem({ ...body, kind: 'expense' });
  insert({ ...i, category: i.category || categorize(i) }, null, 'ok');
  return i.date.slice(0, 7);
}
/** set: kategori adı ya da tür (transfer/income/refund). Kategori seçimi satıcı için hatırlanır ve onay bekleyen aynı satıcıya uygulanır. */
export function updateSpending(id, set) {
  open();
  const row = db.prepare('SELECT * FROM fin_transactions WHERE id = ?').get(id);
  if (!row) throw new Error('Kayıt bulunamadı');
  if (Object.hasOwn(CATEGORIES, set)) {
    const kind = row.kind === 'refund' ? 'refund' : 'expense', key = merchantKey(row.description);
    db.prepare('UPDATE fin_transactions SET kind = ?, category = ? WHERE id = ?').run(kind, set, id);
    if (key) {
      db.prepare('INSERT INTO fin_rules(merchant, category) VALUES(?, ?) ON CONFLICT(merchant) DO UPDATE SET category = excluded.category').run(key, set);
      for (const p of db.prepare("SELECT id, description FROM fin_transactions WHERE status = 'pending' AND kind IN ('expense', 'refund')").all()) if (merchantKey(p.description) === key) db.prepare('UPDATE fin_transactions SET category = ? WHERE id = ?').run(set, p.id);
    }
  } else if (KINDS.includes(set) && set !== 'expense') {
    // Aktarım seçimi de hatırlanır: kendi hesapların arasındaki para her ekstrede harcama görünmesin
    const key = set === 'transfer' ? merchantKey(row.description) : '';
    if (key) {
      db.prepare("INSERT INTO fin_rules(merchant, category) VALUES(?, 'transfer') ON CONFLICT(merchant) DO UPDATE SET category = 'transfer'").run(key);
      for (const p of db.prepare("SELECT id, description FROM fin_transactions WHERE status = 'pending'").all()) if (merchantKey(p.description) === key) db.prepare("UPDATE fin_transactions SET kind = 'transfer', category = NULL WHERE id = ?").run(p.id);
    }
    db.prepare('UPDATE fin_transactions SET kind = ?, category = ? WHERE id = ?').run(set, set === 'refund' ? row.category || 'diger' : null, id);
  } else throw new Error('Geçersiz kategori');
}
export function removeSpending(id) { open(); db.prepare('DELETE FROM fin_transactions WHERE id = ?').run(id); }

const UPLOADS = path.join(WORKSPACE_DIR, 'uploads');
/** Yalnız sohbete/uygulamaya yüklenen dosyalar: uploads klasörü dışına çıkılamaz (sembolik bağ dahil). */
function uploadPath(rel) {
  let full, root;
  try { full = fs.realpathSync(path.resolve(WORKSPACE_DIR, String(rel))); root = fs.realpathSync(UPLOADS); } catch { throw new Error('Yüklenen dosya bulunamadı'); }
  if (!full.startsWith(root + path.sep)) throw new Error('Yalnız sohbete yüklenen dosya aktarılabilir');
  return full;
}

/**
 * Ekstreyi onay bekleyen kayıt olarak ekler; bütçelere ancak approve() ile girer. Daha önce eklenmiş satırlar atlanır.
 * @param {{path?:string, type?:'card'|'account', rows?:object[], name?:string, total?:number}} a rows yoksa dosya (CSV/XLSX) okunur
 */
export function importStatement({ path: rel = null, type = 'card', rows = null, name = '', total = null }) {
  open();
  if (!['card', 'account'].includes(type)) throw new Error('Ekstre türü geçersiz');
  const file = rel ? uploadPath(rel) : null;
  let skipped = 0, items = rows;
  if (!items?.length) {
    if (!file) throw new Error('Ekstre dosyası ya da satırları gerekli');
    const r = readStatement(fs.readFileSync(file), file, type);
    items = r.rows; skipped = r.skipped;
  }
  if (items.length > 5000) throw new Error('Ekstre çok uzun (en fazla 5.000 satır)');
  items = items.map((x, n) => { try { return cleanItem(x); } catch (e) { throw new Error(`${n + 1}. satır: ${e.message}`, { cause: e }); } });
  const diff = mismatch(items, Number(total));
  items = items.map((i) => (ruleFor(i.description) === 'transfer' ? { ...i, kind: 'transfer', category: null } : i));
  // Aynı gün aynı yerden iki alışveriş olabilir: yalnız kayıtlı olan sayı kadar satır atlanır
  const key = (i) => `${i.date}|${i.amount}|${i.description}`, left = new Map();
  for (const i of items) if (!left.has(key(i))) left.set(key(i), db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE date = ? AND amount = ? AND description = ?').get(i.date, i.amount, i.description).n);
  const fresh = items.filter((i) => { const n = left.get(key(i)); if (n > 0) { left.set(key(i), n - 1); return false; } return true; });
  if (!fresh.length) { dropUpload(file); return { added: 0, duplicates: items.length }; }
  const label = cleanItem({ date: fresh[0].date, amount: 1, description: name || (file ? path.basename(file).replace(/^[a-z0-9]+-/, '') : 'Ekstre') }).description;
  tx(() => {
    const id = Number(db.prepare('INSERT INTO fin_batches(name, file, duplicates, skipped, stated, mismatch) VALUES(?,?,?,?,?,?)').run(label, file ? path.relative(WORKSPACE_DIR, file) : null, items.length - fresh.length, skipped, total > 0 ? total : null, diff).lastInsertRowid);
    for (const i of fresh) insert({ ...i, category: categorize(i) }, id, 'pending');
  });
  const dates = fresh.map((i) => i.date).sort(), n = (k) => fresh.filter((i) => i.kind === k).length;
  // Asistana yalnız özet döner; satırlar ve açıklamalar geri verilmez
  return { added: fresh.length, expenses: n('expense'), refunds: n('refund'), income: n('income'), transfers: n('transfer'), duplicates: items.length - fresh.length, skipped, from: dates[0], to: dates.at(-1), spendingTotal: Math.round(fresh.reduce((a, i) => a + net(i), 0) * 100) / 100, mismatch: diff, status: 'Onay bekliyor: kullanıcı Finansal Durum sekmesinde kontrol edip onaylayacak' };
}
/** Okunamayan ekstrenin kopyası diskte kalmasın (yalnız arayüzden yükleme; asistan aynı dosyayı kendisi okuyabilir). */
export function dropFailed(rel) { try { dropUpload(uploadPath(rel)); } catch { /* geçersiz yol */ } }
function dropUpload(file) { if (file) try { fs.unlinkSync(file); } catch { /* zaten yok */ } }
const batchFile = (id) => { const b = db.prepare('SELECT file FROM fin_batches WHERE id = ?').get(id); if (!b) throw new Error('Kayıt bulunamadı'); try { return b.file ? uploadPath(b.file) : null; } catch { return null; } };
/** Onay: satırlar bütçelere girer, yüklenen dosyanın kopyası silinir. */
export function approve(id) {
  open();
  const file = batchFile(id), month = db.prepare('SELECT MAX(substr(date, 1, 7)) AS m FROM fin_transactions WHERE batch_id = ?').get(id).m;
  tx(() => { db.prepare("UPDATE fin_transactions SET status = 'ok', batch_id = NULL WHERE batch_id = ?").run(id); db.prepare('DELETE FROM fin_batches WHERE id = ?').run(id); });
  dropUpload(file);
  return month;
}
export function discard(id) {
  open();
  const file = batchFile(id);
  tx(() => { db.prepare('DELETE FROM fin_transactions WHERE batch_id = ?').run(id); db.prepare('DELETE FROM fin_batches WHERE id = ?').run(id); });
  dropUpload(file);
}
