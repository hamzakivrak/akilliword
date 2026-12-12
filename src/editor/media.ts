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
      const handle = document.createElement("span");
      handle.className = "aw-handle";
      handle.title = "Boyutlandırmak için sürükleyin";
      dom.append(img, handle);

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

      handle.addEventListener("pointerdown", (e: PointerEvent) => {
        const r = img.getBoundingClientRect();
        const k = scaleOf(editor);
        const w0 = r.width / k;
        const h0 = r.height / k;
        startResize({
          e,
          handle,
          editor,
          startW: w0,
          startH: h0,
          keepRatio: true,
          apply: (w, h) => {
            img.style.width = w + "px";
            img.style.height = h + "px";
          },
          commit: (w, h) => {
            const pos = getPos();
            if (typeof pos === "number") editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width: w, height: h }));
          },
        });
      });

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
          return e.target === handle;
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
