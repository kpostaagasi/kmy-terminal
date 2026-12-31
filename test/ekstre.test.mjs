// Ekstre okuma (ekstre.js) ve aktarma (finans-db.js). Geçici klasörler; ağ yok; tüm veriler uydurma.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.BORSA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-ekstre-'));
const WS = process.env.BORSA_WORKSPACE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kmy-ws-'));
const E = await import('../server/ekstre.js');
const { db } = await import('../server/db.js');
const fin = await import('../server/finans-db.js');
const { authorizeSdkTool, AUTO_TOOLS, WRITE_TOOLS, runTool } = await import('../server/agent-tools.js');

let pass = 0, fail = 0;
function assert(name, cond, detail = '') { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); }
const eq = (name, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); assert(name, x === y, x === y ? '' : `${x} ≠ ${y}`); };
const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

// ── Sayı ve tarih ──
eq('tutarlar', ['1.234,56 TL', '-1,234.56', '1234.5', '(250,00)', '250,00-', '₺1.250', '12.345.678,90', 'abc', '', 0.1].map(E.parseAmount), [1234.56, -1234.56, 1234.5, -250, -250, 1250, 12345678.9, null, null, 0.1]);
eq('tarihler', ['03.12.2026', '3/12/26', '2026-12-03', '31.02.2026', 'Toplam', 46359].map(E.parseDate), ['2026-12-03', '2026-12-03', '2026-12-03', null, null, '2026-12-03']);
eq('kategori önerisi', ['MİGROS TİC. A.Ş. 1234', 'ŞOK MARKET', 'GETİR YEMEK', 'İSTANBULKART DOLUM', 'KREDİ FAİZİ', 'SPOTIFY P1234', 'BİLİNMEYEN YER'].map(E.guessCategory), ['market', 'market', 'yemek', 'ulasim', null, 'fatura', null].map((x, i) => (i === 4 ? 'banka' : x)));

eq('kelime içi eşleşme olmaz', ['HEPSIBURADA 2/6 TAKSIT', 'BİTAKSİ', 'TAKSİ 34', 'VİSKİ BAR', 'ŞOK-1123 KADIKÖY', 'MARKETPLACE X', 'GETİR', 'ECZANESİ YILDIZ', 'D&R', 'H&M'].map(E.guessCategory), ['alisveris', 'ulasim', 'ulasim', null, 'market', null, 'market', 'saglik', 'egitim', 'giyim']);

