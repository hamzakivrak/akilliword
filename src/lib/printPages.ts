import type { PageSettings } from "../types";
import { pageDims } from "./units";

/**
 * Ekranda ne varsa kâğıtta/PDF'te o: her sayfa, ekrandaki yaprağın (antet, kenarlık, numara) ve o yaprağa düşen
 * içeriğin kopyasından kurulur. Tarayıcının kendi sayfalaması devreye girmediği için satırlar kaymaz.
 */
export function buildPrintPages(page: PageSettings): HTMLElement | null {
  const area = document.querySelector(".aw-pane.focus .aw-sheetarea, .aw-sheetarea") as HTMLElement | null;
  const edBox = area?.querySelector(".aw-editor") as HTMLElement | null;
  const pm = edBox?.querySelector(".ProseMirror") as HTMLElement | null;
  if (!area || !edBox || !pm) return null;
  const k = area.getBoundingClientRect().width / area.offsetWidth || 1;
  const d = pageDims(page);
  const root = document.createElement("div");
  root.id = "aw-print";
  const kids = (Array.from(pm.children) as HTMLElement[])
    .filter((c) => !c.classList.contains("aw-pb"))
    .map((el) => ({ el, r: el.getBoundingClientRect() }));
  const heads = { h1: 0, h2: 0, h3: 0 };
  const before = kids.map(({ el }) => {
    const s = `awh1 ${heads.h1} awh2 ${heads.h2} awh3 ${heads.h3}`;
    el.querySelectorAll?.("[data-num]");
    const t = el.tagName.toLowerCase();
    if (el.hasAttribute("data-num")) {
      if (t === "h1") { heads.h1++; heads.h2 = heads.h3 = 0; } else if (t === "h2") { heads.h2++; heads.h3 = 0; } else if (t === "h3") heads.h3++;
    }
    return s;
  });
  for (const sh of Array.from(area.querySelectorAll(":scope > .aw-sheet")) as HTMLElement[]) {
    const s = sh.getBoundingClientRect();
    const pg = document.createElement("div");
    pg.className = "aw-pp";
    pg.style.cssText = area.style.cssText + `;position:relative;top:auto;left:auto;transform:none;width:${d.w}cm;height:${d.h}cm;`;
    const sheet = sh.cloneNode(true) as HTMLElement;
    sheet.style.top = "0";
    sheet.querySelectorAll(".hint, .aw-mhandle, .aw-ir-bar").forEach((x) => x.remove());
    pg.appendChild(sheet);
    const ed = document.createElement("div");
    ed.className = "aw-editor";
    ed.style.cssText = edBox.style.cssText;
    const body = document.createElement("div");
    body.className = "ProseMirror";
    kids.forEach(({ el, r }, i) => {
      if (r.bottom < s.top + 1 || r.top > s.bottom - 1) return;
      const c = el.cloneNode(true) as HTMLElement;
      c.querySelectorAll?.(".aw-handle, .column-resize-handle").forEach((x) => x.remove());
      c.classList.remove("ProseMirror-selectednode");
      const w = document.createElement("div");
      w.style.cssText = `position:absolute;left:${(r.left - s.left) / k}px;top:${(r.top - s.top) / k}px;width:${r.width / k + 0.02}px;counter-reset:${before[i]};`;
      c.style.setProperty("margin", "0", "important");
      w.appendChild(c);
      body.appendChild(w);
    });
    ed.appendChild(body);
    pg.appendChild(ed);
    root.appendChild(pg);
  }
  return root;
}

export async function printPages(page: PageSettings) {
  const root = buildPrintPages(page);
  if (!root) return false;
  const d = pageDims(page);
  const st = document.createElement("style");
  st.textContent = `@page { size: ${d.w}cm ${d.h}cm; margin: 0; }`;
  document.head.appendChild(st);
  document.body.appendChild(root);
  document.body.classList.add("aw-printing");
  await Promise.all(Array.from(root.querySelectorAll("img")).map((im) => (im.complete ? null : im.decode().catch(() => null))));
  let done = false;
  const clean = () => { if (done) return; done = true; window.removeEventListener("afterprint", clean); document.body.classList.remove("aw-printing"); root.remove(); st.remove(); };
  window.addEventListener("afterprint", clean);
  setTimeout(() => { window.print(); if (/android|iphone|ipad/i.test(navigator.userAgent)) setTimeout(clean, 60000); }, 50);
  return true;
}
