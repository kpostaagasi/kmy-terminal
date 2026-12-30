// Yasal uyarılar: metin birebir mi, her ekranda var mı, ilk açılışta içerikten önce mi? Kaynak dosyalar okunur; ağ ve tarayıcı yok.
import fs from 'node:fs';
import { TAX_RE, findClaims } from '../web/js/uyum.js';
import { prepareReport } from '../server/rapor-uyum.js';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const EK3 = 'Burada yer alan yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Yatırım danışmanlığı hizmeti, yetkili kuruluşlar tarafından kişilerin risk ve getiri tercihleri dikkate alınarak kişiye özel sunulmaktadır. Burada yer alan yorum ve tavsiyeler ise genel niteliktedir. Bu tavsiyeler mali durumunuz ile risk ve getiri tercihlerinize uygun olmayabilir. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';
const EK4 = 'Size sunduğum yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Bu tavsiyeler genel nitelikte olup, özel olarak sizin mali durumunuz ile risk ve getiri tercihlerinize uygun olarak hazırlanmadı. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';

const notes = read('web/js/notes.js') + read('web/js/uyum.js'), en = fs.readdirSync(new URL('../web/js/lang/en/', import.meta.url)).map((f) => read(`web/js/lang/en/${f}`)).join('');
assert('EK/3 ve EK/4 metni birebir', notes.includes(`SPK_NOTE = '${EK3}'`) && notes.includes(`CHAT_NOTE = '${EK4}'`));
assert('İngilizce karşılıkları var', en.includes(`'${EK3}':`) && en.includes(`'${EK4}':`));
assert('uyarı sayfasında ve rapor şablonunda aynı metin', read('web/yasal/spk-uyari.md').includes(EK3) && read('web/yasal/spk-uyari.md').includes(EK4) && read('workspace/.claude/skills/rapor-html/SKILL.md').includes(EK3));

const before = (f, a, b) => { const s = read(f), i = s.indexOf(a); return i >= 0 && i < s.indexOf(b, i); };
for (const [name, f, body] of [['Portföy', 'portfolio', 'id="pfBody"'], ['Terminal', 'market', 'data-page="home"'], ['Finansal Durum', 'finance', 'data.batches.map(batchCard)'], ['Makro', 'macro', 'id="mkBody"'], ['Raporlar', 'reports', 'class="report-list"']]) {
  assert(`${name}: okunana dek içerikten önce, sonra en altta`, before(`web/js/${f}-view.js`, '${spkTop()}', body) && before(`web/js/${f}-view.js`, body, '${spkEnd()}'));
}
const css = read('web/styles.css');
assert('okunmadan alta inmez, okununca kaybolmaz', css.includes('html.spk-read .spk-top, html:not(.spk-read) .spk-end { display: none; }') && (notes.match(/classList\.add\('spk-read'\)/g) || []).length === 2 && notes.includes("if (localGet('spkRead', false))") && notes.includes("closest?.('[data-spk-read]')"));
assert('ilk açılış onayı: onay kutusundan önce', before('web/js/onay.js', '${spkNote()}', 'data-onay'));
assert('sohbet: mesajlardan önce EK/4', before('web/js/chat.js', '${t(CHAT_NOTE)}', 'id="chatLog"'));

