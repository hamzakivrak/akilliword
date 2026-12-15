import { TextSelection } from "@tiptap/pm/state";

/**
 * Dokunmatik hareketler (telefon/tablet):
 *  - çift dokunuş: kelimeyi seç; tekrar çift dokunuş: cümleyi; sonra paragrafı
 *  - uzun basıp sürükle: kelimeden başlayarak seçimi genişlet (sistem menüsü açılmaz)
 *  - iki parmakla kısa dokunuş: sağ tık (bağlam) menüsü
 */
const isWord = (c: string) => /[\p{L}\p{N}_'’-]/u.test(c);

function blockAt(view: any, pos: number) {
  const $p = view.state.doc.resolve(pos);
  if (!$p.parent.isTextblock) return null;
  return { $p, start: $p.start(), text: $p.parent.textBetween(0, $p.parent.content.size, "\n", "￼") };
}

function wordRange(view: any, pos: number): [number, number] | null {
  const b = blockAt(view, pos); if (!b) return null;
  let i = pos - b.start;
  if (i > 0 && !isWord(b.text[i] || "") && isWord(b.text[i - 1] || "")) i--;
  if (!isWord(b.text[i] || "")) return null;
  let a = i, z = i + 1;
  while (a > 0 && isWord(b.text[a - 1])) a--;
  while (z < b.text.length && isWord(b.text[z])) z++;
  return [b.start + a, b.start + z];
}

function sentenceRange(view: any, pos: number): [number, number] | null {
  const b = blockAt(view, pos); if (!b) return null;
  const i = pos - b.start;
  const re = /[^.!?…]+[.!?…]*\s*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(b.text))) {
    if (i >= m.index && i <= m.index + m[0].length) { const len = m[0].replace(/\s+$/, "").length; return [b.start + m.index, b.start + m.index + len]; }
  }
  return null;
}

function paraRange(view: any, pos: number): [number, number] | null {
  const b = blockAt(view, pos); if (!b) return null;
  return [b.start, b.start + b.$p.parent.content.size];
}

export function installTouch(view: any): () => void {
  const dom: HTMLElement = view.dom;
  let lastTouchAt = 0;
  let lp: any = 0, dragging = false, anchor = 0;
  let sx = 0, sy = 0, moved = false;
  let two = false, twoAt = 0, twoMoved = false, twoX = 0, twoY = 0;
  let taps = 0, lastTap = 0, lastX = 0, lastY = 0;

  const posAt = (x: number, y: number) => view.posAtCoords({ left: x, top: y })?.pos as number | undefined;
  const setSel = (a: number, b: number) => {
    try { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a, b)).scrollIntoView()); } catch { /* geçersiz aralık */ }
  };

  const start = (e: TouchEvent) => {
    lastTouchAt = Date.now();
    clearTimeout(lp);
    if (e.touches.length >= 2) {
      two = true; twoAt = Date.now(); twoMoved = false;
      twoX = (e.touches[0].clientX + e.touches[1].clientX) / 2; twoY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      return;
    }
    two = false; moved = false; dragging = false;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    lp = setTimeout(() => {
      if (moved) return;
      const p = posAt(sx, sy); if (p === undefined) return;
      const w = wordRange(view, p);
      dragging = true;
      try { navigator.vibrate?.(15); } catch { /* yok say */ }
      if (w) { anchor = w[0]; setSel(w[0], w[1]); } else { anchor = p; setSel(p, p); }
    }, 450);
  };

  const move = (e: TouchEvent) => {
    lastTouchAt = Date.now();
    if (two) {
      const x = (e.touches[0].clientX + (e.touches[1]?.clientX ?? e.touches[0].clientX)) / 2, y = (e.touches[0].clientY + (e.touches[1]?.clientY ?? e.touches[0].clientY)) / 2;
      if (Math.hypot(x - twoX, y - twoY) > 14) twoMoved = true;
      return;
    }
    const t = e.touches[0];
    if (dragging) {
      e.preventDefault();
      const p = posAt(t.clientX, t.clientY);
      if (p !== undefined) {
        const w = wordRange(view, p);
        const head = w ? (p >= anchor ? w[1] : w[0]) : p;
        setSel(anchor, head);
      }
      return;
    }
    if (Math.hypot(t.clientX - sx, t.clientY - sy) > 10) { moved = true; clearTimeout(lp); }
  };

  const end = (e: TouchEvent) => {
    lastTouchAt = Date.now();
    clearTimeout(lp);
    if (two) {
      if (e.touches.length === 0) {
        two = false;
        if (!twoMoved && Date.now() - twoAt < 400) {
          e.preventDefault();
          const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: twoX, clientY: twoY });
          (ev as any).__awTouch = true;
          dom.dispatchEvent(ev);
        }
      }
      return;
    }
    if (dragging) { dragging = false; e.preventDefault(); return; }
    if (moved || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const now = Date.now();
    taps = now - lastTap < 380 && Math.hypot(t.clientX - lastX, t.clientY - lastY) < 28 ? taps + 1 : 1;
    lastTap = now; lastX = t.clientX; lastY = t.clientY;
    if (taps < 2) return;
    const p = posAt(t.clientX, t.clientY); if (p === undefined) return;
    e.preventDefault(); // tarayıcının yakınlaştırma / kendi seçimi devreye girmesin
    const r = taps === 2 ? wordRange(view, p) : taps === 3 ? sentenceRange(view, p) : paraRange(view, p);
    if (r) setSel(r[0], r[1]);
    if (taps >= 4) taps = 0;
  };

  // sistem uzun basış menüsünü bastır (iki parmak dokunuşu hariç)
  const ctx = (e: MouseEvent) => {
    if ((e as any).__awTouch) return;
    if (Date.now() - lastTouchAt < 900) { e.preventDefault(); e.stopImmediatePropagation(); }
  };

  dom.addEventListener("touchstart", start, { passive: true });
  dom.addEventListener("touchmove", move, { passive: false });
  dom.addEventListener("touchend", end, { passive: false });
  dom.addEventListener("touchcancel", end, { passive: false });
  dom.addEventListener("contextmenu", ctx, true);
  return () => {
    clearTimeout(lp);
    dom.removeEventListener("touchstart", start); dom.removeEventListener("touchmove", move);
    dom.removeEventListener("touchend", end); dom.removeEventListener("touchcancel", end);
    dom.removeEventListener("contextmenu", ctx, true);
  };
}
