# AkıllıWord

Windows (`.exe`) ve Android (`.apk`) için tek kod tabanıyla (Tauri v2 + React + TypeScript + TipTap) geliştirilmiş, GitHub Actions ile otomatik derlenen akıllı kelime işlemci.

## GitHub'a Yükleme ve Derleme (.exe ve .apk)
1. Bu klasörün içindeki tüm dosyaları yeni bir GitHub reposuna yükleyin (`git init`, `git add .`, `git commit -m "init"`, `git push`).
2. GitHub'da **Actions** sekmesine girin.
3. `Build & Release (.exe & .apk)` iş akışını **Run workflow** ile manuel başlatın veya `v0.1.0` gibi bir tag gönderin (`git tag v0.1.0 && git push origin v0.1.0`).
4. İşlem tamamlandığında:
   - Windows `.exe` kurulum dosyası **Releases** sekmesinde yayınlanır.
   - Android `.apk` dosyası **Actions -> Artifacts** altında `akilli-word-apk` olarak indirilebilir hale gelir.

## Öne Çıkan Özellikler
- **Gerçek OOXML (.docx) Uyumluluğu:** Dışa aktarılan `.docx` dosyaları Microsoft Word'de başlıklar, tablolar, üst/alt bilgi ve sayfa numaralarıyla birebir açılır.
- **Akıllı Yapıştırma:** PDF/web kaynaklarından gelen bozuk satır kırılmalarını birleştirir ve aktif belge biçimine uyarlar.
- **Excel Tablo Yapıştırma & Formüller:** Tabloları Excel'den yapıştırıp `=TOPLA(UST)`, `=ORTALAMA(UST)` gibi formülleri çalıştırabilirsiniz.
- **Kişisel Değişkenler & Tablo Sütunu Çağırma:** Seçili metni `/adres` gibi kısa kelimelere atayıp tüm belgelerde kullanabilirsiniz.
- **Toplu `.txt` AI API Key Yükleme:** Gemini, OpenAI, Groq anahtarlarını `.txt` dosyasından yükleyip otomatik kota rotasyonuyla kullanabilirsiniz.
- **Derlemesiz Dinamik Ayarlar:** `Ayarlar & OTA` sekmesinden JSON yapılandırmasını dışa/içe aktararak yeniden derlemeden ayarları güncelleyebilirsiniz.
