# AkıllıWord

Microsoft Office'e ihtiyaç duymadan çalışan, gerçek **.docx** okuyup yazan, sayfa düzenli kelime işlemci.
Web (PWA), Windows (.exe) ve Android (.apk) olarak aynı kod tabanından yayınlanır.

**Web sürümü:** https://hamzakivrak.github.io/akilliword

## Özellikler

- **Gerçek Word dosyaları:** .docx açma/kaydetme (başlıklar, listeler, tablolar, resimler, üst/alt bilgi, sayfa numaraları, yorumlar, değişiklik izleme). .doc/.pdf/.txt/.html/.md içe aktarma; .docx/.html/.md/.txt dışa aktarma.
- **Otomatik sayfa akışı:** metin sayfa sınırında sonraki sayfaya geçer; Word dosyası gerçek sayfa düzeniyle açılır. Cetvelden kenar boşlukları sürüklenir.
- **Üst bilgi / alt bilgi / antet:** sayfadaki alana tıklayıp düzenleme, logo ekleme ve boyutlandırma, ilk sayfaya farklı antet, sayfa numarası (ilk sayfayı hariç tutma, aralık, yeniden başlatma, biçimler).
- **Biçimlendirme:** yazı tipi/boyut/renk, sağ tık menüsü, stil galerisi ve kendi stillerini kaydetme, madde işaretleri ve numaralandırma (a) b), I., 1.1.1, devam/başlangıç değeri).
- **Tablolar:** satır×sütun girişi, hücre birleştirme/bölme, kenarlık/renk, sürükleyerek genişlik, pencereye/içeriğe sığdırma, köşe tutamacı, Excel'den yapıştırma, **kayıtlı formüller** (TOPLA, ORTALAMA, SAY…), koşullu renklendirme, anahtar kelimeyle metne canlı atıf.
- **Şekiller ve resimler:** şekil galerisi (daire, dikdörtgen, ok, çizgi, metin kutusu…), köşeden boyutlandırma.
- **Akıllı yapıştırma, `@@` kişisel değişkenler, bul/değiştir, yorumlar, değişiklik izleme.**
- **Yapay zeka:** seçili metin üzerinde hazır işlemler ve serbest talimat; Gemini/OpenAI/Groq/Anthropic/OpenRouter/özel uç nokta; .txt ile toplu anahtar, kota dolunca otomatik anahtar geçişi, anahtarlar cihazda şifreli.
- **Sesli yazma (dikte):** tarayıcı tanıma veya Gemini ile (Windows uygulamasında da çalışır), Türkçe noktalama komutları.
- **Güvenlik:** kapatırken "kaydedilsin mi?", otomatik kayıt ve çökme sonrası kurtarma.
- **Yeniden derlemesiz özelleştirme:** menü, kısayol, stil ve yazı tipleri JSON ile (`config/akilliword.json`, Ayarlar → Uzak yapılandırma).
- Temalar: açık, koyu, sepya, yüksek karşıtlık.

## Geliştirme

```bash
npm install
npm run dev        # http://localhost:1420
npm run build      # dist/
npm run tauri dev  # masaüstü (Rust gerekir)
```

## Yayın

- `main`'e her push, **GitHub Pages**'e web sürümünü yayınlar (Settings → Pages → Source: *GitHub Actions* seçili olmalı).
- `v*` etiketi (ör. `git tag v2.0.0 && git push --tags`) Windows kurulum dosyasını ve (debug imzalı) APK'yı Releases'e yükler.

## Bilinen sınırlar

- Resmin "metnin arkasında/önünde" konumu yok (satır içi ve sağ/sol sarma var).
- .doc ve .pdf içe aktarma yalnızca metin çıkarır; UYAP .udf desteği henüz yok.
- Yazdırmada üst/alt bilgi metni kenar boşluğuna basılır (logolu antet için .docx dışa aktarıp PDF alın). Tarayıcı yazdırması Chromium tabanlı olmalıdır.
- Uygulama içi otomatik güncelleme (Windows) henüz yok; web sürümü kendini otomatik günceller.
