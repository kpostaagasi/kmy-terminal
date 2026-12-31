---
name: rapor-html
description: Analizleri Raporlar paneline okunaklı HTML rapor olarak kaydetme şablonu. Rapor, özet belge, "kaydet" istendiğinde.
---

# HTML rapor şablonu

`mcp__borsa__save_report` ile `format: "html"` gönder. `<html>` etiketi olmadan yalnızca gövde içeriği verirsen terminalin rapor stili (`/report.css`) otomatik uygulanır. Kullanılabilir sınıflar:

- `.meta` — başlık altı bilgi satırı
- `.kpis > .kpi > .l + .v` — öne çıkan rakam kartları
- `table` + `td.num` — sayısal tablolar (sağa hizalı)
- `.up` / `.down` — pozitif/negatif renk
- `.callout`, `.callout.risk` — vurgu kutuları
- `.disclaimer` — alt not
- Yasal uyarı (`.callout`) raporun EN BAŞINDA, başlıktan hemen sonra, gövdeyle aynı yazı boyutunda ve aşağıdaki metinle birebir yer alır; kısaltma, yeniden yazma. Rapor vergi rakamı içeriyorsa sona "Vergi bilgileri genel niteliktedir, hata içerebilir ve vergi danışmanlığı değildir. Ayrıntı: gib.gov.tr" ekle.

```html
<div class="callout"><b>Yasal Uyarı:</b> Burada yer alan yatırım bilgi, yorum ve tavsiyeleri yatırım danışmanlığı kapsamında değildir. Yatırım danışmanlığı hizmeti, yetkili kuruluşlar tarafından kişilerin risk ve getiri tercihleri dikkate alınarak kişiye özel sunulmaktadır. Burada yer alan yorum ve tavsiyeler ise genel niteliktedir. Bu tavsiyeler mali durumunuz ile risk ve getiri tercihlerinize uygun olmayabilir. Bu nedenle, sadece burada yer alan bilgilere dayanılarak yatırım kararı verilmesi beklentilerinize uygun sonuçlar doğurmayabilir.</div>
```

## İskelet

```html
<h1>ASELS — Kapsamlı Analiz</h1>
<p class="meta">23.09.2026 · Fiyat 380,50 TL (Yahoo, gecikmeli) · Hazırlayan: Borsa Terminali ajanı</p>

<div class="callout"><b>Özet görüş:</b> …tek paragraf…</div>

<div class="kpis">
  <div class="kpi"><div class="l">Piyasa değeri</div><div class="v">…</div></div>
  <div class="kpi"><div class="l">F/K</div><div class="v">…</div></div>
</div>

<h2>1. İş modeli</h2> …
<h2>2. Finansallar</h2> <table>…</table>
<h2>3. Değerleme</h2> …
<h2>4. Teknik görünüm</h2> …
<h2>5. Katalizörler ve riskler</h2> <div class="callout risk">…</div>
<h2>6. Senaryolar</h2> <table>…</table>

<p class="disclaimer">Bu rapor bilgilendirme amaçlıdır; yatırım tavsiyesi değildir. Veriler: …</p>
```

## Grafikler
Harici kütüphane yok; basit grafikleri satır içi SVG ile çiz (çizgi için `<polyline>`, çubuk için `<rect>`). Eksen etiketlerini ve birimi yaz. `viewBox` kullan, sabit genişlik verme.

## Kurallar
- Her tabloda veri kaynağı ve tarih; fiyatlarda saat de. Tahmin ve hedef içeren raporda "Varsayımlar" tablosu bulunur.
- Getiri vaadi ve abartı yok ("garanti", "kesin yükselir", "en iyi hisse"); `save_report` böyle raporu reddeder.
- Sayılar Türkçe biçimde (1.234,56), yüzdeler işaretli (+3,2%).
- Rapor başlığı kısa ve sembol içersin; `symbols` alanını doldur.
