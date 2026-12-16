import { useEffect, useRef, useState } from "react";

/** Açılış animasyonu: oturum başına bir kez; tıklama/tuşla geçilir. Ayar: localStorage aw.splash = "0" ile kapanır. */
export default function Splash() {
  const [show, setShow] = useState(() => {
    try { return localStorage.getItem("aw.splash") !== "0" && !sessionStorage.getItem("aw.splashSeen"); } catch { return false; }
  });
  const [fade, setFade] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);
  const done = () => {
    try { sessionStorage.setItem("aw.splashSeen", "1"); } catch { /* yok say */ }
    setFade(true); setTimeout(() => setShow(false), 450);
  };
  useEffect(() => {
    if (!show) return;
    const k = () => done();
    window.addEventListener("keydown", k);
    const t = setTimeout(done, 7500); // video yüklenemezse de takılma
    vid.current?.play().catch(() => { /* otomatik oynatma engellendi: poster görünür, süre dolunca kapanır */ });
    return () => { window.removeEventListener("keydown", k); clearTimeout(t); };
  }, [show]);
  if (!show) return null;
  return (
    <div className={"aw-splash" + (fade ? " out" : "")} onClick={done} role="presentation">
      <video ref={vid} src="./splash.mp4" poster="./splash-poster.jpg" muted playsInline autoPlay preload="auto" onEnded={done} />
      <button type="button" className="skip" onClick={done}>Geç ›</button>
    </div>
  );
}
