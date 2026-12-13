import { Node, mergeAttributes } from "@tiptap/core";
import { ShapeAttrs, defaultShape, shapeInnerSvg } from "../lib/shapes";
import type { ShapeKind } from "../lib/shapes";

const scaleOf = (editor: any): number => editor?.storage?.pagination?.layout?.scale || 1;

function startResize(opts: { e: PointerEvent; handle: HTMLElement; editor: any; startW: number; startH: number; keepRatio: boolean; apply: (w: number, h: number) => void; commit: (w: number, h: number) => void }) {
  const { e, handle, editor, startW, startH, keepRatio, apply, commit } = opts;
  e.preventDefault();
  e.stopPropagation();
  const sx = e.clientX;
  const sy = e.clientY;
  const ratio = startH / Math.max(1, startW);
  let w = startW;
  let h = startH;
  try {
    handle.setPointerCapture(e.pointerId);
  } catch {
    /* yok say */
  }
  const move = (ev: PointerEvent) => {
    const k = scaleOf(editor);
    w = Math.max(16, Math.round(startW + (ev.clientX - sx) / k));
    h = keepRatio ? Math.round(w * ratio) : Math.max(12, Math.round(startH + (ev.clientY - sy) / k));
    apply(w, h);
  };
  const up = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", up);
    handle.removeEventListener("pointercancel", up);
    commit(w, h);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", up);
  handle.addEventListener("pointercancel", up);
}

// ---------------- Görsel ----------------