// ── Kart CSV'si: çoğunluk artı → harcama ──
const card = 'Kart ekstresi;;\nKart No;5400 1234 5678 9012;\nİşlem Tarihi;Açıklama;Tutar (TL)\n03.12.2026;MİGROS TİC. A.Ş. 1234 İSTANBUL;1.250,40\n03.12.2026;KAHVE DÜNYASI;95,00\n03.12.2026;KAHVE DÜNYASI;95,00\n04.12.2026;ZARA İADE;-400,00\n05.12.2026;ÖDEMENİZ İÇİN TEŞEKKÜR EDERİZ;-5.000,00\n06.12.2026;ÖRNEK DÜKKAN 5400123456789012;600,00\n;Toplam;2.040,40\n';
const r = E.readStatement(Buffer.from(card), 'x.csv', 'card');
eq('kart: türler', r.rows.map((x) => x.kind), ['expense', 'expense', 'expense', 'refund', 'transfer', 'expense']);
assert('toplam satırı atlanır', r.skipped === 1);
eq('harcamayı eksi yazan kart', E.readStatement(Buffer.from('Tarih,Açıklama,Tutar\n03.12.2026,A,-10\n04.12.2026,B,-20\n05.12.2026,C,5\n'), 'x.csv', 'card').rows.map((x) => x.kind), ['expense', 'expense', 'refund']);
const few = (s) => E.readStatement(Buffer.from(`Tarih;Açıklama;Tutar\n${s.map(([d, v]) => `03.12.2026;${d};${v}`).join('\n')}\n`), 'x.csv', 'card').rows.map((x) => x.kind);
eq('az harcamalı ay: ödeme ve iade çoğunlukta', few([['ŞOK MARKET', '1.486,75'], ['H&M İADE', '-749,90'], ['ÖDEMENİZ İÇİN TEŞEKKÜRLER', '-6.250,40']]), ['expense', 'refund', 'transfer']);
eq('aynı ay, harcamayı eksi yazan kart', few([['ŞOK MARKET', '-1.486,75'], ['H&M İADE', '749,90'], ['ÖDEMENİZ İÇİN TEŞEKKÜRLER', '6.250,40']]), ['expense', 'refund', 'transfer']);
const enc = Buffer.from('Tarih;A\xe7\xfdklama;Tutar\n03.12.2026;\xdeOK MARKET;-10,00\n04.12.2026;MAA\xde;100,00\n05.12.2026;KRED\xdd KARTI \xd6DEMES\xdd;-50,00\n', 'latin1');
eq('hesap + Windows-1254 kodlaması', E.readStatement(enc, 'x.csv', 'account').rows.map((x) => [x.description, x.kind]), [['ŞOK MARKET', 'expense'], ['MAAŞ', 'income'], ['KREDİ KARTI ÖDEMESİ', 'transfer']]);
eq('borç/alacak sütunları', E.readStatement(Buffer.from('Tarih;Açıklama;Borç;Alacak\n03.12.2026;KİRA;13.000,00;\n04.12.2026;BURS;;5.000,00\n'), 'x.csv', 'account').rows.map((x) => [x.amount, x.kind]), [[13000, 'expense'], [5000, 'income']]);
assert('sütun yoksa uydurmaz', /sütunları bulunamadı/.test(err(() => E.readStatement(Buffer.from('a;b\n1;2'), 'x.csv', 'card'))) && /asistan sohbetine/.test(err(() => E.readStatement(Buffer.from('%PDF'), 'x.pdf', 'card'))));

// ── XLSX (en küçük geçerli paket) ──
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), z = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}
const xlsx = zip({
  'xl/sharedStrings.xml': '<sst><si><t>Tarih</t></si><si><t>Açıklama</t></si><si><t>Tutar</t></si><si><r><t>H&amp;M </t></r><r><t>MAĞAZA</t></r></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>46359</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"/><c r="D2"><v>749.9</v></c></row></sheetData></worksheet>',
});
eq('XLSX: paylaşılan metin, boş hücre, Excel tarihi', E.readStatement(xlsx, 'x.xlsx', 'card').rows, [{ date: '2026-12-03', description: 'H&M MAĞAZA', amount: 749.9, kind: 'expense' }]);
assert('bozuk XLSX reddedilir', /okunamadı/.test(err(() => E.xlsxRows(Buffer.from('bozuk')))) && /okunamadı/.test(err(() => E.xlsxRows(xlsx.subarray(40)))));