const pv = read('web/js/portfolio-view.js'), arr = (n) => new RegExp(`${n} = \\[([^\\]]*)\\]`).exec(pv)[1];
const tabs = [...pv.match(/const TABS = (.*);/)[1].matchAll(/\['(\w+)'/g)].map((m) => m[1]);
assert('yeni sekme varsayılan olarak uyarılıdır', tabs.filter((x) => arr('NO_SPK').includes(`'${x}'`)).join() === 'islemler,aktar,ayarlar');
assert('vergi uyarısı: vergi gösteren sekmeler', ['varliklar', 'islemler', 'temettu', 'ydvergi', 'dengeleme', 'risk', 'aktar', 'ayarlar'].every((x) => arr('TAX_TABS').includes(`'${x}'`)) && pv.includes('taxNote(tot.taxRules)'));
assert('vergi uyarısı GİB’e yönlendirir', ['gib.gov.tr/yardim-ve-kaynaklar', 'dijital.gib.gov.tr', 'VİMER 189'].every((x) => notes.includes(x)));

assert('asistan: vergi yanıtı ayırt edilir', TAX_RE.test('Satışta %17,5 stopaj kesilir') && TAX_RE.test('Yıllık beyanname gerekir') && !TAX_RE.test('Vergi öncesi kâr %20 arttı'));

// ── Getiri vaadi ve abartı ──
const bad = ['Garanti kazanç sunar', 'Bu fonun getirisi garantilidir', 'THYAO kesinlikle yükselir', 'KESİN YÜKSELECEK', 'Hemen al', 'mutlaka satın alın', 'risksiz kazanç', 'En iyi hisse bu', 'Kaçırılmayacak fırsat', 'Bu fırsatı kaçırmayın', 'guaranteed returns', 'You can’t lose', 'a risk-free profit'];
const good = ['Geçmiş gelecekteki getiriyi garanti etmez', 'Hiçbir getiri garanti değildir', '“Kesin yükselir” denemez', 'risksiz faiz %40', 'Risksiz getiri oranı', 'Garanti BBVA Yatırım raporu', 'en iyi / en kötü ay', 'Hemen altında destek var', 'mutlaka satış stopajını kontrol et', 'returns are not guaranteed', 'no guaranteed returns', 'risk-free rate', 'Kesin hesap için GİB'];
assert('vaat ifadeleri yakalanır', bad.every((x) => findClaims(x).length), bad.filter((x) => !findClaims(x).length).join(' | '));
assert('olumsuz ve teknik kullanım yakalanmaz', good.every((x) => !findClaims(x).length), good.filter((x) => findClaims(x).length).join(' | '));
const walk = (d) => fs.readdirSync(new URL(`../${d}/`, import.meta.url), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(`${d}/${f.name}`) : [`${d}/${f.name}`]));
const files = [...walk('web/js'), ...walk('web/yasal'), ...walk('server'), 'web/index.html', 'README.md'].filter((f) => /\.(js|html|md)$/.test(f) && !/uyum\.js$/.test(f) && f !== 'server/agent-tools.js');
const hits = files.flatMap((f) => read(f).split('\n').flatMap((l, k) => findClaims(l).map((c) => `${f}:${k + 1} ${c}`)));
assert('arayüzde ve sunucu metinlerinde vaat yok', files.length > 60 && hits.length === 0, hits.join(' | '));
assert('sinyal adlarında al/sat dili yok', !/label: '[^']*(?<!\p{L})(al|sat)(?!\p{L})/iu.test(read('server/sinyal-tanim.js')));

// ── Rapor ──
const at = { now: new Date('2026-12-30T09:05:00Z') }, r1 = prepareReport({ title: 'THYAO', content: '<h1>THYAO</h1><p>Analiz</p>' }, at).content;
assert('rapor: uyarı ve zaman başlıktan hemen sonra', r1.startsWith('<h1>THYAO</h1><p class="meta">Hazırlanma: 30.12.2026 12:05</p><div class="callout">') && r1.includes(EK3) && r1.endsWith('<p>Analiz</p>'));
assert('rapor: uyarı varsa yinelenmez', prepareReport({ title: 'x', content: r1 }, at).content.split(EK3).length === 2);
assert('rapor: md ve İngilizce', prepareReport({ title: 'x', format: 'md', content: '# X\nmetin' }, at).content.startsWith('# X\n\nHazırlanma') && prepareReport({ title: 'x', content: '<p>a</p>' }, { ...at, lang: 'en' }).content.includes('Legal notice'));
let rejected = ''; try { prepareReport({ title: 'x', content: '<p>Hisse <b>kesin</b> yükselir</p>' }, at); } catch (e) { rejected = e.message; }
assert('rapor: vaat varsa kaydedilmez, nedeni yazılır', /kesin yükselir/.test(rejected));

// ── Tarih ve kaynak ──
const mv = read('web/js/market-view.js');
assert('SKOR, DEĞER, KARŞ ve Portföy tarih gösterir', (mv.match(/\$\{stampLine\(s, fund\)\}/g) || []).length === 2 && mv.includes("$('#compStamp').innerHTML = `<div") && pv.includes("$('#pfStamp').innerHTML = stampHtml()"));

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