export const AwImage = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      width: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const w = el.getAttribute("width") || el.style.width;
          const n = w ? parseFloat(w) : NaN;
          return Number.isFinite(n) ? Math.round(n) : null;
        },
      },
      height: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const h = el.getAttribute("height") || el.style.height;
          const n = h ? parseFloat(h) : NaN;
          return Number.isFinite(n) ? Math.round(n) : null;
        },
      },
      align: { default: "inline", parseHTML: (el: HTMLElement) => el.getAttribute("data-align") || "inline" },
      rotate: { default: 0, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-rotate")) || 0 },
    };
  },
  parseHTML() {
    return [{ tag: "img[src]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const a = node.attrs;
    const style = [a.width ? `width:${a.width}px` : "", a.height ? `height:${a.height}px` : "", a.rotate ? `transform:rotate(${a.rotate}deg)` : ""].filter(Boolean).join(";");
    return ["img", mergeAttributes({ src: a.src, alt: a.alt || "", "data-align": a.align, "data-rotate": a.rotate || 0, ...(style ? { style } : {}) }, { class: HTMLAttributes.class })];
  },
  addCommands() {
    return {
      setImage:
        (attrs: any) =>
        ({ commands }: any) =>
          commands.insertContent({ type: "image", attrs }),
      updateImage:
        (attrs: any) =>
        ({ tr, state, dispatch }: any) => {
          const sel: any = state.selection;
          if (!sel.node || sel.node.type.name !== "image") return false;
          if (dispatch) dispatch(tr.setNodeMarkup(sel.from, undefined, { ...sel.node.attrs, ...attrs }));
          return true;
        },
    } as any;
  },
  addNodeView() {
    return ({ node, getPos, editor }: any) => {
      let current = node;
      const dom = document.createElement("span");
      dom.className = "aw-img";
      dom.contentEditable = "false";
      const img = document.createElement("img");
      img.draggable = false;
      dom.append(img);
      const handles: HTMLElement[] = [];
      const mk = (pos: string, kind: "resize" | "crop") => {
        const h = document.createElement("span");
        h.className = "aw-handle aw-h-" + pos + (kind === "crop" ? " aw-crop" : "");
        h.title = kind === "resize" ? "Boyutlandırmak için sürükleyin" : "Kırpmak için içeri doğru sürükleyin";
        h.dataset.pos = pos;
        h.dataset.kind = kind;
        dom.append(h);
        handles.push(h);
      };
      for (const c of ["nw", "ne", "sw", "se"]) mk(c, "resize");
      for (const c of ["n", "e", "s", "w"]) mk(c, "crop");

      const apply = (n: any) => {
        const a = n.attrs;
        if (img.getAttribute("src") !== a.src) img.src = a.src || "";
        img.alt = a.alt || "";
        img.style.width = a.width ? a.width + "px" : "";
        img.style.height = a.height ? a.height + "px" : "auto";
        img.style.transform = a.rotate ? `rotate(${a.rotate}deg)` : "";
        dom.dataset.align = a.align || "inline";
      };
      apply(node);

      const cropImage = (l: number, t: number, r: number, bt: number, dispW: number, dispH: number) =>
        new Promise<void>((resolve) => {
          const im = new Image();
          im.onload = () => {
            const nw = im.naturalWidth, nh = im.naturalHeight;
            const sx = Math.round((l / dispW) * nw), sy = Math.round((t / dispH) * nh);
            const sw = Math.max(1, Math.round(((dispW - l - r) / dispW) * nw)), sh = Math.max(1, Math.round(((dispH - t - bt) / dispH) * nh));
            const cv = document.createElement("canvas");
            cv.width = sw; cv.height = sh;
            cv.getContext("2d")!.drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
            const pos = getPos();
            if (typeof pos === "number") {
              const src = cv.toDataURL(current.attrs.src?.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png", 0.95);
              editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, src, width: Math.round(dispW - l - r), height: Math.round(dispH - t - bt) }));
            }
            resolve();
          };
          im.onerror = () => resolve();
          im.src = current.attrs.src;
        });

      for (const handle of handles) {
        handle.addEventListener("pointerdown", (e: PointerEvent) => {
          const pos = handle.dataset.pos!;
          const rc = img.getBoundingClientRect();
          const k = scaleOf(editor);
          const w0 = rc.width / k;
          const h0 = rc.height / k;
          if (handle.dataset.kind === "resize") {
            const sx = pos.includes("w") ? -1 : 1;
            const sy = pos.includes("n") ? -1 : 1;
            e.preventDefault();
            e.stopPropagation();
            let w = w0, h = h0;
            try { handle.setPointerCapture(e.pointerId); } catch { /* yok say */ }
            const x0 = e.clientX, y0 = e.clientY, ratio = h0 / Math.max(1, w0);
            const move = (ev: PointerEvent) => {
              const dx = ((ev.clientX - x0) / scaleOf(editor)) * sx;
              const dy = ((ev.clientY - y0) / scaleOf(editor)) * sy;
              // oran korunur; köşenin daha çok sürüklenen yönü esas alınır
              w = Math.max(16, Math.round(w0 + (Math.abs(dx) >= Math.abs(dy / Math.max(ratio, 0.01)) ? dx : dy / Math.max(ratio, 0.01))));
              h = Math.round(w * ratio);
              img.style.width = w + "px";
              img.style.height = h + "px";
            };
            const up = () => {
              handle.removeEventListener("pointermove", move);
              handle.removeEventListener("pointerup", up);
              handle.removeEventListener("pointercancel", up);
              const p2 = getPos();
              if (typeof p2 === "number") editor.view.dispatch(editor.state.tr.setNodeMarkup(p2, undefined, { ...current.attrs, width: w, height: h }));
            };
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", up);
            handle.addEventListener("pointercancel", up);
            return;
          }
          // kenardan kırpma
          e.preventDefault();
          e.stopPropagation();
          try { handle.setPointerCapture(e.pointerId); } catch { /* yok say */ }
          const x0 = e.clientX, y0 = e.clientY;
          const cr = { l: 0, t: 0, r: 0, b: 0 };
          const move = (ev: PointerEvent) => {
            const dx = (ev.clientX - x0) / scaleOf(editor);
            const dy = (ev.clientY - y0) / scaleOf(editor);
            if (pos === "w") cr.l = Math.max(0, Math.min(w0 - 16, dx));
            if (pos === "e") cr.r = Math.max(0, Math.min(w0 - 16, -dx));
            if (pos === "n") cr.t = Math.max(0, Math.min(h0 - 16, dy));
            if (pos === "s") cr.b = Math.max(0, Math.min(h0 - 16, -dy));
            img.style.clipPath = `inset(${cr.t}px ${cr.r}px ${cr.b}px ${cr.l}px)`;
          };
          const up = () => {
            handle.removeEventListener("pointermove", move);
            handle.removeEventListener("pointerup", up);
            handle.removeEventListener("pointercancel", up);
            img.style.clipPath = "";
            if (cr.l || cr.t || cr.r || cr.b) cropImage(cr.l, cr.t, cr.r, cr.b, w0, h0);
          };
          handle.addEventListener("pointermove", move);
          handle.addEventListener("pointerup", up);
          handle.addEventListener("pointercancel", up);
        });
      }

      return {
        dom,
        update(n: any) {
          if (n.type !== current.type) return false;
          current = n;
          apply(n);
          return true;
        },
        selectNode() {
          dom.classList.add("selected");
        },
        deselectNode() {
          dom.classList.remove("selected");
        },
        stopEvent(e: Event) {
          return handles.includes(e.target as HTMLElement);
        },
        ignoreMutation() {
          return true;
        },
      };
    };
  },
});