// ── XLS (BIFF8): Garanti ve İş Bankası hesap hareketleri düzeni, uydurma veriler ──
const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return b; };
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
const rec = (t, ...d) => { const b = Buffer.concat(d); return Buffer.concat([u16(t, b.length), b]); };
const dbl = (x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); return b; };
/** split: SST'deki ilk metnin kaçıncı harfinden sonra CONTINUE kaydına taşacağı */
function biff(rows, { split = 0, extra = [] } = {}) {
  const strs = [], cells = [];
  rows.forEach((r, y) => r.forEach((v, x) => {
    if (typeof v === 'number') cells.push(Number.isInteger(v) ? rec(0x27e, u16(y, x, 0), u32((v << 2) | 2)) : rec(0x203, u16(y, x, 0), dbl(v)));
    else if (v) { strs.push(v); cells.push(rec(0xfd, u16(y, x, 0), u32(strs.length - 1))); }
  }));
  const one = (s) => Buffer.concat([u16(s.length), Buffer.from([1]), Buffer.from(s, 'utf16le')]);
  const all = Buffer.concat(strs.map(one)), cut = 3 + split * 2;
  const sst = split ? [rec(0xfc, u32(strs.length, strs.length), all.subarray(0, cut)), rec(0x3c, Buffer.from([1]), all.subarray(cut))] : [rec(0xfc, u32(strs.length, strs.length), all)];
  const bof = (t) => rec(0x809, u16(0x600, t, 0, 0), u32(0, 0)), sheet = Buffer.concat([bof(0x10), ...cells, rec(0x0a)]);
  const globals = (at) => Buffer.concat([bof(5), ...extra, rec(0x85, u32(at), Buffer.from([0, 0, 1, 0, 65])), ...sst, rec(0x0a)]);
  return Buffer.concat([globals(globals(0).length), sheet]);
}
/** OLE2 kabı; mini: küçük dosyalardaki 64 baytlık sektör düzeni */
function ole(stream, mini) {
  const pad = (b, n) => Buffer.concat([b, Buffer.alloc((n - (b.length % n)) % n)]), E = 0xfffffffe, F = 0xffffffff;
  if (!mini && stream.length < 4096) stream = Buffer.concat([stream, Buffer.alloc(4096 - stream.length)]);
  const body = pad(stream, 512), n = body.length / 512, chain = (from, k) => Array.from({ length: k }, (_, i) => (i === k - 1 ? E : from + i + 1));
  const ent = (name, type, start, size) => { const b = Buffer.alloc(128); b.write(name, 'utf16le'); b.writeUInt16LE(name.length * 2 + 2, 64); b[66] = type; b.writeUInt32LE(start >>> 0, 116); b.writeUInt32LE(size, 120); return b; };
  const fat = [0xfffffffd, E, E, ...chain(3, n)], k = Math.ceil(stream.length / 64); // 0 FAT, 1 dizin, 2 mini FAT, 3+ veri
  const dir = pad(Buffer.concat([ent('Root Entry', 5, mini ? 3 : E, mini ? body.length : 0), ent('Workbook', 2, mini ? 0 : 3, stream.length)]), 512);
  const fill = (a) => u32(...a, ...new Array(128 - a.length).fill(F));
  const h = Buffer.concat([u32(0xe011cfd0, 0xe11ab1a1), Buffer.alloc(16), u16(0x3e, 3, 0xfffe, 9, 6), Buffer.alloc(10), u32(1, 1, 0, 4096, mini ? 2 : E, mini ? 1 : 0, E, 0, 0), ...new Array(108).fill(u32(F))]);
  return Buffer.concat([h, fill(fat), dir, fill(mini ? chain(0, k) : []), body]);
}
const garanti = [['Hesap', '0000-0000000'], ['Bakiye', '0,00 TL'], [], ['Tarih', 'Açıklama', 'Etiket', 'Tutar', 'Bakiye', 'Dekont No'], ['03/12/2026', 'ŞOK MARKET', 'Alışveriş', -486.75, 1000.5, '99'], ['04/12/2026', 'BURS ÖDEMESİ', 'Diğer', 5000, 6000.5, '98'], ['05/12/2026', 'KK TAHSİLAT', 'Diğer', -1200, 4800.5, '97']];
const isb = [['HESAP ÖZETİ'], [], ['Tarih/Saat', 'Valör', 'Kanal/Şube', 'İşlem Tutarı*', 'Bakiye', 'Ek Hesap\nBakiyesi', 'İşlem', 'İşlem Tipi', 'Açıklama', '', 'Referans'], ['04/12/2026-10:42:00', '04/12/2026', 'İnternet', -669.71, 58.71, 0, 'OD', 'ÖDEME', 'ELEKTRİK FATURASI', '', '95'], ['05/12/2026-23:59:59', '05/12/2026', 'Mobil', -250, 8.71, 0, 'FA', 'FAST', 'AYŞE ÖRNEK FAST', '', '94'], ['06/12/2026-09:00:00', '06/12/2026', 'Şube', -40, 1.71, 0, 'OD', 'ÖDEME', '', '', '93'], [], ["(*) Çekilen tutar '-' ile gösterilmiştir."]];
const pick = (x) => x.rows.map((i) => [i.date, i.description, i.amount, i.kind]);
for (const [name, mini, split] of [['küçük dosya', true, 0], ['büyük dosya', false, 0], ['taşan metin tablosu', false, 3]]) {
  eq(`Garanti .xls (${name})`, pick(E.readStatement(ole(biff(garanti, { split }), mini), 'h.xls', 'account')), [['2026-12-03', 'ŞOK MARKET', 486.75, 'expense'], ['2026-12-04', 'BURS ÖDEMESİ', 5000, 'income'], ['2026-12-05', 'KK TAHSİLAT', 1200, 'transfer']]);
}
const isRead = E.readStatement(ole(biff(isb), false), 'h.xls', 'account');
eq('İş Bankası .xls: metin Açıklama sütunundan, boşsa işlem tipinden', pick(isRead), [['2026-12-04', 'ELEKTRİK FATURASI', 669.71, 'expense'], ['2026-12-05', 'AYŞE ÖRNEK FAST', 250, 'expense'], ['2026-12-06', 'ÖDEME', 40, 'expense']]);
assert('bozuk ve parolalı .xls', /okunamadı/.test(err(() => E.readStatement(ole(biff(garanti), false).subarray(0, 1500), 'h.xls', 'account'))) && /parolalı/.test(err(() => E.readStatement(ole(biff(garanti, { extra: [rec(0x2f, u16(1))] }), false), 'h.xls', 'account'))));
eq('.xls adlı HTML tablo', pick(E.readStatement(Buffer.from('<html><table><tr><td colspan="3">Hesap</td></tr><tr><th>Tarih</th><th>A&#231;ıklama</th><th>Tutar</th></tr><tr><td>03/12/2026</td><td>D&amp;R&nbsp;KİTAP</td><td>-1.250,00 TL</td></tr></table></html>'), 'h.xls', 'account')), [['2026-12-03', 'D&R KİTAP', 1250, 'expense']]);
eq('devreden bakiye hareket sayılmaz', E.tableToItems([['Tarih', 'Açıklama', 'Tutar'], ['03.12.2026', 'BİR ÖNCEKİ HESAP ÖZETİ BAKİYENİZ', '900,00'], ['04.12.2026', 'MİGROS', '10,00']], 'card').rows.map((x) => x.amount), [10]);

