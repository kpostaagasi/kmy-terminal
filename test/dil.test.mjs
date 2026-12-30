// Dil denetimi: ekrandaki her metnin ve sunucudan ekrana gelen her iletinin İngilizcesi var mı? Kaynak kod çözümlenir; ağ ve tarayıcı yok.
import fs from 'node:fs';
import { parse } from 'acorn'; // eslint ile gelir
import EN, { patterns } from '../web/js/lang/en.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const root = new URL('../', import.meta.url);
const files = (d) => fs.readdirSync(new URL(d, root), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${d}${f.name}/`) : f.name.endsWith('.js') ? [d + f.name] : []));
const ast = (f) => parse(fs.readFileSync(new URL(f, root), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
function walk(n, visit) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) walk(x, visit); return; } if (n.type) visit(n); for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k], visit); }

// ── Arayüz: t('…') ──
const used = new Map(), literal = (x, f) => {
  if (x?.type === 'Literal' && typeof x.value === 'string') used.set(x.value, f);
  else if (x?.type === 'TemplateLiteral' && !x.expressions.length) used.set(x.quasis[0].value.cooked, f);
  else if (x?.type === 'ConditionalExpression') { literal(x.consequent, f); literal(x.alternate, f); }
};
for (const f of files('web/js/').filter((x) => !x.includes('/lang/'))) walk(ast(f), (n) => { if (n.type === 'CallExpression' && n.callee.name === 't') literal(n.arguments[0], f); });
const miss = [...used].filter(([k]) => !(k in EN));
assert('arayüzdeki her metnin İngilizcesi var', used.size > 2000 && !miss.length, miss.map(([k, f]) => `${f} "${k.slice(0, 80)}"`).join(' | '));
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join();
const odd = Object.entries(EN).filter(([k, v]) => typeof v === 'string' && holes(k) !== holes(v));
assert('yer tutucular iki dilde aynı', !odd.length, odd.map(([k]) => k.slice(0, 80)).join(' | '));

// ── Sunucu: hata iletileri ve portföy uyarıları (tx ile çevrilir) ──
const known = (s) => typeof EN[s] === 'string' || patterns.some(([re]) => re.test(s));
/** Şablonların boşluklarına örnek değerler konur; biri çevriliyorsa kalıp var demektir. */
const FILL = ['123', '2026', 'THYAO', 'x y', '2026-01-02'];
const samples = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? [[n.value]]
  : n?.type === 'TemplateLiteral' ? [FILL.map((p) => n.quasis.map((x, i) => x.value.cooked + (i < n.expressions.length ? p : '')).join(''))]
    : n?.type === 'ConditionalExpression' ? [...samples(n.consequent), ...samples(n.alternate)] : []);
// Kullanıcıya genel bir iletiyle sarılarak giden ya da yalnız asistanın gördüğü metinler; ve çeviri gerektirmeyen "TEFAS HTTP 500" biçimi
const INTERNAL = /(xls|memory|mcp-stdio)\.js$/, CODES = /^(HTTP|TEFAS|BLS|TCMB|TÜFE|KAP|İş Yatırım|GitHub)( HTTP)?:? /, lost = [];
for (const f of files('server/').filter((x) => !INTERNAL.test(x))) walk(ast(f), (n) => {
  const list = n.type === 'NewExpression' && n.callee.name === 'Error' ? [n.arguments[0]]
    : n.type === 'CallExpression' && n.callee.name === 'addAudit' ? (n.arguments[0].properties || []).filter((p) => ['title', 'detail', 'action'].includes(p.key?.name)).map((p) => p.value) : [];
  for (const s of list.flatMap(samples)) if (/[a-zçğıöşü]/i.test(s[0]) && !s.some(known) && !(CODES.test(s[0]) && s.length > 1)) lost.push(`${f} "${s[0].slice(0, 90)}"`);
});
const sources = files('server/').flatMap((f) => [...fs.readFileSync(new URL(f, root), 'utf8').matchAll(/(?:source|yahoo): '([^']*\([^']*)'/g)].map((m) => m[1]));
assert('veri kaynağı adlarının İngilizcesi var', sources.length >= 3 && sources.every(known), sources.filter((s) => !known(s)).join(' | '));
assert('sunucu iletilerinin İngilizcesi var', !lost.length, lost.join(' | '));

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