// ---------------- Şekil / metin kutusu ----------------

export const Shape = Node.create({
  name: "shape",
  group: "block",
  content: "text*",
  defining: true,
  isolating: true,
  draggable: false,
  addAttributes() {
    const d = defaultShape("rect");
    return {
      kind: { default: d.kind, parseHTML: (el: HTMLElement) => el.getAttribute("data-shape") || d.kind },
      width: { default: d.width, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-w")) || d.width },
      height: { default: d.height, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-h")) || d.height },
      fill: { default: d.fill, parseHTML: (el: HTMLElement) => el.getAttribute("data-fill") || d.fill },
      stroke: { default: d.stroke, parseHTML: (el: HTMLElement) => el.getAttribute("data-stroke") || d.stroke },
      strokeWidth: { default: d.strokeWidth, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-sw")) || d.strokeWidth },
      align: { default: "left", parseHTML: (el: HTMLElement) => el.getAttribute("data-align") || "left" },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-shape]", preserveWhitespace: "full" }];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return ["div", { class: "aw-shape-static", "data-shape": a.kind, "data-w": a.width, "data-h": a.height, "data-fill": a.fill, "data-stroke": a.stroke, "data-sw": a.strokeWidth, "data-align": a.align, style: `width:${a.width}px;min-height:${a.height}px;border:${a.strokeWidth}px solid ${a.stroke};padding:6px` }, 0];
  },
  addCommands() {
    return {
      insertShape:
        (kind: ShapeKind) =>
        ({ chain }: any) =>
          chain().insertContent([{ type: "shape", attrs: defaultShape(kind) }, { type: "paragraph" }]).run(),
      updateShape:
        (attrs: Partial<ShapeAttrs>) =>
        ({ state, tr, dispatch }: any) => {
          const $from = state.selection.$from;
          for (let d = $from.depth; d > 0; d--) {
            const n = $from.node(d);
            if (n.type.name === "shape") {
              if (dispatch) dispatch(tr.setNodeMarkup($from.before(d), undefined, { ...n.attrs, ...attrs }));
              return true;
            }
          }
          return false;
        },
      deleteShape:
        () =>
        ({ state, tr, dispatch }: any) => {
          const $from = state.selection.$from;
          for (let d = $from.depth; d > 0; d--) {
            const n = $from.node(d);
            if (n.type.name === "shape") {
              if (dispatch) dispatch(tr.delete($from.before(d), $from.after(d)));
              return true;
            }
          }
          return false;
        },
    } as any;
  },
  addNodeView() {
    return ({ node, getPos, editor }: any) => {
      let current = node;
      const dom = document.createElement("div");
      dom.className = "aw-shape";
      const svgBox = document.createElement("div");
      svgBox.className = "aw-shape-svg";
      svgBox.contentEditable = "false";
      const contentDOM = document.createElement("div");
      contentDOM.className = "aw-shape-text";
      const handle = document.createElement("span");
      handle.className = "aw-handle";
      handle.contentEditable = "false";
      handle.title = "Boyutlandırmak için sürükleyin";
      dom.append(svgBox, contentDOM, handle);

      const apply = (n: any) => {
        const a = n.attrs as ShapeAttrs;
        dom.style.width = a.width + "px";
        dom.style.height = a.height + "px";
        dom.dataset.align = a.align;
        dom.dataset.kind = a.kind;
        svgBox.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${a.width}" height="${a.height}" viewBox="0 0 ${a.width} ${a.height}">${shapeInnerSvg(a)}</svg>`;
        contentDOM.style.textAlign = a.align === "center" ? "center" : a.align === "right" ? "right" : "left";
      };
      apply(node);

      handle.addEventListener("pointerdown", (e: PointerEvent) => {
        startResize({
          e,
          handle,
          editor,
          startW: current.attrs.width,
          startH: current.attrs.height,
          keepRatio: false,
          apply: (w, h) => {
            dom.style.width = w + "px";
            dom.style.height = h + "px";
            svgBox.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${shapeInnerSvg({ ...current.attrs, width: w, height: h })}</svg>`;
          },
          commit: (w, h) => {
            const pos = getPos();
            if (typeof pos === "number") editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width: w, height: h }));
          },
        });
      });

      return {
        dom,
        contentDOM,
        update(n: any) {
          if (n.type !== current.type) return false;
          current = n;
          apply(n);
          return true;
        },
        stopEvent(e: Event) {
          return e.target === handle;
        },
        ignoreMutation(m: any) {
          return svgBox.contains(m.target) || m.target === dom || m.target === handle;
        },
      };
    };
  },
});