// ── Aktarma, onay, mükerrer ──
const up = (name, body) => { const p = path.join(WS, 'uploads', '2026-12-29'); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, name), body); return `uploads/2026-12-29/${name}`; };
const f1 = up('abc-kart.csv', card);
const a = fin.importStatement({ path: f1, type: 'card' });
eq('özet: 4 harcama, 1 iade, 1 aktarım; toplam 1.640,40', [a.added, a.expenses, a.refunds, a.transfers, a.spendingTotal], [6, 4, 1, 1, 1640.4]);
assert('asistana satır ve açıklama dönmez', !/MİGROS|KAHVE/.test(JSON.stringify(a)));
let o = fin.overview();
assert('onaydan önce bütçeye girmez', o.spending.total === 0 && o.batches.length === 1 && o.batches[0].items.length === 6);
assert('kart numarası maskelenir', o.batches[0].items.some((i) => i.description === 'ÖRNEK DÜKKAN •••• 9012') && !JSON.stringify(o).includes('5400123456789012'));
const odd = o.batches[0].items.find((i) => i.description.startsWith('ÖRNEK'));
assert('kategorisi bilinmeyen üstte ve Diğer', o.batches[0].items[0].id === odd.id && odd.category === 'diger');
fin.updateSpending(odd.id, 'giyim');
fin.setBudget('market', 1000); fin.setBudget('giyim', 500);
o = fin.overview(fin.approve(o.batches[0].id));
const cat = (k) => o.spending.byCategory.find((c) => c.category === k);
assert('onaydan sonra: market 1.250,40 / 1.000; giyim 600 − 400 = 200', cat('market').spent === 1250.4 && cat('market').budget === 1000 && cat('giyim').spent === 200 && o.spending.month === '2026-12');
assert('borç ödemesi harcama sayılmaz', Math.abs(o.spending.total - 1640.4) < 0.001);
assert('onayda yüklenen kopya silinir', !fs.existsSync(path.join(WS, f1)) && o.batches.length === 0);
eq('aynı ekstre ikinci kez eklenmez', fin.importStatement({ path: up('abc-kart.csv', card), type: 'card' }), { added: 0, duplicates: 6 });
const b = fin.importStatement({ type: 'card', name: 'Ocak', total: 300, rows: [{ date: '2026-12-03', description: 'KAHVE DÜNYASI', amount: 95, kind: 'expense' }, { date: '2027-01-02', description: 'ÖRNEK DÜKKAN 77', amount: 200, kind: 'expense', category: 'saglik' }] });
assert('satırla aktarım: eski satır atlanır, 5 TL fark bildirilir', b.added === 1 && b.duplicates === 1 && b.mismatch === -5);
assert('düzeltilen satıcı hatırlanır (asistanın önerisinden önce gelir)', fin.overview().batches[0].items[0].category === 'giyim');
fin.discard(fin.overview().batches[0].id);
assert('vazgeçilince silinir', fin.overview().batches.length === 0 && db.prepare("SELECT COUNT(*) AS n FROM fin_transactions WHERE status = 'pending'").get().n === 0);
const own = (date) => fin.importStatement({ type: 'account', rows: [{ date, description: 'AYŞE ÖRNEK FAST', amount: 250, kind: 'expense' }] });
own('2026-10-05'); fin.updateSpending(fin.overview().batches[0].items[0].id, 'transfer');
assert('kendi hesaba aktarım bir kez işaretlenince sonraki ekstrede hatırlanır', own('2026-10-06').transfers === 1 && fin.overview().batches.every((x) => x.total === 0));
for (const x of fin.overview().batches) fin.discard(x.id);
eq('elle harcama', [fin.addSpending({ date: '2026-11-10', description: 'BİM', amount: 50 }), fin.overview('2026-11').spending.byCategory[0].category], ['2026-11', 'market']);
assert('geçersiz satır hepsini durdurur, yarım kayıt kalmaz', /2\. satır/.test(err(() => fin.importStatement({ type: 'card', rows: [{ date: '2026-12-01', description: 'a', amount: 1 }, { date: 'x', description: 'b', amount: 1 }] }))) && fin.overview().batches.length === 0);

