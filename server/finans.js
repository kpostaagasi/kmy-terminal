// Finansal Durum: aylık plan ve "yatırıma ayrılabilir tutar". Saf mantık: ağ ve veritabanı yok (finans-db.js).
// Öncelik sırası: sabit giderler ve asgari ödemeler → faizli borç (en yüksek faiz önce) → acil fon → yatırım.

const sum = (a, k) => a.reduce((x, y) => x + (Number(y[k]) || 0), 0);
const EPS = 0.005;

/** Ad içine yazılmış kart/hesap/kimlik numarası saklanmaz: yalnız son 4 hane kalır. */
export const maskDigits = (s) => String(s).replace(/\d(?:[\s-]?\d){9,}/g, (m) => `•••• ${m.replace(/\D/g, '').slice(-4)}`);

const num = (v, lo, hi, msg) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < lo || n > hi) throw new Error(msg); return n; };
const name = (v) => { const s = maskDigits(String(v ?? '').trim()).slice(0, 80); if (!s) throw new Error('Ad boş olamaz'); return s; };
const day = (v) => (v == null || v === '' ? null : Math.trunc(num(v, 1, 31, 'Ayın günü 1–31 arasında olmalı')));
const amount = (v) => num(v, 0.01, 1e12, 'Tutar 0’dan büyük olmalı');

export const VALIDATE = {
  income: (x) => ({ name: name(x.name), amount: amount(x.amount), day: day(x.day), regular: x.regular === false || x.regular === 0 ? 0 : 1 }),
  expense: (x) => ({ name: name(x.name), amount: amount(x.amount), day: day(x.day) }),
  debt: (x) => {
    const r = { name: name(x.name), balance: amount(x.balance), rate: num(x.rate === '' || x.rate == null ? 0 : x.rate, 0, 100, 'Aylık faiz 0–100 arasında olmalı'), min_payment: num(x.min_payment === '' || x.min_payment == null ? 0 : x.min_payment, 0, 1e12, 'Asgari ödeme geçersiz'), day: day(x.day) };
    if (!r.rate && !r.min_payment) throw new Error('Faizsiz borçta aylık taksit tutarı gerekli');
    return r;
  },
  profile: (x) => ({ emergency_target: num(x.emergency_target || 0, 0, 1e12, 'Acil fon tutarı geçersiz'), emergency_current: num(x.emergency_current || 0, 0, 1e12, 'Acil fon tutarı geçersiz') }),
};

/** Bir ayın bütçesini öncelik sırasıyla dağıtır. `left` < 0 ise asgari ödemelere yetmiyor demektir. */
function allocate(budget, debts, gap) {
  const pays = debts.map((d) => ({ d, min: Math.min(d.balance, d.min_payment), extra: 0 }));
  let left = budget - pays.reduce((a, p) => a + p.min, 0);
  if (left < 0) return { pays, left, emergency: 0, invest: 0 };
  for (const p of pays.filter((x) => x.d.rate > 0).sort((a, b) => b.d.rate - a.d.rate)) { p.extra = Math.min(left, p.d.balance - p.min); left -= p.extra; }
  const emergency = Math.min(left, Math.max(0, gap));
  return { pays, left, emergency, invest: left - emergency };
}

/**
 * Her ay aynı gelir ve giderle ileriye bakış. Ay içinde ödeme yapılır, kalan borca ay sonunda faiz işler.
 * Aylar 1'den başlar (1 = bu ay). Sonuca 50 yılda ulaşılamıyorsa ilgili alan null kalır.
 */
export function project(budget, debts, target, current, max = 600) {
  let ds = debts.map((d) => ({ ...d })), fund = current, interest = 0;
  const out = { interestDebtFree: ds.some((d) => d.rate > 0) ? null : 0, allDebtFree: ds.length ? null : 0, emergencyDone: fund >= target ? 0 : null, investStart: null, totalInterest: 0 };
  for (let m = 1; m <= max; m++) {
    const a = allocate(budget, ds, target - fund);
    if (a.left < 0) return { ...out, totalInterest: null, short: m };
    fund += a.emergency;
    ds = a.pays.map((p) => ({ ...p.d, balance: p.d.balance - p.min - p.extra })).filter((d) => d.balance > EPS);
    if (out.interestDebtFree == null && !ds.some((d) => d.rate > 0)) out.interestDebtFree = m;
    if (out.allDebtFree == null && !ds.length) out.allDebtFree = m;
    if (out.emergencyDone == null && fund >= target - EPS) out.emergencyDone = m;
    if (out.investStart == null && a.invest > EPS) out.investStart = m;
    for (const d of ds) { const i = d.balance * (d.rate / 100); interest += i; d.balance += i; }
    if (out.allDebtFree != null && out.emergencyDone != null && out.investStart != null) break;
  }
  return { ...out, totalInterest: out.interestDebtFree == null ? null : interest, short: null };
}

/** @param {{income:object[], expenses:object[], debts:object[], profile:{emergency_target:number, emergency_current:number}}} x */
export function plan({ income, expenses, debts, profile }) {
  const regular = sum(income.filter((i) => i.regular), 'amount'), irregular = sum(income.filter((i) => !i.regular), 'amount');
  const fixed = sum(expenses, 'amount'), budget = regular - fixed;
  const target = profile.emergency_target || 0, current = profile.emergency_current || 0;
  const a = allocate(budget, debts, target - current);
  return {
    ready: income.length > 0 && expenses.length > 0,
    income: regular, irregular, expenses: fixed, minPayments: a.pays.reduce((x, p) => x + p.min, 0),
    shortfall: a.left < 0 ? -a.left : 0,
    debtTotal: sum(debts, 'balance'),
    debtPayments: a.pays.map((p) => ({ id: p.d.id, name: p.d.name, rate: p.d.rate, min: p.min, extra: p.extra })).sort((x, y) => y.rate - x.rate),
    extraDebt: a.pays.reduce((x, p) => x + p.extra, 0),
    emergency: a.emergency, emergencyGap: Math.max(0, target - current), emergencyMonths: fixed > 0 ? current / fixed : null,
    invest: a.invest,
    nextInterest: a.pays.reduce((x, p) => x + (p.d.balance - p.min - p.extra) * (p.d.rate / 100), 0),
    projection: budget > 0 ? project(budget, debts, target, current) : null,
  };
}
