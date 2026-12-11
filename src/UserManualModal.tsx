import React, { useState } from "react";
import { BookOpen, Search, X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

const MANUAL_SECTIONS = [
  {
    title: "1. Akıllı Yapıştırma (Smart Paste)",
    body: "PDF veya web sayfalarından kopyaladığınız metinlerdeki cümle ortası satır kırılmaları otomatik birleştirilir ve metin aktif belge biçiminize (iki yana yaslı, yazı tipi vb.) uyarlanır. Sağ üstteki seçenekten anlık olarak 'Aktif Biçime Uyarla', 'Düz Metin' veya 'Kaynak Biçim' arasında geçiş yapabilirsiniz.",
  },
  {
    title: "2. Kişisel Değişkenler (/adres, @tel)",
    body: "Belgede sık kullandığınız bir metni (adres, unvan, imza) seçin ve 'Değişkene Ata' (Alt+K) butonuna basın. Kısa bir anahtar kelime verin (ör. /adres). Tüm belgelerinizde bu kelimeyi tek tıkla çağırabilirsiniz; .docx çıktısında gerçek metne dönüştürülür.",
  },
  {
    title: "3. Excel Tablo Yapıştırma & Tablo Formülleri",
    body: "Excel'den kopyaladığınız hücreleri doğrudan editöre yapıştırabilirsiniz. Tablo hücrelerine =TOPLA(UST), =TOPLA(SOL), =ORTALAMA(UST), =SAY(UST) veya =120*1.20 yazıp 'Formülleri Hesapla' butonuna bastığınızda sonuçlar otomatik hesaplanır; negatif sonuçlar kırmızı vurgulanır.",
  },
  {
    title: "4. Üst/Alt Bilgi, Antet ve Sayfa Numaraları",
    body: "'Sayfa Düzeni' sekmesinden kurumsal antet başlığı, logo/amblem, üst/alt bilgi ve sayfa numarası ekleyebilirsiniz. 'İlk sayfayı hariç tut' ve 'Başlangıç No' ayarları .docx dışa aktarımına birebir yansır.",
  },
  {
    title: "5. Yapay Zeka ve Toplu .txt API Key Yükleme",
    body: "'Yapay Zeka' sekmesinden içinde satır satır anahtarların (ör. gemini:AIza... veya openai:sk-...) bulunduğu bir .txt dosyası yükleyin. Bir anahtar kotaya takılırsa sistem otomatik olarak sıradaki anahtara geçer.",
  },
  {
    title: "6. Derlemesiz Güncelleme & GitHub Sürümleri",
    body: "Ayarlar bölümünden dinamik yapılandırma JSON dosyasını dışa/içe aktararak uygulama .exe veya .apk'sını yeniden derlemeden kısayol ve stil şablonlarını güncelleyebilirsiniz.",
  },
];

export const UserManualModal: React.FC<Props> = ({ open, onClose }) => {
  const [query, setQuery] = useState("");
  if (!open) return null;

  const filtered = MANUAL_SECTIONS.filter(
    (s) =>
      s.title.toLowerCase().includes(query.toLowerCase()) ||
      s.body.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BookOpen size={20} />
            <strong>AkıllıWord Kullanım Kılavuzu</strong>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="manual-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Kılavuzda ara (ör. formül, yapıştırma, API)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="modal-body">
          {filtered.map((sec) => (
            <div key={sec.title} className="manual-item">
              <h4>{sec.title}</h4>
              <p>{sec.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
