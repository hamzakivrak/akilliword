/** Kullanım kılavuzu içeriği — "en acemi kullanıcı bile anlasın" ilkesiyle, adım adım. */
export interface ManualItem { t: string; p?: string; steps?: string[]; tip?: string; warn?: string; links?: { label: string; url: string }[] }
export interface ManualChapter { id: string; icon: string; title: string; intro?: string; items: ManualItem[] }

export const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: "start", icon: "🚀", title: "1. Başlarken",
    intro: "AkıllıWord, Word'e benzeyen ama yapay zekâ, veritabanı ve istatistik özellikleri de olan bir yazı programıdır. İnternet tarayıcısında, telefonda veya bilgisayara kurulu uygulama olarak çalışır.",
    items: [
      { t: "Ekran neye benziyor?", p: "En üstte belge sekmeleri, altında şerit (ribbon: Giriş, Ekle, Düzen, Veritabanı, İnceleme sekmeleri), ortada beyaz sayfalar, kenarda cetvel ve altta durum çubuğu (sayfa sayısı, sözcük sayısı, yakınlaştırma) vardır. Şeridin en solundaki ↶ ↷ düğmeleri (Geri al / Yinele) hangi sekmede olursanız olun görünür." },
      { t: "Yeni belge açmak", steps: ["Sol üstteki Dosya düğmesine tıklayın.", "'Yeni belge'yi seçin (kısayol: Ctrl+Alt+N).", "Boş bir sayfa gelir; yazmaya başlayın."] },
      { t: "Var olan bir dosyayı açmak", steps: ["Dosya → Aç… (kısayol: Ctrl+O).", ".docx (Word), .doc, .pdf, .txt, .html, .md dosyalarından birini seçin.", "Word dosyaları sayfa düzeni, üst/alt bilgi, tablolar ve resimlerle birlikte açılır."], tip: "Dosyayı sürükleyip pencerenin üstüne bırakarak da açabilirsiniz." },
      { t: "Kaydetmek", steps: ["Ctrl+S: Word (.docx) olarak kaydeder.", "Dosya → Kaydet → 'Farklı kaydet…' ile ad/konum seçersiniz; PDF, HTML, TXT, MD olarak da dışa aktarabilirsiniz.", "Tek bir sekmeyi kapatırken, ya da programı çarpıdan kapatırken kaydedilmemiş belgeler listelenir; her biri için Kaydet / Kaydetme seçersiniz."], tip: "Beklenmedik kapanma olursa Dosya → Aç → Kurtarma ile son oturumu geri getirebilirsiniz. Kurtarılan belgeler 'Kurtarma1', 'Kurtarma2'… adıyla açılır." },
      { t: "Geri al / yinele", p: "Ctrl+Z geri alır, Ctrl+Y yineler. Şeritteki ↶ ↷ düğmeleri üst bilgi, alt bilgi ve antet değişikliklerini de geri alır (en son neyi değiştirdiyseniz önce o geri alınır)." },
      { t: "Uygulama gibi kurmak (telefon ve bilgisayar)", steps: ["Dosya → Ayarlar bölümünden 'Uygulamayı yükle'ye basın.", "Android/Chrome: çıkan kutuda 'Yükle'yi onaylayın. iPhone/iPad: Safari'de Paylaş simgesi → 'Ana Ekrana Ekle'.", "Artık telefonunuzun ana ekranında uygulama simgesi olur, internet olmadan da çalışır."] },
    ],
  },
  {
    id: "text", icon: "✍️", title: "2. Yazı yazmak ve biçimlendirmek",
    items: [
      { t: "Yazı tipi, boyut, kalın, italik, altı çizili", p: "Önce metni fareyle seçin, sonra Giriş sekmesindeki düğmelere basın veya Ctrl+B (kalın), Ctrl+I (italik), Ctrl+U (altı çizili) kullanın. Üst simge/alt simge, vurgu rengi ve yazı rengi aynı grupta bulunur." },
      { t: "Büyük/küçük harf (Aa)", p: "Metni seçin → Giriş → 'Aa' düğmesi: BÜTÜN HARFLER BÜYÜK, tüm harfler küçük, Her Sözcüğün İlk Harfi Büyük, Küçük Büyük Harf (small caps) ve Cümle düzeni. Shift+F3 ile sırayla döngüyle de değiştirilir. Türkçe i/İ ve ı/I doğru çevrilir." },
      { t: "Biçim boyacısı ve 'Biçim yapıştır'", steps: ["Biçimi beğendiğiniz yere tıklayın.", "Giriş → fırça düğmesine basın (imleç fırçaya döner).", "Biçimlendirmek istediğiniz metni fareyle seçin: biçim kopyalanır. Esc ile vazgeçilir.", "Alternatif: metni kopyalayın (Ctrl+C), hedefi seçin, Giriş → 'Biçim yapıştır' (Ctrl+Alt+V). Yalnızca biçim (yazı tipi, renk, büyük/küçük harf, girinti, liste stili) uygulanır, metin değişmez."] },
      { t: "Hizalama, satır aralığı", p: "Sola/ortala/sağa/iki yana yasla düğmeleri (Ctrl+L, E, R, J). 'Satır aralığı' menüsünden 1, 1,15, 1,5, 2 seçilir." },
      { t: "Girinti ve cetvel", steps: ["Cetveli görmek için Düzen → Cetvel.", "Cetveldeki üstteki küçük ok: ilk satır girintisi; alttaki: paragrafın sol girintisi. Sürükleyerek ayarlayın.", "Tablo hücresinin içindeki paragraflarda da aynı işaretler hücre metninin başına göre görünür ve sürüklenir.", "Tab tuşu paragraf başında 1 cm girinti verir. Paragraf başındayken Geri (Backspace) önce ilk satır girintisini, sonra sol girintiyi kaldırır."] },
      { t: "Otomatik büyük harf", p: "Nokta/soru/ünlemden sonra ve yeni paragrafın başında harf otomatik büyür (tablo hücreleri hariç). İstemezseniz, büyüyen harften hemen sonra Geri tuşuna basın: eski haline döner." },
      { t: "Stiller", p: "Giriş → Stiller galerisi: Normal, Başlık 1-3, Resmi Metin, Alıntı vb. Kendi stilinizi yapmak için bir paragrafı biçimlendirin ve 'Seçimden yeni stil oluştur'u seçin. Başlıklar otomatik numaralanabilir (1., 1.1, 1.1.1)." },
      { t: "Madde işaretli ve numaralı listeler", steps: ["Giriş → madde veya numara düğmesinin yanındaki oka basın; önizleme kartlarından biçimi seçin (1. 2. 3., a) b) c), I. II. III., 1.1 / 1.1.1 hukuki numara, anahat…).", "Alt düzeye geçmek için Tab, üst düzeye çıkmak için Shift+Tab.", "Numarayı sonraki listeden devam ettirmek veya 1'den yeniden başlatmak için listeye sağ tıklayın.", "Listeyi bitirmek için boş maddede iki kez Enter."] },
      { t: "Bul ve değiştir", p: "Ctrl+F: arama kutusu açılır; bulunanlar işaretlenir. Değiştir alanına yazıp tekrarını değiştirebilirsiniz." },
    ],
  },
  {
    id: "page", icon: "📄", title: "3. Sayfa düzeni, üst/alt bilgi, numara",
    items: [
      { t: "Sayfa ayarı", steps: ["Düzen → Sayfa yapısı.", "Kağıt boyutu (A4, A3, A5, Letter, Legal), yön (dikey/yatay) ve kenar boşluklarını (cm) girin.", "Hazır boşluk takımlarını 'Kenar boşlukları' menüsünden seçebilirsiniz.", "Kenar boşluklarını cetveldeki gri sınırı sürükleyerek de değiştirirsiniz."] },
      { t: "Üst bilgi / alt bilgi / antet", steps: ["Sayfanın en üstündeki veya en altındaki boşluğa ÇİFT tıklayın (veya Ekle → Üst bilgi/Alt bilgi).", "Düzenleme alanı açılır: yazı yazın, resim (logo) ekleyin, tablo ekleyin (▦ düğmesi, satır×sütun sorar).", "Bitince 'Bitti' veya 'İptal'e basın. Geri al düğmesi bu değişikliği de geri alır.", "{sayfa}, {toplam}, {tarih}, {baslik} yazarsanız yerine sayfa numarası, toplam sayfa vb. gelir."], tip: "Word'den açılan belgelerde üst/alt bilgi (ör. amblem + kurum adı) aynen görünür. İlk sayfada farklı antet için 'İlk sayfada farklı' kutusunu işaretleyin." },
      { t: "Dikey cetvel ve tablo işaretleri", p: "Sol kenardaki dikey cetvel imlecin bulunduğu sayfayı gösterir: koyu mavi çubuklar üst/alt kenar boşluğu sınırıdır (sürükleyin), turuncu üçgen üstbilgi mesafesidir (üstbilgi sayfa kenarından ne kadar aşağıda başlasın). İmleç bir tablodaysa, yatay cetvelde sütun sınırları, dikey cetvelde satır alt sınırları mavi işaretçi olarak görünür; sürükleyerek sütun genişliğini ve satır yüksekliğini ayarlarsınız." },
      { t: "Sayfa numarası", p: "Düzen → Numaralandırma: konum (üst/alt, sol/orta/sağ), biçim (1, Sayfa 1, 1 / N…), ilk sayfayı gizleme, belirli aralıkları gizleme (ör. 2-3, 7) ve başlangıç numarası." },
      { t: "Sayfa kenarlığı", p: "Word belgesinde sayfa kenarlığı (çift çizgi vb.) varsa görünür; 'yalnızca ilk sayfa' ayarı da korunur." },
      { t: "Sayfa sonu, içindekiler, dipnot", p: "Ctrl+Enter sayfa sonu ekler. Ekle → İçindekiler: Başlık 1-3 stilindeki satırlardan tablo üretir; sayfa numaraları dahildir ve yenilenebilir. Ekle → Dipnot sayfa altına not ekler." },
    ],
  },
  {
    id: "table", icon: "▦", title: "4. Tablolar",
    intro: "Tablolar Word'den birebir gelir ve birebir geri kaydedilir (sütun/satır ölçüleri, girinti, kenarlık, birleştirilmiş hücreler).",
    items: [
      { t: "Tablo eklemek", steps: ["Ekle → Tablo.", "Fareyle ızgarada kaç satır/sütun istediğinizi seçin veya sayıları kutuya yazın.", "Tablo imlecin olduğu yere eklenir."] },
      { t: "Satır/sütun eklemek ve silmek", p: "Tabloya tıklayınca kenarlarda küçük + / − düğmeleri çıkar: satır ve sütun eklemek/silmek için kullanın. Ayrıca sağ tık menüsündeki Satır/Sütun grubu veya Tablo Araçları sekmesi kullanılır." },
      { t: "Sağ tık: sade tablo menüsü", p: "Tablo içine sağ tıklayın: Satır, Sütun, Hücre (birleştir/böl/renk/kenarlık/göster/gizle), Dikey hizalama, Metin hizası, Konum, Boyut ve Bağlantı gruplarına ayrılmış simge düğmeleri çıkar. Üzerine gelince açıklaması görünür." },
      { t: "Kenarlıkları göster / gizle", p: "Tablonun kenar çizgilerini kapatmak veya açmak için: sağ tık menüsündeki ▦ (göster) ve ▫ (gizle) düğmeleri, Tablo Araçları sekmesindeki 'Kenarlık göster / gizle' veya tablo üstünde çıkan ▤ düğmesi. Gizli kenarlıklı tabloda yazılar yine hizalı kalır; çizgiler yalnızca ekranda/çıktıda görünmez." },
      { t: "Hücreleri birleştirmek / bölmek", steps: ["Fareyle birden çok hücreyi sürükleyerek seçin.", "Sağ tık → ⊞ Birleştir. Bölmek için tek hücreyi seçip ⊟ Böl."] },
      { t: "Sütun ve satır boyutunu ayarlamak", steps: ["Sütun çizgisini sürükleyin: çizginin iki yanındaki sütunlar değişir, tablonun toplam genişliği aynı kalır (Word gibi).", "Shift basılı sürüklerseniz yalnız soldaki sütun değişir, tablo büyür/küçülür. Ctrl basılı sürüklerseniz tüm sütunlar eşit genişlikte olur.", "Her sürükleme tek adımda geri alınır (Ctrl+Z veya ↶). Sürüklerken Esc vazgeçirir.", "Tablonun en SOL kenarını sürükleyerek tabloyu sağa-sola kaydırabilir ve ilk sütunu daraltıp genişletebilirsiniz.", "Satır çizgisini aşağı-yukarı sürükleyerek satır yüksekliğini ayarlayın.", "ÇİFT TIK: sütun çizgisine çift tıklarsanız sütun içindeki en uzun yazıya göre en dar hale gelir; satır çizgisine çift tıklarsanız satır içeriğine göre en aza iner; tablonun sol kenarına çift tıklarsanız ilk sütun içeriğe göre daralır.", "Tam sayısal ayar: sağ tık → Tablo özellikleri… (satır yüksekliği, sütun genişliği, konum, girinti, kenarlık, hücre rengi)."] },
      { t: "Alt alta duran tablolar", p: "Tablolar birbirinden bağımsızdır: birini boyutlandırınca diğeri değişmez. Sütunların birlikte kaymasını isterseniz sağ tık → Tablo → 'Üstündeki / Alttaki tablodan ayır / bağla' ile bağlayın; aynı komut bağı çözer." },
      { t: "Tek tıkla otomatik sığdırma", p: "Tablonun sol üstündeki ⊞ simgesine çift tıklayın: yalnız o tablonun sütunları ve satırları içeriğine göre ayarlanır. Aynı komut Tablo Araçları → İçeriğe sığdır'dadır." },
      { t: "Tablolar birbirine yapıştıysa tekrar ayırmak", steps: ["Tablonun ilk hücresinin başına tıklayıp Enter'a basın: tablonun üstüne boş paragraf açılır.", "Ya da sağ tık → ¶↑ (üstüne paragraf ekle) / ¶↓ (altına paragraf ekle).", "Tek bir tabloyu ikiye bölmek için imleci bölünecek satıra koyun ve Ctrl+Shift+Enter (veya sağ tık → ⇅ Tabloyu buradan ikiye böl) yapın."] },
      { t: "Tablo konumu ve boyutu", p: "Tablo özellikleri → Konum: sola, ortala, sağa, soldan girinti (px). 'Pencereye sığdır' tabloyu sayfa genişliğine uydurur; 'İçeriğe sığdır' sütunları yazıya göre daraltır." },
      { t: "Formüller", p: "Hücreye sağ tık → Formül ekle: =TOPLA(ÜST), =ORTALAMA(SOL), =A1*B1 gibi. Sayılar değişince sonuç kendiliğinden güncellenir." },
    ],
  },
  {
    id: "images", icon: "🖼️", title: "5. Resim, şekil ve bağlantılar",
    items: [
      { t: "Resim eklemek", steps: ["Ekle → Resim… ile dosya seçin ya da resmi kopyalayıp belgeye yapıştırın.", "Resme tıklayın: köşe tutamacını sürükleyerek boyutlandırın.", "Silmek için resmi seçip Delete. Hassas boyut/konum için Resim Araçları → Boyut / konum…"] },
      { t: "Şekiller", p: "Ekle → Şekiller: daire, dikdörtgen, ok, çizgi… Şeklin içine yazı yazabilirsiniz." },
      { t: "Bağlantı (link)", p: "Metni seçin → Ekle → Bağlantı → adresi yazın." },
      { t: "Özel karakter", p: "Ekle → Özel karakterler: ©, §, ±, ≤ gibi simgeler." },
    ],
  },
  {
    id: "vars", icon: "🔖", title: "6. Değişkenler (@@)",
    intro: "Aynı bilgiyi (ad, tarih, dosya no…) belgede birçok yerde kullanıp tek yerden değiştirmek içindir.",
    items: [
      { t: "Değişken tanımlamak", steps: ["Ekle veya Veritabanı sekmesi → Değişkenler.", "Anahtar (ör. firma) ve değer (ör. Örnek Madencilik A.Ş.) yazın.", "Kapsam seçin: 'Belge' (yalnızca bu belge) veya 'Genel' (tüm belgeler)."] },
      { t: "Belgede kullanmak", p: "Belgeye @@firma yazıp boşluk/Enter/Tab'a basın; yazı değerle değişir. @@ yazınca çıkan listeden de seçebilirsiniz. Değerini sonradan değiştirirseniz tüm belgede güncellenir. Üst/alt bilgide de çalışır. 'Değişken vurgusu' düğmesi değişkenleri renkli gösterir." },
      { t: "Belgeyle birlikte saklanma", p: "Belge kapsamındaki değişkenler ve belgeye bağlı veritabanı, .docx dosyasının içine gömülür; dosyayı başkasına verseniz bile AkıllıWord'de açıldığında geri gelir (Word'de görünmez, bozulmaz). Eski belgelerde bunun olması için bir kez yeniden kaydedin." },
    ],
  },
  {
    id: "db", icon: "🗄️", title: "7. Veritabanı, istatistik ve grafik",
    intro: "Excel/CSV tablonuzu yükleyip kayıt kayıt gezebilir, her sütunu değişken gibi belgeye yerleştirebilir, istatistik ve grafik üretebilirsiniz.",
    items: [
      { t: "Veri yüklemek", steps: ["Veritabanı sekmesi → Yükle.", "Desteklenen: .xlsx, .csv, .tsv, .txt, .json, .hk (HitosHK proje dosyası).", "İlk satır sütun başlıkları sayılır. JSON'da sütun adı ↔ değer eşleşmesi korunur (aynı adlı/boş sütunlar da karışmaz).", "Kapsam: 'Belgeye özel' veya 'Genel'."] },
      { t: "Kayıtlar arasında gezinmek", p: "Veritabanı → Kayıt grubundaki ◀ ▶ düğmeleri kayıt değiştirir. Belgedeki @@sütunadı değişkenleri o anki kaydın değerleriyle dolar; yani tek bir şablondan her kayıt için ayrı rapor üretebilirsiniz. 'Ara' kutusuna yazıp 🔍 ile bir sonraki eşleşmeye, 'Sonuçlar ▾' ile tüm eşleşmelere gidebilirsiniz." },
      { t: "Düzenlemek ve kaydetmek", p: "Düzenle düğmesi tabloyu açar: hücre değiştirin, satır/sütun ekleyin. 'Kaydet' JSON veya CSV olarak yazar. Çıkarken kaydedilmemiş veri varsa sorulur." },
      { t: "Analiz (istatistik)", steps: ["Veritabanı → Analiz.", "Üstteki kutuya Türkçe komut yazın (ör. 'hekimlere göre tetkik toplamı') ve yapay zekâya çevirtin; ya da aşağıdan elle seçin: Gruplayacağınız sütunlar, hesaplanacak sütunlar ve her biri için işlem (Say, Topla, Ortalama, Ortanca, En küçük/büyük, Standart sapma, Benzersiz sayı…).", "Birden çok sütun ve birden çok işlem seçebilirsiniz; sütunlarda arama, 'Tümü / Sayısallar / Temizle' kısayolları vardır.", "Filtre ekleyin: eşittir, eşit değil, büyük, küçük, içerir, İÇERMEZ, ile başlar, ile biter, boş, dolu…", "Sonuç tablosu ve grafik (çubuk, çizgi, pasta, histogram, saçılım) önizlenir.", "'Tablo olarak ekle' belgeye gerçek tablo ekler; 'Grafiği ekle' resim olarak ekler; skaler sonuçlar (toplam, ortalama…) 'değişken olarak kaydet' ile @@ değişkeni olur."], tip: "Tüm hesaplamalar programın kendisinde yapılır; yapay zekâya yalnızca sütun adları ve 3 örnek satır gider, verinizin tamamı gönderilmez." },
    ],
  },
  {
    id: "ai", icon: "✨", title: "8. Yapay zekâ ve API anahtarı alma",
    intro: "Yapay zekâ özellikleri (yeniden yaz, özetle, düzelt, tablo üret, dikte düzeltme, istatistik komutu) için ücretsiz veya ücretli bir sağlayıcıdan 'API anahtarı' almanız gerekir. Anahtar, şifreli biçimde yalnızca sizin cihazınızda saklanır.",
    items: [
      { t: "API anahtarı nedir?", p: "Yapay zekâ servisine 'bu kişi benim' diyen uzun bir gizli şifredir. Yalnızca sizin kullanımınız için üretilir; kimseyle paylaşmayın, ekran görüntüsüne koymayın." },
      { t: "En kolay ve ücretsiz seçenek: Google Gemini", steps: ["Tarayıcıda aistudio.google.com/apikey adresine gidin.", "Google hesabınızla giriş yapın.", "'Create API key' (API anahtarı oluştur) düğmesine basın.", "Çıkan 'AIza…' ile başlayan uzun metni kopyalayın.", "AkıllıWord → Dosya → Ayarlar → Yapay zekâ → anahtarı 'API anahtarı yapıştır' kutusuna yapıştırıp Ekle'ye basın.", "Anahtar türü ('AIza' = Gemini) kendiliğinden tanınır. Ardından bir metin seçip yapay zekâyı deneyin."], links: [{ label: "Gemini API anahtarı al", url: "https://aistudio.google.com/apikey" }], tip: "Ücretsiz kullanımın dakikalık/günlük sınırı vardır. Sınır dolunca program otomatik olarak sıradaki anahtara geçer; bu yüzden birden fazla anahtar ekleyebilirsiniz." },
      { t: "Ücretsiz alternatif: Groq", steps: ["console.groq.com/keys adresine gidin, kayıt olun/giriş yapın.", "'Create API Key' ile anahtar oluşturun ('gsk_' ile başlar).", "AkıllıWord'de aynı şekilde ekleyin."], links: [{ label: "Groq anahtarı al", url: "https://console.groq.com/keys" }] },
      { t: "Ücretli seçenekler", p: "OpenAI (anahtar 'sk-' ile başlar), Anthropic Claude ('sk-ant-' ile), OpenRouter ('sk-or-' ile) da desteklenir. Bunlar kullandıkça ödenir; hesaba önce kredi/kart eklemeniz gerekir.", links: [{ label: "OpenAI anahtarı", url: "https://platform.openai.com/api-keys" }, { label: "Anthropic (Claude) anahtarı", url: "https://console.anthropic.com/settings/keys" }, { label: "OpenRouter anahtarı", url: "https://openrouter.ai/keys" }] },
      { t: "Birçok anahtarı birden eklemek", p: "Ayarlar → Yapay zekâ → '.txt içe aktar'. Metin dosyasına her satıra bir anahtar yazın (ya da 'gemini: AIza…', 'groq: gsk_…'). '#' ile başlayan satırlar açıklamadır. Özel sunucu için: custom=https://adres/v1/chat/completions,ANAHTAR,model-adı." },
      { t: "Yapay zekâyı kullanmak", steps: ["Metni seçin → Giriş → ✨ Yapay zekâ (kısayol Ctrl+Alt+A).", "Hazır işlerden birini seçin: yeniden yaz, özetle, düzelt, resmî ton, samimi ton, kısalt, uzat, İngilizceye çevir, devamını getir; ya da kendi talimatınızı yazın.", "Sonuç yan panelde görünür: 'Seçimin yerine koy' veya 'Altına ekle'.", "Tablo isterseniz ('şu verilerle 3 sütunlu tablo yap') sonuç gerçek tablo olarak eklenir."], warn: "Seçtiğiniz metin, kullandığınız yapay zekâ şirketinin sunucusuna gönderilir. Gizli/kişisel veri içeren metinlerde bunu göz önünde bulundurun." },
    ],
  },
  {
    id: "dict", icon: "🎤", title: "9. Sesle yazma (dikte)",
    items: [
      { t: "Dikteyi başlatmak", steps: ["İnceleme → Dikte (kısayol Ctrl+Alt+D) veya mikrofon düğmesi.", "Tarayıcı mikrofon izni ister; 'İzin ver'e basın.", "Konuşun; metin imlecin olduğu yere yazılır.", "Durdurmak için aynı düğmeye tekrar basın."] },
      { t: "Noktalama ve komutlar", p: "'nokta', 'virgül', 'soru işareti', 'yeni satır', 'yeni paragraf' diyerek noktalama ve satır atlama yapabilirsiniz. Yapay zekâ anahtarınız varsa dikte sonrası yazım/imla otomatik düzeltilebilir." },
      { t: "Çalışmazsa", p: "Masaüstü uygulamasında tarayıcının konuşma tanıması bulunmayabilir: Ayarlar → Dikte → 'Gemini' motorunu seçin (Gemini anahtarı gerekir)." },
    ],
  },
  {
    id: "review", icon: "💬", title: "10. İnceleme, yorum, sürümler",
    items: [
      { t: "Değişiklik izleme", p: "İnceleme → 'Değişiklikleri izle'yi açın. Eklenenler yeşil, silinenler kırmızı görünür. 'İnceleme' panelinde tek tek veya hepsini kabul/reddedebilirsiniz." },
      { t: "Yorum eklemek", p: "Metni seçin → İnceleme → Yorum (Ctrl+Alt+M). Yorumlara yanıt verilir, 'çözüldü' işaretlenir." },
      { t: "Sürümler", p: "Ekle → Sürümler: belgenin o anki halini adlandırıp saklarsınız; sonradan karşılaştırıp geri dönebilirsiniz." },
      { t: "Sözcük sayısı", p: "İnceleme → Sözcük sayısı veya alt çubuk: sözcük, karakter ve sayfa sayısı." },
    ],
  },
  {
    id: "paste", icon: "📋", title: "11. Yapıştırma ipuçları",
    items: [
      { t: "Yapıştırma çubuğu", p: "Yapıştırdıktan sonra çıkan küçük çubuktan 'Düz metin' veya 'Kaynak biçimi' arasında geçebilirsiniz. PDF'ten kopyalanan bölünmüş satırlar 'Uyarla' ile birleştirilir." },
      { t: "Excel'den tablo", p: "Excel'de hücreleri kopyalayıp belgeye yapıştırırsanız gerçek tablo oluşur." },
    ],
  },
  {
    id: "mobile", icon: "📱", title: "12. Telefon ve tablette kullanım",
    items: [
      { t: "Dokunma hareketleri", steps: ["Çift dokunuş: dokunduğunuz kelimeyi seçer. Hemen tekrar çift dokunursanız cümleyi, sonra paragrafı seçer.", "Uzun basıp parmağı sürükleme: kelimeden başlayarak seçimi genişletir (titreşim hissedersiniz).", "İki parmakla kısa dokunuş: sağ tık menüsünü açar.", "Sayfa kendiliğinden yakınlaşmaz (çift dokunuş yakınlaştırması kapalıdır); yakınlaştırmak için alt çubuktaki yakınlaştırma ayarını kullanın."] },
      { t: "Uygulama olarak kurmak", p: "1. bölümdeki 'Uygulama gibi kurmak' adımlarına bakın." },
    ],
  },
  {
    id: "keys", icon: "⌨️", title: "13. Kısayol tuşları",
    items: [
      { t: "Dosya", p: "Ctrl+S kaydet · Ctrl+Shift+S farklı kaydet · Ctrl+O aç · Ctrl+Alt+N yeni belge · Ctrl+P yazdır" },
      { t: "Düzenleme", p: "Ctrl+Z geri al · Ctrl+Y yinele · Ctrl+A tümünü seç · Ctrl+F bul · Ctrl+Enter sayfa sonu" },
      { t: "Biçim", p: "Ctrl+B kalın · Ctrl+I italik · Ctrl+U altı çizili · Ctrl+Shift+X üstü çizili · Ctrl+L/E/R/J hizalama · Shift+F3 büyük/küçük harf · Ctrl+Alt+V biçim yapıştır · Ctrl+Shift+8 madde listesi · Ctrl+Shift+7 numaralı liste" },
      { t: "Tablo ve girinti", p: "Tab / Shift+Tab: hücreler arası ilerle veya liste/girinti seviyesi · Ctrl+Shift+Enter tabloyu böl · Geri (Backspace) paragraf başında girintiyi kaldırır" },
      { t: "Programlar", p: "Ctrl+Alt+A yapay zekâ · Ctrl+Alt+D dikte · Ctrl+Alt+M yorum. Tüm kısayollar Ayarlar → Kısayollar'dan değiştirilebilir." },
    ],
  },
  {
    id: "faq", icon: "❓", title: "14. Sık sorulanlar ve sorun giderme",
    items: [
      { t: "Word'den açtığım belge farklı görünüyor", p: "Program Word'ün satır aralığı, numaralandırma, sütun ölçüsü ve kayıtlı sayfa başlangıçlarını kullanır. Fark görürseniz ilk bakılacak yer yazı tipidir: belgede kullanılan yazı tipi cihazda yoksa (özellikle telefonda) harf genişlikleri ve satır sonları değişir. Yazı tipi yüklüyse ve fark sürüyorsa hangi sayfada olduğunu belirterek bildirin." },
      { t: "Yazdırma ve PDF", p: "Ctrl+P: ekrandaki sayfalar antet, logo, kenarlık ve numaralarla birebir basılır. PDF için yazıcı olarak 'PDF olarak kaydet' seçin; ölçek %100 kalsın." },
      { t: "Yapay zekâ çalışmıyor", p: "Ayarlar → Yapay zekâ'da en az bir anahtar ekli ve 'etkin' mi? Hata mesajı ekranda görünür. Ücretsiz sınır dolmuş olabilir: birkaç dakika bekleyin veya ikinci bir anahtar ekleyin." },
      { t: "Dikte çalışmıyor", p: "Tarayıcıda mikrofon izni verilmiş olmalı. İzin verilmişse Ayarlar → Dikte → Motor'u 'Gemini ses → metin' yapın (9. bölüm)." },
      { t: "Açılış animasyonunu kapatmak", p: "Animasyon her oturumda bir kez oynar; ekrana tıklayarak veya herhangi bir tuşla geçebilirsiniz." },
      { t: "Verilerim nerede saklanıyor?", p: "Belgeler siz kaydedene kadar yalnızca cihazınızda (otomatik kurtarma) tutulur. Hiçbir belge bizim sunucumuza gönderilmez. Yalnızca yapay zekâ özelliğini kullandığınızda ilgili metin, seçtiğiniz sağlayıcıya gönderilir." },
    ],
  },
];
