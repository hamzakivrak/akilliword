import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Splash from "./components/Splash";
import "./styles/app.css";

ReactDOM.createRoot(document.getElementById("root")!).render(<><App /><Splash /></>);

if ("serviceWorker" in navigator && location.protocol.startsWith("http") && !(window as any).__TAURI_INTERNALS__) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

// PWA kurulumu: tarayıcı olayını sakla, Dosya > Ayarlar'dan tetiklenebilsin
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); (window as any).__awInstall = e; });
window.addEventListener("appinstalled", () => { (window as any).__awInstall = null; });