// ── Dosya güvenliği ──
fs.writeFileSync(path.join(WS, 'gizli.csv'), card);
fs.symlinkSync(path.join(WS, 'gizli.csv'), path.join(WS, 'uploads', 'bag.csv'));
assert('uploads dışı ve sembolik bağ reddedilir', ['gizli.csv', 'uploads/../gizli.csv', path.join(WS, 'gizli.csv'), 'uploads/bag.csv', 'uploads/yok.csv'].every((p) => err(() => fin.importStatement({ path: p, type: 'card' }))));

// ── Asistan izni ──
assert('ekstre aracı onay ister', WRITE_TOOLS.includes('import_statement') && !AUTO_TOOLS.includes('import_statement'));
assert('SDK onayından sonra çalışır; plan modunda çalışmaz', authorizeSdkTool('import_statement', { mode: 'default' }).allow && authorizeSdkTool('add_transaction', { mode: 'default' }).allow && !authorizeSdkTool('import_statement', { mode: 'plan' }).allow);
const viaTool = await runTool('import_statement', { type: 'account', rows: [{ date: '2027-01-05', description: 'A101', amount: 80, kind: 'expense' }] }, () => {});
assert('araç üzerinden aktarım', viaTool.added === 1);

fs.mkdirSync(path.join(WS, 'uploads'), { recursive: true }); fs.writeFileSync(path.join(WS, 'uploads', 'b.xls'), 'x'); fs.writeFileSync(path.join(WS, 'disari.txt'), 'x');
fin.dropFailed('uploads/b.xls'); fin.dropFailed('disari.txt'); fin.dropFailed(undefined);
assert('okunamayan ekstrenin kopyası silinir, uploads dışına dokunulmaz', !fs.existsSync(path.join(WS, 'uploads', 'b.xls')) && fs.existsSync(path.join(WS, 'disari.txt')));

console.log(`\n${pass} geçti, ${fail} başarısız`);
if (fail) process.exit(1);
