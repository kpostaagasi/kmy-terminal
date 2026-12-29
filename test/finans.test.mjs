// Finansal Durum: plan hesabı (finans.js) ve veri katmanı (finans-db.js). Geçici veritabanı; ağ yok. Beklenen değerler elle hesaplandı.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.BORSA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-finans-'));
const WS = process.env.BORSA_WORKSPACE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-ws-'));
const { plan, project, VALIDATE, maskDigits } = await import('../server/finans.js');
const { db, FIN_TABLES, BACKUP_TABLES, backupTables, restoreBackup, getSettings } = await import('../server/db.js');
for (const m of ['scheduler', 'signal-watch', 'denetim', 'backtest-run', 'dengeleme-kaynak']) await import(`../server/${m}.js`);
const fin = await import('../server/finans-db.js');

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const near = (a, b, t = 0.01) => a != null && Math.abs(a - b) <= t;
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// ── Plan ──
const X = {
  income: [{ amount: 35000, regular: 1 }, { amount: 5000, regular: 1 }, { amount: 9000, regular: 0 }], expenses: [{ amount: 13000 }, { amount: 17000 }],
  debts: [{ id: 1, name: 'Taksit', balance: 6000, rate: 0, min_payment: 1000 }, { id: 2, name: 'Kart', balance: 20000, rate: 5, min_payment: 2000 }],
  profile: { emergency_target: 45000, emergency_current: 10000 },
};
const p = plan(X);
assert('düzensiz gelir plana katılmaz', p.income === 40000 && p.irregular === 9000);
assert('asgariden artan 7.000 TL faizli borca gider, yatırıma 0', p.minPayments === 3000 && p.extraDebt === 7000 && p.invest === 0 && p.emergency === 0 && p.debtPayments[0].name === 'Kart');
assert('sonraki ay faizi: 11.000 × %5 = 550', near(p.nextInterest, 550));
// Kart: 11.000 → 11.550 → 2.550 → 2.677,50 → 0 (3. ay). Fon: 6.322,50 + 9.000 × 3 → 43.322,50 → 7. ayda dolar, 8.322,50 yatırıma
const j = p.projection;
assert('kart 3. ayda, taksit 6. ayda biter', j.interestDebtFree === 3 && j.allDebtFree === 6, JSON.stringify(j));
assert('acil fon 7. ayda dolar, yatırım 7. ayda başlar', j.emergencyDone === 7 && j.investStart === 7);
assert('toplam faiz 550 + 127,50 = 677,50', near(j.totalInterest, 677.5));
const two = plan({ ...X, debts: [{ id: 1, name: 'A', balance: 3000, rate: 2, min_payment: 500 }, { id: 2, name: 'B', balance: 4000, rate: 4, min_payment: 500 }] });
assert('önce faizi yüksek borç kapanır, artan sonrakine, sonra acil fona', two.debtPayments[0].name === 'B' && two.debtPayments[0].extra === 3500 && two.debtPayments[1].extra === 2500 && two.emergency === 3000 && two.invest === 0);
const free = plan({ ...X, debts: [], profile: { emergency_target: 12000, emergency_current: 10000 } });
assert('borç yok, fona 2.000, yatırıma 8.000', free.emergency === 2000 && free.invest === 8000 && free.projection.investStart === 1);
const bad = plan({ ...X, income: [{ amount: 32000, regular: 1 }] });
assert('gelir yetmezse açık gösterilir, yatırım 0', bad.shortfall === 1000 && bad.invest === 0 && bad.extraDebt === 0);
assert('borç kapanmayacaksa tarih uydurulmaz', project(1000, [{ balance: 100000, rate: 5, min_payment: 1000 }], 0, 0).interestDebtFree === null);
assert('asgari ödeme kalan borcu aşmaz', plan({ ...X, debts: [{ id: 1, name: 'K', balance: 300, rate: 5, min_payment: 2000 }] }).minPayments === 300);
assert('gider girilmeden plan gösterilmez', !plan({ ...X, expenses: [] }).ready);

// ── Doğrulama ──
assert('uzun numara maskelenir', maskDigits('Kart 5400 1234 5678 9012') === 'Kart •••• 9012' && maskDigits('Kira 2026') === 'Kira 2026');
assert('geçersiz değerler reddedilir', throws(() => VALIDATE.income({ name: '', amount: 5 })) && throws(() => VALIDATE.income({ name: 'x', amount: -5 })) && throws(() => VALIDATE.expense({ name: 'x', amount: 5, day: 40 })) && throws(() => VALIDATE.debt({ name: 'x', balance: 5, rate: 0 })));

// ── Sekme ve tablolar ──
const exists = () => FIN_TABLES.filter((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)).length;
assert('varsayılan görünür; ilk kayda kadar tablo oluşmaz, yedekte yok', getSettings().financeModule === true && fin.overview().income.length === 0 && exists() === 0 && !backupTables().some((t) => FIN_TABLES.includes(t)) && BACKUP_TABLES.every((t) => backupTables().includes(t)));
fin.disable();
assert('gizliyken erişim yok', throws(() => fin.overview()) && throws(() => fin.save('income', { name: 'a', amount: 1 })) && throws(() => fin.importStatement({ rows: [{}] })));
fin.enable();
fin.save('income', { name: 'Maaş', amount: 40000, regular: true });
fin.save('expense', { name: 'Kira', amount: 13000, day: 1 });
let o = fin.save('debt', { name: 'Kart', balance: 5000, rate: 4.25, min_payment: 1000 });
o = fin.saveProfile({ emergency_target: 45000, emergency_current: 0 });
assert('açılınca kayıt eklenir ve plan hesaplanır', exists() === FIN_TABLES.length && o.plan.extraDebt === 4000 && o.plan.emergency === 22000);
o = fin.save('debt', { name: 'Kart', balance: 2000, rate: 4.25, min_payment: 1000 }, o.debts[0].id);
assert('düzenleme', o.debts.length === 1 && o.debts[0].balance === 2000 && throws(() => fin.save('debt', { name: 'x', balance: 1, rate: 1 }, 999)));
assert('bilinmeyen tür reddedilir', throws(() => fin.save('transactions', { name: 'x', amount: 1 })) && throws(() => fin.remove('constructor', 1)));

const dump = Object.fromEntries(backupTables().map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
fin.disable();
assert('gizlenince veri korunur', throws(() => fin.overview()) && exists() === FIN_TABLES.length && fin.enable().financeModule && fin.overview().income.length === 1);
const noFin = Object.fromEntries(Object.entries(dump).filter(([k]) => !FIN_TABLES.includes(k)));
restoreBackup(noFin);
assert('finansal veri içermeyen yedek mevcut kayıtları silmez', fin.overview().income.length === 1);
fin.disable({ wipe: true });
assert('silince tablolar da kalkar', exists() === 0 && getSettings().financeModule === false);
restoreBackup(dump);
assert('yedekten geri gelir', exists() === FIN_TABLES.length && fin.overview().debts[0].balance === 2000);

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
