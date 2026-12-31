# kmy terminal — Gizlilik Politikası (TASLAK)

> **Taslak.** KVKK (6698 sayılı Kanun) uyumu için yayından önce hukuki gözden geçirme gerekir. Sürüm: beta-1 · Ekim 2026

- **Yerel öncelikli.** Portföyünüz, izleme listeniz, notlarınız, tez kartlarınız, Finansal Durum kayıtlarınız (gelir, gider, borç, harcama) ve ayarlarınız **yalnız kendi bilgisayarınızda** (yerel SQLite dosyası) saklanır. Geliştiriciye gönderilmez.
- **Hesap yok.** Uygulama kullanıcı hesabı, telemetri veya reklam takibi içermez.
- **Dış istekler.** Piyasa verisi için uygulama doğrudan veri kaynaklarına (KAP, TCMB, TEFAS, Yahoo Finance, OECD, TÜİK, ABD resmî kurumları, haber RSS'leri vb.) istek atar; bu kaynaklar IP adresinizi kendi politikalarına göre görebilir.
- **Güncelleme kontrolü.** Uygulama açılışta yeni sürüm olup olmadığını öğrenmek için GitHub'a (api.github.com) istek atar; bu istekte kişisel veri gönderilmez. Ayarlar › Hakkında › Sürüm notları bölümünden kapatılabilir.
- **Yapay zekâ.** Sohbet özelliğini kullanırsanız mesajlarınız ve gerekli bağlam, **sizin seçtiğiniz** yapay zekâ sağlayıcısına (ör. Anthropic, OpenAI) kendi hesabınız üzerinden gönderilir. Bu sağlayıcıların gizlilik politikaları geçerlidir. Portföyünüzü ya da tez kartınızı asistana sorduğunuzda ilgili bilgiler de gönderilir.
- **Banka ekstresi.** CSV, XLS ve XLSX ekstreler yalnız bilgisayarınızda okunur. PDF ya da fotoğraf ekstreyi sohbete eklerseniz dosya **olduğu gibi** yapay zekâ sağlayıcınıza gider; kart, hesap ve kimlik numaralarını önce kapatın.
- **Yedek dosyası.** Dışa aktarılan yedek şifrelenmez ve Finansal Durum kayıtlarınızı da içerir; güvenli bir yerde saklayın.
- **Kayıt ve geri bildirim.** Uygulamada ve tanıtım sayfasında kayıt formu yoktur; e-posta veya iletişim bilgisi toplanmaz. Geri bildirim isteğe bağlı olarak GitHub Issues üzerinden, GitHub'ın kendi koşullarıyla verilir.
- **Silme.** Verilerinizi uygulama veri klasörünü silerek tamamen kaldırabilirsiniz.
- **İletişim / KVKK başvurusu:** **[KAMİL DOLDURACAK: veri sorumlusunun adı-soyadı ve KVKK başvuru e-posta adresi]**.
