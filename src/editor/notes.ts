import { Node, mergeAttributes } from "@tiptap/core";

/** Dipnot (satır içi, otomatik numaralı; .docx'te gerçek Word dipnotu olur) ve canlı içindekiler tablosu. */

export const Footnote = Node.create({
  name: "footnote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { text: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-fn") || "" } };
  },
  parseHTML() {
    return [{ tag: "sup[data-fn]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["sup", mergeAttributes({ class: "aw-fn", "data-fn": node.attrs.text, title: node.attrs.text }, HTMLAttributes)];
  },
  addCommands() {
    return {
      insertFootnote:
        (text: string) =>
        ({ chain }: any) =>
          chain().focus().insertContent({ type: "footnote", attrs: { text } }).run(),
      updateFootnote:
        (pos: number, text: string | null) =>
        ({ state, tr, dispatch }: any) => {
          const n = state.doc.nodeAt(pos);
          if (!n || n.type.name !== "footnote") return false;
          if (dispatch) dispatch(text === null ? tr.delete(pos, pos + n.nodeSize) : tr.setNodeMarkup(pos, undefined, { text }));
          return true;
        },
    } as any;
  },
});

export interface TocEntry {
  level: number;
  text: string;
  pos: number;
  page: number;
}

export function computeToc(editor: any, maxLevel: number): TocEntry[] {
  const L = editor.storage.pagination?.layout;
  const out: TocEntry[] = [];
  const view = editor.view;
  const rootTop = view.dom.getBoundingClientRect().top;
  const stride = L ? L.contentH + L.marginTop + L.marginBottom + L.gap : 0;
  editor.state.doc.descendants((n: any, pos: number) => {
    if (n.type.name !== "heading") return false;
    if (n.attrs.level > maxLevel) return false;
    const text = n.textContent.trim();
    if (!text) return false;
    let page = 1;
    if (L && stride) {
      const el = view.nodeDOM(pos) as HTMLElement | null;
      if (el?.getBoundingClientRect) {
        const y = (el.getBoundingClientRect().top - rootTop) / (L.scale || 1);
        page = Math.max(1, Math.floor((y + 2) / stride) + 1);
      }
    }
    out.push({ level: n.attrs.level, text, pos, page });
    return false;
  });
  return out;
}

export const Toc = Node.create({
  name: "toc",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addStorage() {
    return { entries: [] as TocEntry[] };
  },
  addAttributes() {
    return {
      maxLevel: { default: 3, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-max")) || 3 },
      title: { default: "İÇİNDEKİLER", parseHTML: (el: HTMLElement) => el.getAttribute("data-title") || "İÇİNDEKİLER" },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-toc]" }];
  },
  renderHTML({ node }) {
    return ["div", { "data-toc": "1", "data-max": node.attrs.maxLevel, "data-title": node.attrs.title, class: "aw-toc" }];
  },
  addCommands() {
    return {
      insertToc:
        (maxLevel = 3) =>
        ({ chain }: any) =>
          chain().focus().insertContent([{ type: "toc", attrs: { maxLevel } }, { type: "paragraph" }]).run(),
      updateToc:
        (attrs: any) =>
        ({ state, tr, dispatch }: any) => {
          let done = false;
          state.doc.descendants((n: any, pos: number) => {
            if (done || n.type.name !== "toc") return;
            done = true;
            if (dispatch) dispatch(tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...attrs }));
          });
          return done;
        },
    } as any;
  },
  addNodeView() {
    return ({ node, editor }: any) => {
      let cur = node;
      const dom = document.createElement("div");
      dom.className = "aw-toc";
      dom.contentEditable = "false";
      let sig = "";
      let raf = 0;
      const render = () => {
        raf = 0;
        if (!editor.view || editor.isDestroyed) return;
        const entries = computeToc(editor, cur.attrs.maxLevel);
        editor.storage.toc.entries = entries;
        const s = JSON.stringify([cur.attrs, entries.map((e) => [e.level, e.text, e.page])]);
        if (s === sig) return;
        sig = s;
        dom.innerHTML = "";
        const t = document.createElement("div");
        t.className = "aw-toc-title";
        t.textContent = cur.attrs.title;
        dom.appendChild(t);
        if (!entries.length) {
          const e = document.createElement("div");
          e.className = "aw-toc-empty";
          e.textContent = "Henüz başlık yok. Metne Başlık 1/2/3 stili uygulayın; liste kendiliğinden dolar.";
          dom.appendChild(e);
        }
        for (const en of entries) {
          const row = document.createElement("div");
          row.className = "aw-toc-row";
          row.style.paddingLeft = (en.level - 1) * 1.2 + "em";
          row.innerHTML = '<span class="t"></span><span class="d"></span><span class="p"></span>';
          (row.querySelector(".t") as HTMLElement).textContent = en.text;
          (row.querySelector(".p") as HTMLElement).textContent = String(en.page);
          row.addEventListener("mousedown", (ev) => {
            ev.preventDefault();
            editor.chain().focus().setTextSelection(en.pos + 1).scrollIntoView().run();
          });
          dom.appendChild(row);
        }
      };
      const schedule = () => {
        if (!raf) raf = requestAnimationFrame(render);
      };
      editor.on("transaction", schedule);
      schedule();
      return {
        dom,
        update(n: any) {
          if (n.type !== cur.type) return false;
          cur = n;
          schedule();
          return true;
        },
        stopEvent: () => true,
        ignoreMutation: () => true,
        destroy() {
          editor.off("transaction", schedule);
          if (raf) cancelAnimationFrame(raf);
        },
      };
    };
  },
});
