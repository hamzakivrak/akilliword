import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Görsel sayfalama.
 * Belge tek bir akış olarak tutulur; sayfa sınırlarına gelen satır/blok/tablo satırı, araya eklenen
 * boşluk parçalarıyla (widget) bir sonraki sayfanın başına itilir. Böylece hiçbir metin sayfa dışına
 * taşmaz. Ölçüm, boşluklar gizlenerek yapıldığından kararlıdır ve döngüye girmez.
 */

export interface PageLayout {
  contentH: number; // sayfa içerik yüksekliği (px)
  marginTop: number;
  marginBottom: number;
  gap: number; // sayfalar arası boşluk (px)
  scale: number; // görünüm yakınlaştırması
}

interface Brk {
  kind: "block" | "inline" | "row";
  pos: number;
  end: number;
  h: number;
}
export interface Plan {
  brks: Brk[];
  pages: number;
  sig: string;
}

export const paginationKey = new PluginKey<{ plan: Plan; deco: DecorationSet }>("awPagination");
const EMPTY: Plan = { brks: [], pages: 1, sig: "" };

function spacer(h: number, inline: boolean): HTMLElement {
  const el = document.createElement(inline ? "span" : "div");
  el.className = inline ? "aw-pbi" : "aw-pb";
  el.style.height = h + "px";
  el.setAttribute("contenteditable", "false");
  el.setAttribute("aria-hidden", "true");
  return el;
}

function buildDeco(doc: any, plan: Plan): DecorationSet {
  const decos = plan.brks.map((b) =>
    b.kind === "row"
      ? Decoration.node(b.pos, b.end, { class: "aw-rowbrk", style: `--aw-h:${b.h}px` })
      : Decoration.widget(b.pos, () => spacer(b.h, b.kind === "inline"), { side: -1, key: `${b.kind}:${b.pos}:${b.h}`, ignoreSelection: true })
  );
  return DecorationSet.create(doc, decos);
}

interface Unit {
  el: HTMLElement;
  pos: number;
  end: number;
  kind: "text" | "row" | "block" | "break";
  breakPos: number;
}

function collect(view: any): Unit[] {
  const units: Unit[] = [];
  const dom = (pos: number): HTMLElement | null => {
    try {
      const d = view.nodeDOM(pos);
      return d && d.nodeType === 1 ? (d as HTMLElement) : null;
    } catch {
      return null;
    }
  };
  const visit = (node: any, pos: number) => {
    const name = node.type.name;
    if (name === "table") {
      node.forEach((row: any, off: number) => {
        const rp = pos + 1 + off;
        const el = dom(rp);
        if (el) units.push({ el, pos: rp, end: rp + row.nodeSize, kind: "row", breakPos: rp });
      });
      return;
    }
    if (name === "bulletList" || name === "orderedList") {
      node.forEach((li: any, off: number) => item(li, pos + 1 + off));
      return;
    }
    if (name === "blockquote") {
      node.forEach((c: any, off: number) => visit(c, pos + 1 + off));
      return;
    }
    const el = dom(pos);
    if (!el) return;
    if (name === "pageBreak") {
      units.push({ el, pos, end: pos + node.nodeSize, kind: "break", breakPos: pos });
      return;
    }
    units.push({ el, pos, end: pos + node.nodeSize, kind: node.isTextblock ? "text" : "block", breakPos: pos });
  };
  const item = (li: any, pos: number) => {
    let first = true;
    li.forEach((c: any, off: number) => {
      const cp = pos + 1 + off;
      const n = c.type.name;
      if (n === "bulletList" || n === "orderedList") {
        c.forEach((li2: any, o2: number) => item(li2, cp + 1 + o2));
      } else {
        const el = dom(cp);
        if (el) units.push({ el, pos: cp, end: cp + c.nodeSize, kind: c.isTextblock ? "text" : "block", breakPos: first ? pos : cp });
      }
      first = false;
    });
  };
  view.state.doc.forEach((node: any, off: number) => visit(node, off));
  return units;
}

export interface Line {
  top: number; // doğal koordinat (kök üstüne göre)
  bottom: number;
  vTop: number; // ekran koordinatı
  vBottom: number;
  left: number;
}

