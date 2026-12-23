import React, { useState } from "react";
import type { Ctx } from "./ctx";
import { SAVE_TYPES } from "../lib/fileio";

export default function FileMenu({ x, close, recent }: { x: Ctx; close: () => void; recent?: React.ReactNode }) {
  const [s, setS] = useState("open");
  // kullanıcı hareketi (tıklama) içinde hemen çalıştır: dosya seçici etkinleştirme ister
  const go = (id: string) => {
    if (id === "installApp") {
      const ev = (window as any).__awInstall;
      const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone;
      if (standalone) x.toast("Uygulama zaten yüklü.");
      else if (ev) { ev.prompt(); (window as any).__awInstall = null; }
      else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) x.toast("iPhone/iPad: Safari'de Paylaş ▸ 'Ana Ekrana Ekle' seçin.");
      else x.toast("Tarayıcı menüsünden (⋮) 'Uygulamayı yükle' / 'Ana ekrana ekle' seçin.");
      close(); return;
    }
    try { x.act(id); } finally { close(); }
  };
  // Bileşen DEĞİL düz fonksiyon: her render'da yeniden oluşan bileşen tipi düğmeyi söküp takıyor ve tıklama kayboluyordu
  const Big = ({ t, d, id, key }: { t: string; d: string; id: string; key?: any }) => <button key={key ?? id + t} type="button" onClick={() => go(id)}><b>{t}</b><span>{d}</span></button>;
  const side = [["open", "Yeni / Aç"], ["save", "Kaydet"], ["print", "Yazdır"], ["props", "Belge özellikleri"], ["settings", "Ayarlar"], ["help", "Yardım"]];
  return (
    <div className="aw-file">
      <div className="side">
        <button onClick={close}>← Geri</button>
        {side.map(([k, l]) => <button key={k} className={s === k ? "on" : ""} onClick={() => setS(k)}>{l}</button>)}
      </div>
      <div className="main">
        {s === "open" && (<><h2>Yeni / Aç</h2><div className="aw-bigbtns">{Big({ t: "Yeni belge", d: "Boş bir belge (Ctrl+Alt+N)", id: "newDoc",  })}{Big({ t: "Aç…", d: ".docx, .doc, .pdf, .txt, .html, .md (Ctrl+O)", id: "open",  })}{Big({ t: "Kurtarma", d: "Otomatik kaydedilmiş oturumu aç", id: "recovery",  })}</div>{recent}</>)}
        {s === "save" && (<><h2>Kaydet</h2><div className="aw-bigbtns">{Big({ t: "Kaydet", d: "Word (.docx) olarak kaydet (Ctrl+S)", id: "save",  })}{Big({ t: "Farklı kaydet…", d: "Yeni ad / konum seç (Ctrl+Shift+S)", id: "saveAs:choose",  })}
          {SAVE_TYPES.filter((t) => t.ext !== "docx").map((t) => Big({ key: t.ext, t: "Dışa aktar: " + t.label, d: "Farklı kaydet", id: "saveAs:" + t.ext,  }))}
          {Big({ t: "PDF olarak kaydet", d: "Yazdır penceresinden 'PDF olarak kaydet' seçin", id: "print",  })}</div></>)}
        {s === "print" && (<><h2>Yazdır</h2><div className="aw-bigbtns">{Big({ t: "Yazdır / PDF", d: "Üst-alt bilgi ve sayfa numaralarıyla (Ctrl+P)", id: "print",  })}</div><p className="aw-note">Ekranda gördüğünüz sayfalar; antet, logo, kenarlık ve sayfa numaralarıyla birebir basılır. PDF için yazıcı olarak “PDF olarak kaydet” seçin; kenar boşluğu ayarını “Varsayılan/Yok”, ölçeği “%100” bırakın.</p></>)}
        {s === "props" && (<><h2>Belge özellikleri</h2><div className="aw-bigbtns">{Big({ t: "Özellikler…", d: "Ad, yazı tipi, sözcük sayısı", id: "properties",  })}{Big({ t: "Sayfa yapısı…", d: "Kağıt, kenar boşlukları", id: "pageSetup",  })}{Big({ t: "Sayfa numaraları…", d: "Konum, hariç tutma, başlangıç", id: "numbering",  })}</div></>)}
        {s === "settings" && (<><h2>Ayarlar</h2><div className="aw-bigbtns">{Big({ t: "Uygulamayı yükle", d: "Telefona/bilgisayara uygulama gibi kur (çevrimdışı çalışır)", id: "installApp" })}{Big({ t: "Ayarlar…", d: "Yazar, tema, YZ anahtarları, dikte, kısayollar", id: "settings",  })}</div></>)}
        {s === "help" && (<><h2>Yardım</h2><div className="aw-bigbtns">{Big({ t: "Kullanım kılavuzu", d: "Aranabilir yardım", id: "manual",  })}{Big({ t: "Hakkında", d: "Sürüm bilgisi", id: "about",  })}</div></>)}
      </div>
    </div>
  );
}
