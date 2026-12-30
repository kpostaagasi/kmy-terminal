// Yasal uyarılar: metin birebir mi, her ekranda ve içerikten önce mi? Kaynak dosyalar okunur; ağ ve tarayıcı yok.
import fs from 'node:fs';

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const EK3 = 'Burada yer alan yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Yatırım danışmanlığı hizmeti, yetkili kuruluşlar tarafından kişilerin risk ve getiri tercihleri dikkate alınarak kişiye özel sunulmaktadır. Burada yer alan yorum ve tavsiyeler ise genel niteliktedir. Bu tavsiyeler mali durumunuz ile risk ve getiri tercihlerinize uygun olmayabilir. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';
const EK4 = 'Size sunduğum yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Bu tavsiyeler genel nitelikte olup, özel olarak sizin mali durumunuz ile risk ve getiri tercihlerinize uygun olarak hazırlanmadı. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.';

const notes = read('web/js/notes.js'), en = fs.readdirSync(new URL('../web/js/lang/en/', import.meta.url)).map((f) => read(`web/js/lang/en/${f}`)).join('');
assert('EK/3 ve EK/4 metni birebir', notes.includes(`SPK_NOTE = '${EK3}'`) && notes.includes(`CHAT_NOTE = '${EK4}'`));
assert('İngilizce karşılıkları var', en.includes(`'${EK3}':`) && en.includes(`'${EK4}':`));
assert('uyarı sayfasında ve rapor şablonunda aynı metin', read('web/yasal/spk-uyari.md').includes(EK3) && read('web/yasal/spk-uyari.md').includes(EK4) && read('workspace/.claude/skills/rapor-html/SKILL.md').includes(EK3));

const before = (f, a, b) => { const s = read(f), i = s.indexOf(a); return i >= 0 && i < s.indexOf(b, i); };
assert('Portföy: içerikten önce', before('web/js/portfolio-view.js', '${spkTop()}', 'id="pfBody"'));
assert('Terminal: içerikten önce', before('web/js/market-view.js', '${spkTop()}', 'data-page="home"'));
assert('Finansal Durum: içerikten önce', read('web/js/finance-view.js').includes('host.innerHTML = `${spkTop()}'));
assert('Raporlar: içerikten önce', before('web/js/reports-view.js', '${spkTop()}', 'class="report-list"'));
assert('ilk açılış onayı: onay kutusundan önce', before('web/js/onay.js', '${spkTop()}', 'data-onay'));
assert('sohbet: mesajlardan önce EK/4', before('web/js/chat.js', '${t(CHAT_NOTE)}', 'id="chatLog"'));

const pv = read('web/js/portfolio-view.js'), arr = (n) => new RegExp(`${n} = \\[([^\\]]*)\\]`).exec(pv)[1];
const tabs = [...pv.match(/const TABS = (.*);/)[1].matchAll(/\['(\w+)'/g)].map((m) => m[1]);
assert('yeni sekme varsayılan olarak uyarılıdır', tabs.filter((x) => arr('NO_SPK').includes(`'${x}'`)).join() === 'islemler,aktar,ayarlar');
assert('vergi uyarısı: vergi gösteren sekmeler', ['varliklar', 'islemler', 'temettu', 'dengeleme', 'risk', 'aktar', 'ayarlar'].every((x) => arr('TAX_TABS').includes(`'${x}'`)) && pv.includes('taxNote(tot.taxRules)'));
assert('vergi uyarısı GİB’e yönlendirir', ['gib.gov.tr/yardim-ve-kaynaklar', 'dijital.gib.gov.tr', 'VİMER 189'].every((x) => notes.includes(x)));

const TAX_RE = new RegExp(/TAX_RE = \/(.+)\/i;/.exec(notes)[1], 'i');
assert('asistan: vergi yanıtı ayırt edilir', TAX_RE.test('Satışta %17,5 stopaj kesilir') && TAX_RE.test('Yıllık beyanname gerekir') && !TAX_RE.test('Vergi öncesi kâr %20 arttı'));

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