function getLines(el: HTMLElement, base: number, k: number): Line[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 2);
  rects.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Line[] = [];
  for (const r of rects) {
    const last = lines[lines.length - 1];
    if (last && r.top < last.vBottom - 2) {
      last.vBottom = Math.max(last.vBottom, r.bottom);
      last.vTop = Math.min(last.vTop, r.top);
      last.left = Math.min(last.left, r.left);
    } else lines.push({ top: 0, bottom: 0, vTop: r.top, vBottom: r.bottom, left: r.left });
  }
  for (const l of lines) {
    l.top = (l.vTop - base) / k;
    l.bottom = (l.vBottom - base) / k;
  }
  return lines;
}

export interface GUnit {
  kind: "text" | "row" | "block" | "break";
  natTop: number;
  natBottom: number;
  pos: number;
  end: number;
  breakPos: number;
  getLines?: () => Line[];
}

/** Saf sayfalama algoritması (DOM'dan bağımsız, test edilebilir). */
export function layoutPlan(units: GUnit[], L: PageLayout, posAt: (u: GUnit, line: Line) => number | null): Plan {
  if (!units.length) return EMPTY;
  const mt = L.marginTop;
  const contentH = L.contentH;
  const stride = contentH + L.marginTop + L.marginBottom + L.gap;
  const pageTop = (p: number) => p * stride + mt;
  const pageBottom = (p: number) => p * stride + mt + contentH;
  const EPS = 0.75;

  let shift = 0;
  let p = 0;
  let force = false;
  let maxBottom = 0;
  const brks: Brk[] = [];

  for (const u of units) {
    const natTop = u.natTop;
    const natBottom = u.natBottom;
    let top = natTop + shift;
    let bottom = natBottom + shift;

    if (u.kind === "break") {
      force = true;
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    p = Math.max(p, Math.floor((top - mt + EPS) / stride));

    const pushBlock = () => {
      const h = Math.round(pageTop(p + 1) - top);
      if (h > 0) {
        brks.push({ kind: u.kind === "row" ? "row" : "block", pos: u.kind === "row" ? u.pos : u.breakPos, end: u.end, h });
        shift += h;
        top += h;
        bottom += h;
      }
      p++;
    };

    if (top > pageBottom(p) - 1) pushBlock();
    if (force) {
      force = false;
      if (top > pageTop(p) + 1) pushBlock();
    }

    if (bottom <= pageBottom(p) + EPS) {
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    const lines = u.kind === "text" && u.getLines ? u.getLines() : [];
    if (u.kind !== "text" || lines.length < 2) {
      // bölünemeyen birim: sığıyorsa bir sonraki sayfaya it, sayfadan büyükse taşmasına izin ver
      if (bottom - top <= contentH && top > pageTop(p) + 1) pushBlock();
      else p = Math.max(p, Math.floor((bottom - mt - 1) / stride));
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    // satır düzeyinde bölme
    const n = lines.length;
    const edge = (i: number) => (i === 0 ? natTop : i === n ? natBottom : (lines[i - 1].bottom + lines[i].top) / 2);
    let k0 = 0;
    let lastSplitPos = u.pos;
    let guard = 0;
    while (guard++ < 400) {
      let kk = -1;
      for (let i = k0; i < n; i++) {
        if (edge(i + 1) + shift > pageBottom(p) + EPS) {
          kk = i;
          break;
        }
      }
      if (kk < 0) break;
      const atTop = edge(k0) + shift <= pageTop(p) + 1;
      let s = kk;
      if (n - k0 >= 4 && !atTop) {
        if (s - k0 < 2) s = k0;
        else if (n - s < 2) {
          s = n - 2;
          if (s - k0 < 2) s = k0;
        }
      }
      if (atTop && s <= k0) s = Math.max(kk, k0 + 1);
      if (s >= n) break;

      if (s === k0) {
        // tüm kalan kısım bir sonraki sayfaya
        const h = Math.round(pageTop(p + 1) - (edge(k0) + shift));
        if (h > 0) {
          if (k0 === 0) brks.push({ kind: "block", pos: u.breakPos, end: u.end, h });
          else break;
          shift += h;
        }
        p++;
        continue;
      }
      const pos = posAt(u, lines[s]);
      if (pos === null || pos <= lastSplitPos || pos >= u.end - 1) break; // güvenli bölünemedi: taşmaya izin ver
      const h = Math.round(pageTop(p + 1) - (edge(s) + shift));
      if (h <= 0) break;
      brks.push({ kind: "inline", pos, end: pos, h });
      lastSplitPos = pos;
      shift += h;
      p++;
      k0 = s;
    }
    maxBottom = Math.max(maxBottom, natBottom + shift);
  }

  const pages = Math.max(p + 1, Math.floor((maxBottom - mt - 1) / stride) + 1, 1);
  const sig = brks.map((b) => `${b.kind[0]}${b.pos}:${b.h}`).join("|") + "#" + pages;
  return { brks, pages, sig };
}

function computePlan(view: any, L: PageLayout): Plan | null {
  const root = view.dom as HTMLElement;
  root.classList.add("aw-measuring");
  try {
    const units = collect(view);
    if (!units.length) return EMPTY;
    const base = root.getBoundingClientRect().top;
    const k = L.scale || 1;
    const g: GUnit[] = units.map((u) => {
      const r = u.el.getBoundingClientRect();
      return {
        kind: u.kind,
        natTop: (r.top - base) / k,
        natBottom: (r.bottom - base) / k,
        pos: u.pos,
        end: u.end,
        breakPos: u.breakPos,
        getLines: u.kind === "text" ? () => getLines(u.el, base, k) : undefined,
      };
    });
    return layoutPlan(g, L, (_u, line) => {
      const hit = view.posAtCoords({ left: line.left + 1, top: (line.vTop + line.vBottom) / 2 });
      return hit ? hit.pos : null;
    });
  } finally {
    root.classList.remove("aw-measuring");
  }
}

export const Pagination = Extension.create({
  name: "pagination",
  addStorage() {
    return {
      layout: null as PageLayout | null,
      onPages: null as ((n: number) => void) | null,
      refresh: (() => {}) as () => void,
      pages: 1,
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key: paginationKey,
        state: {
          init: () => ({ plan: EMPTY, deco: DecorationSet.empty }),
          apply(tr, value) {
            const meta = tr.getMeta(paginationKey) as Plan | undefined;
            if (meta) return { plan: meta, deco: buildDeco(tr.doc, meta) };
            if (tr.docChanged) return { plan: value.plan, deco: value.deco.map(tr.mapping, tr.doc) };
            return value;
          },
        },
        props: {
          decorations(state) {
            return paginationKey.getState(state)?.deco;
          },
        },
        view(view) {
          let raf = 0;
          let guard = 0;
          const run = () => {
            raf = 0;
            const L = storage.layout as PageLayout | null;
            if (!L || !view.dom.isConnected) return;
            let plan: Plan | null = null;
            try {
              plan = computePlan(view, L);
            } catch (e) {
              console.error("Sayfalama hatası", e);
              return;
            }
            if (!plan) return;
            if (storage.pages !== plan.pages) {
              storage.pages = plan.pages;
              storage.onPages?.(plan.pages);
            }
            const cur = paginationKey.getState(view.state)?.plan;
            if (!cur || cur.sig !== plan.sig) {
              if (++guard > 8) return; // olası titreşim: dur
              view.dispatch(view.state.tr.setMeta(paginationKey, plan).setMeta("addToHistory", false).setMeta("aw-skip", true));
            } else guard = 0;
          };
          const schedule = () => {
            if (!raf) raf = requestAnimationFrame(run);
          };
          storage.refresh = () => {
            guard = 0;
            schedule();
          };
          const onResize = () => schedule();
          window.addEventListener("resize", onResize);
          view.dom.addEventListener("load", onResize, true);
          (document as any).fonts?.ready?.then(schedule);
          schedule();
          return {
            update(v, prev) {
              if (v.state.doc !== prev.doc) guard = 0;
              schedule();
            },
            destroy() {
              if (raf) cancelAnimationFrame(raf);
              window.removeEventListener("resize", onResize);
              view.dom.removeEventListener("load", onResize, true);
            },
          };
        },
      }),
    ];
  },
});
