// Finansal Durum: veri katmanı. Modül varsayılan olarak kapalıdır; tablolar ancak açılınca oluşur.
import { db, tx, getSettings, putSettings, createFinanceTables, FIN_TABLES } from './db.js';
import { VALIDATE, plan } from './finans.js';

const TABLE = { income: 'fin_income_sources', expense: 'fin_expenses', debt: 'fin_debts' };
export const enabled = () => getSettings().financeModule === true;
function open() { if (!enabled()) throw new Error('Finansal Durum kapalı'); createFinanceTables(); }
const table = (kind) => { if (!Object.hasOwn(TABLE, kind)) throw new Error('Geçersiz kayıt türü'); return TABLE[kind]; };

export function enable() { createFinanceTables(); return putSettings({ financeModule: true }); }
/** Kapatır; `wipe` ise tüm finansal veriler tablolarıyla birlikte silinir (geri alınamaz). */
export function disable({ wipe = false } = {}) {
  if (wipe) tx(() => { for (const t of FIN_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`); });
  return putSettings({ financeModule: false });
}

export function overview() {
  open();
  const all = (k, order) => db.prepare(`SELECT * FROM ${TABLE[k]} ORDER BY ${order}`).all();
  const data = {
    income: all('income', 'regular DESC, amount DESC'), expenses: all('expense', 'amount DESC'), debts: all('debt', 'rate DESC, balance DESC'),
    profile: db.prepare('SELECT emergency_target, emergency_current FROM fin_profile WHERE id = 1').get() || { emergency_target: 0, emergency_current: 0 },
  };
  return { ...data, plan: plan(data) };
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
