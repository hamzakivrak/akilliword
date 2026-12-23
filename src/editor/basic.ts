import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/** Yazı boyutu (textStyle işaretine eklenir). */
const autoCapKey = new PluginKey("awAutoCap");

export const FontSize = Extension.create({
  name: "fontSize",
  addOptions() {
    return { types: ["textStyle"] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el: HTMLElement) => el.style.fontSize || null,
            renderHTML: (a: any) => (a.fontSize ? { style: `font-size:${a.fontSize}` } : {}),
          },
          letterSpacing: {
            default: null,
            parseHTML: (el: HTMLElement) => el.style.letterSpacing || null,
            renderHTML: (a: any) => (a.letterSpacing ? { style: `letter-spacing:${a.letterSpacing}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        (size: string) =>
        ({ chain }: any) =>
          chain().setMark("textStyle", { fontSize: size }).run(),
      unsetFontSize:
        () =>
        ({ chain }: any) =>
          chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run(),
    } as any;
  },
});

/** Büyük/küçük harf görünümü (metni değiştirmez): textStyle'a textCase özniteliği. */
export const TextCase = Extension.create({
  name: "textCase",
  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          textCase: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-case") || null,
            renderHTML: (a: any) => {
              if (!a.textCase) return {};
              const css = a.textCase === "upper" ? "text-transform:uppercase" : a.textCase === "lower" ? "text-transform:lowercase" : a.textCase === "title" ? "text-transform:capitalize" : "font-variant:small-caps";
              return { "data-case": a.textCase, style: css };
            },
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setTextCase: (v: string | null) => ({ chain }: any) => (v ? chain().setMark("textStyle", { textCase: v }).run() : chain().setMark("textStyle", { textCase: null }).removeEmptyTextStyle().run()),
    } as any;
  },
});

const num = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const m = String(v).match(/^(-?[\d.]+)\s*(cm|pt|px)?$/i);
  if (!m) return null;
  let n = parseFloat(m[1]);
  const u = (m[2] || "cm").toLowerCase();
  if (u === "pt") n = n / 28.3465;
  if (u === "px") n = n / 37.795;
  return Math.round(n * 100) / 100;
};

/** Paragraf ve liste özellikleri: satır aralığı, girinti, ilk satır girintisi, paragraf sonrası boşluk, liste stili. */
export const ParagraphAttrs = Extension.create({
  name: "paragraphAttrs",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el: HTMLElement) => el.style.lineHeight || null,
            renderHTML: (a: any) => (a.lineHeight ? { style: /^[\d.]+$/.test(String(a.lineHeight)) ? `line-height:calc(${a.lineHeight} * var(--lhf, 1.149))` : `line-height:${a.lineHeight}` } : {}),
          },
          // boş paragrafın yüksekliğini belirleyen punto (Word: paragraf işareti boyutu)
          markSize: {
            default: null,
            parseHTML: (el: HTMLElement) => num(el.getAttribute("data-ms")),
            renderHTML: (a: any) => (a.markSize ? { "data-ms": a.markSize } : {}),
          },
          // sağ girinti (cm)
          indentRight: {
            default: null,
            parseHTML: (el: HTMLElement) => num(el.style.marginRight),
            renderHTML: (a: any) => (a.indentRight ? { style: `margin-right:${a.indentRight}cm` } : {}),
          },
          // Word'ün bu paragrafta sayfa başlattığı karakter konumu (sayfalama ipucu; bölünen yeni paragrafa geçmez)
          wbreak: { default: null, keepOnSplit: false, parseHTML: () => null, renderHTML: () => ({}) },
          keepNext: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-kn") ? true : null), renderHTML: (a: any) => (a.keepNext ? { "data-kn": "1" } : {}) },
          keepLines: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-kl") ? true : null), renderHTML: (a: any) => (a.keepLines ? { "data-kl": "1" } : {}) },
          indent: {
            default: null,
            parseHTML: (el: HTMLElement) => num(el.style.marginLeft),
            renderHTML: (a: any) => (a.indent ? { style: `margin-left:${a.indent}cm` } : {}),
          },
          firstLine: {
            default: null,
            parseHTML: (el: HTMLElement) => num(el.style.textIndent),
            renderHTML: (a: any) => (a.firstLine ? { style: `text-indent:${a.firstLine}cm` } : {}),
          },
          spaceBefore: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              const v = el.style.paddingTop;
              const m = v && v.match(/^([\d.]+)pt$/);
              return m ? parseFloat(m[1]) : null;
            },
            renderHTML: (a: any) => (a.spaceBefore !== null && a.spaceBefore !== undefined ? { style: `padding-top:${a.spaceBefore}pt` } : {}),
          },
          spaceAfter: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              const v = el.style.marginBottom;
              const m = v && v.match(/^([\d.]+)pt$/);
              return m ? parseFloat(m[1]) : null;
            },
            renderHTML: (a: any) => (a.spaceAfter !== null && a.spaceAfter !== undefined ? { style: `margin-bottom:${a.spaceAfter}pt` } : {}),
          },
        },
      },
      {
        types: ["heading"],
        attributes: {
          // Word'den gelen başlık: programın başlık görünümü değil, belgenin kendi biçimi geçerlidir
          asIs: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-asis") ? true : null), renderHTML: (a: any) => (a.asIs ? { "data-asis": "1" } : {}) },
          numStyle: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-num"),
            renderHTML: (a: any) => (a.numStyle ? { "data-num": a.numStyle } : {}),
          },
        },
      },
      {
        types: ["listItem"],
        attributes: {
          // Word'deki gerçek girinti (px, üst maddeye göre) ve ilk satır farkı
          left: { default: null, parseHTML: (el: HTMLElement) => (el.hasAttribute("data-l") ? Number(el.getAttribute("data-l")) : null), renderHTML: (a: any) => (a.left !== null && a.left !== undefined ? { "data-l": a.left, style: `margin-left:${a.left}px` } : {}) },
          first: { default: null, parseHTML: (el: HTMLElement) => (el.hasAttribute("data-f") ? Number(el.getAttribute("data-f")) : null), renderHTML: (a: any) => (a.first ? { "data-f": a.first, style: `--aw-lf:${a.first}px` } : {}) },
        },
      },
      {
        types: ["bulletList", "orderedList"],
        attributes: {
          exactIndent: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-xi") ? true : null), renderHTML: (a: any) => (a.exactIndent ? { "data-xi": "1" } : {}) },
          listStyle: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-list-style"),
            renderHTML: (a: any) => {
              const out: Record<string, any> = {};
              if (a.listStyle) out["data-list-style"] = a.listStyle;
              if (a.start && Number(a.start) !== 1) out.style = `--aw-start:${Number(a.start)}`;
              return out;
            },
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const shift = (delta: number) => () => {
      const ed: any = this.editor;
      if (ed.isActive("listItem") || ed.isActive("tableCell") || ed.isActive("tableHeader")) return false;
      const { state, view } = ed;
      const { from, to, empty, $from } = state.selection;
      if (empty && $from.parentOffset !== 0) return false; // satır ortasında: varsayılan davranış
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (n: any, pos: number) => {
        if (n.type.name === "paragraph" || n.type.name === "heading") {
          const cur = Number(n.attrs.firstLine || 0);
          const next = Math.max(0, Math.round((cur + delta) * 100) / 100);
          tr.setNodeMarkup(pos, undefined, { ...n.attrs, firstLine: next || null });
          return false;
        }
        return true;
      });
      if (!tr.docChanged) return false;
      view.dispatch(tr);
      return true;
    };
    return { Tab: shift(1), "Shift-Tab": shift(-1) };
  },
  addCommands() {
    const setPara =
      (attrs: Record<string, any>) =>
      ({ chain }: any) =>
        chain().updateAttributes("paragraph", attrs).updateAttributes("heading", attrs).run();
    return {
      setLineHeight: (v: string | null) => setPara({ lineHeight: v }),
      setIndent: (cm: number | null) => setPara({ indent: cm || null }),
      setFirstLine: (cm: number | null) => setPara({ firstLine: cm || null }),
      setSpaceAfter: (pt: number | null) => setPara({ spaceAfter: pt }),
      setSpaceBefore: (pt: number | null) => setPara({ spaceBefore: pt }),
      changeIndent:
        (delta: number) =>
        ({ editor, chain }: any) => {
          if (editor.isActive("listItem")) return delta > 0 ? chain().sinkListItem("listItem").run() : chain().liftListItem("listItem").run();
          const cur = Number(editor.getAttributes("paragraph").indent || editor.getAttributes("heading").indent || 0);
          const next = Math.max(0, Math.round((cur + delta) * 100) / 100);
          return setPara({ indent: next || null })({ chain });
        },
    } as any;
  },
});

// ---------- listeler ----------

export const LIST_STYLES: { id: string; label: string; sample: string; kind: "bullet" | "ordered" }[] = [
  { id: "disc", label: "Dolu daire", sample: "•", kind: "bullet" },
  { id: "circle", label: "Boş daire", sample: "◦", kind: "bullet" },
  { id: "square", label: "Kare", sample: "▪", kind: "bullet" },
  { id: "dash", label: "Tire", sample: "–", kind: "bullet" },
  { id: "arrow", label: "Ok", sample: "➤", kind: "bullet" },
  { id: "check", label: "Onay işareti", sample: "✓", kind: "bullet" },
  { id: "decimal", label: "1. 2. 3.", sample: "1.", kind: "ordered" },
  { id: "decimal-paren", label: "1) 2) 3)", sample: "1)", kind: "ordered" },
  { id: "lower-alpha", label: "a. b. c.", sample: "a.", kind: "ordered" },
  { id: "lower-alpha-paren", label: "a) b) c)", sample: "a)", kind: "ordered" },
  { id: "upper-alpha", label: "A. B. C.", sample: "A.", kind: "ordered" },
  { id: "upper-alpha-paren", label: "A) B) C)", sample: "A)", kind: "ordered" },
  { id: "lower-roman", label: "i. ii. iii.", sample: "i.", kind: "ordered" },
  { id: "lower-roman-paren", label: "i) ii) iii)", sample: "i)", kind: "ordered" },
  { id: "upper-roman", label: "I. II. III.", sample: "I.", kind: "ordered" },
  { id: "upper-roman-paren", label: "I) II) III)", sample: "I)", kind: "ordered" },
  { id: "legal", label: "1. 1.1 1.1.1", sample: "1.1", kind: "ordered" },
  { id: "outline", label: "1. a. i. (anahat)", sample: "a.", kind: "ordered" },
];

const MULTI = new Set(["legal", "outline"]);

function isList(n: any) {
  return n && (n.type.name === "bulletList" || n.type.name === "orderedList");
}

/** İmleci içeren en içteki liste (pos, node, depth). */
export function innermostList(state: any): { pos: number; node: any; depth: number } | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (isList(n)) return { pos: $from.before(d), node: n, depth: d };
  }
  return null;
}

/** Liste biçimi elle değiştirilince Word'den gelen sabit numara/girinti bırakılır. */
function clearWordNum(tr: any, cur: { pos: number; node: any }) {
  cur.node.forEach((it: any, off: number) => {
    if (it.attrs.num || it.attrs.left !== null || it.attrs.first) tr.setNodeMarkup(cur.pos + 1 + off, undefined, { ...it.attrs, num: null, left: null, first: null });
  });
}

/** Word numaralı listede imlecin bulunduğu maddeden itibaren yeni sayaç başlatır. */
function renumWord(tr: any, cur: { pos: number; node: any }, at: number, start: number): boolean {
  let on = false, any = false;
  const id = "r" + Date.now().toString(36);
  cur.node.forEach((it: any, off: number) => {
    const p = cur.pos + 1 + off;
    if (at >= p && at < p + it.nodeSize) on = true;
    const I = it.attrs.num;
    if (!on || !I) return;
    any = true;
    const starts = [...I.starts];
    starts[I.lvl] = start;
    tr.setNodeMarkup(p, undefined, { ...it.attrs, num: { ...I, id, starts } });
  });
  return any;
}

/** Çok düzeyli stiller (1.1, anahat) alt listelere otomatik taşınır; numaralama karışmaz. */
const normalizeKey = new PluginKey("awListNormalize");

export const ListTools = Extension.create({
  name: "listTools",
  addCommands() {
    return {
      setListStyle:
        (style: string, kind: "bullet" | "ordered") =>
        ({ tr, dispatch, chain, state }: any) => {
          const wantType = kind === "ordered" ? "orderedList" : "bulletList";
          const type = state.schema.nodes[wantType];
          if (!innermostList({ selection: tr.selection })) {
            const ok = kind === "ordered" ? chain().toggleOrderedList().run() : chain().toggleBulletList().run();
            if (!ok) return false;
          }
          if (!dispatch) return true;
          // iç içe listede yalnız imlecin bulunduğu düzey değişir
          const cur = innermostList({ selection: tr.selection });
          if (!cur) return false;
          tr.setNodeMarkup(cur.pos, type, { ...cur.node.attrs, listStyle: style, exactIndent: null });
          clearWordNum(tr, cur);
          return true;
        },
      restartNumbering:
        () =>
        ({ state, tr, dispatch }: any) => {
          const cur = innermostList(state);
          if (!cur || cur.node.type.name !== "orderedList") return false;
          if (dispatch) { if (!renumWord(tr, cur, state.selection.from, 1)) tr.setNodeMarkup(cur.pos, undefined, { ...cur.node.attrs, start: 1 }); dispatch(tr); }
          return true;
        },
      setListStart:
        (n: number) =>
        ({ state, tr, dispatch }: any) => {
          const cur = innermostList(state);
          if (!cur || cur.node.type.name !== "orderedList") return false;
          if (dispatch) { if (!renumWord(tr, cur, state.selection.from, Math.max(0, Math.round(n)))) tr.setNodeMarkup(cur.pos, undefined, { ...cur.node.attrs, start: Math.max(0, Math.round(n)) }); dispatch(tr); }
          return true;
        },
      /** Aynı düzeydeki önceki numaralı listeden devam eder. `which` = kaç liste geriye (1 = hemen önceki). */
      continueNumbering:
        (which = 1) =>
        ({ state, tr, dispatch }: any) => {
          const cur = innermostList(state);
          if (!cur || cur.node.type.name !== "orderedList") return false;
          const $pos = state.doc.resolve(cur.pos);
          const parent = $pos.parent;
          const idx = $pos.index();
          let found = 0;
          for (let i = idx - 1; i >= 0; i--) {
            const sib = parent.child(i);
            if (sib.type.name === "orderedList") {
              found++;
              if (found === which) {
                const start = (Number(sib.attrs.start) || 1) + sib.childCount;
                if (dispatch) dispatch(tr.setNodeMarkup(cur.pos, undefined, { ...cur.node.attrs, start, listStyle: cur.node.attrs.listStyle || sib.attrs.listStyle }));
                return true;
              }
            }
          }
          return false;
        },
    } as any;
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      // cümle başı otomatik büyük harf (Geri tuşu hemen sonrasında küçüğe döndürür)
      new Plugin({
        key: autoCapKey,
        state: { init: () => null as any, apply(tr: any, v: any) { const m = tr.getMeta(autoCapKey); if (m !== undefined) return m; return tr.docChanged || tr.selectionSet ? (v && tr.mapping.map(v.pos) === tr.selection.from ? { ...v, pos: tr.mapping.map(v.pos) } : null) : v; } },
        props: {
          handleKeyDown(view: any, ev: KeyboardEvent) {
            if (ev.key !== "Backspace") return false;
            const st = autoCapKey.getState(view.state);
            if (!st || view.state.selection.from !== st.pos || !view.state.selection.empty) {
              // paragraf başında Geri: önce ilk satır girintisi, sonra sol girinti kalkar (Word gibi)
              const sel = view.state.selection;
              if (!sel.empty || sel.$from.parentOffset !== 0 || ev.ctrlKey || ev.altKey || ev.metaKey) return false;
              const par = sel.$from.parent;
              if (!["paragraph", "heading"].includes(par.type.name) || sel.$from.depth > 0 && sel.$from.node(sel.$from.depth - 1).type.name === "listItem") return false;
              const fl = Number(par.attrs.firstLine || 0), ind = Number(par.attrs.indent || 0);
              if (!fl && !ind) return false;
              const attrs = fl ? { ...par.attrs, firstLine: null } : { ...par.attrs, indent: ind - 1 > 0.01 ? Math.round((ind - 1) * 100) / 100 : null };
              view.dispatch(view.state.tr.setNodeMarkup(sel.$from.before(), undefined, attrs));
              return true;
            }
            view.dispatch(view.state.tr.insertText(st.orig, st.pos - st.orig.length, st.pos).setMeta(autoCapKey, null));
            return true;
          },
          handleTextInput(view: any, from: number, to: number, text: string) {
            try { if (localStorage.getItem("aw.autoCap") === "0") return false; } catch { /* yok say */ }
            if (text.length !== 1 || !/\p{Ll}/u.test(text)) return false;
            const { state } = view;
            const $from = state.doc.resolve(from);
            if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return false;
            const before = $from.parent.textBetween(0, $from.parentOffset);
            let inCell = false;
            for (let d = $from.depth; d > 0; d--) { const nn = $from.node(d).type.name; if (nn === "tableCell" || nn === "tableHeader") inCell = true; }
            if (before.trim() === "") {
              // paragraf başı (Enter sonrası): tablo hücrelerinde veri girişini bozmamak için uygulanmaz
              if (inCell || !["paragraph", "heading"].includes($from.parent.type.name)) return false;
            } else {
              const m = before.match(/(\S+?)([.!?…])\s+$/u);
              if (!m) return false;
              const word = m[1].replace(/^[("'“‘\[]+/, "");
              if (!word || /\d/.test(word) || word.length < 2 && !/^[\p{Lu}]$/u.test(word)) return false;
              if (word.length === 1) return false;
              if (m[2] === "." && /^(vb|vs|örn|bkz|sn|dr|no|prof|doç|yrd|av|müh|mah|cad|sok|tel|sf|ör|vd|yy|age|etc|mr|mrs|ms|fig)$/iu.test(word)) return false;
            }
            const up = text === "i" ? "İ" : text.toLocaleUpperCase("tr");
            if (up === text) return false;
            const tr = state.tr.insertText(up, from, to).setMeta(autoCapKey, { pos: from + 1, orig: text });
            view.dispatch(tr);
            return true;
          },
        },
      }),
      // "1." "a)" "A." "i." "IV)" yazıp boşluk bırakınca otomatik numaralı liste
      new Plugin({
        key: new PluginKey("awAutoList"),
        props: {
          handleTextInput(view: any, from: number, _to: number, text: string) {
            if (text !== " ") return false;
            const { state } = view;
            const $from = state.doc.resolve(from);
            const par = $from.parent;
            if (par.type.name !== "paragraph" || $from.depth < 1) return false;
            for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "listItem") return false;
            const before = par.textBetween(0, $from.parentOffset);
            const m = before.match(/^(\d{1,3}|[a-zA-Z]{1,4})([.)])$/);
            if (!m) return false;
            const tok = m[1], paren = m[2] === ")";
            const ROM: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
            const romanVal = (r: string) => { let t = 0; for (let i = 0; i < r.length; i++) { const a = ROM[r[i]], b = ROM[r[i + 1]] || 0; t += a < b ? -a : a; } return t; };
            const isRoman = (r: string) => /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(r) && r.length > 0;
            let style = "decimal", start = 1;
            if (/^\d+$/.test(tok)) { style = paren ? "decimal-paren" : "decimal"; start = parseInt(tok, 10); }
            else {
              const low = tok.toLowerCase(), upper = tok === tok.toUpperCase();
              if (tok !== low && tok !== tok.toUpperCase()) return false; // karışık harf: "Ab." gibi sözcük
              if (low === "i" || (low.length > 1 && isRoman(low))) { style = (upper ? "upper-roman" : "lower-roman") + (paren ? "-paren" : ""); start = romanVal(low); }
              else if (low.length === 1) { style = (upper ? "upper-alpha" : "lower-alpha") + (paren ? "-paren" : ""); start = low.charCodeAt(0) - 96; }
              else return false;
            }
            if (start < 1 || start > 400) return false;
            // sözcük sonu "a." gibi kısaltmalar için yalnızca satır başındaki tek jeton olduğundan emin olduk
            view.dispatch(state.tr.delete($from.start(), from));
            editor.chain().focus().toggleOrderedList().run();
            (editor.commands as any).setListStyle(style, "ordered");
            if (start !== 1) (editor.commands as any).setListStart(start);
            return true;
          },
        },
      }),
      new Plugin({
        key: normalizeKey,
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          const tr = state.tr;
          let changed = false;
          state.doc.descendants((node, pos, parent, index) => {
            void parent;
            void index;
            if (node.type.name !== "orderedList") return;
            // üst zincirdeki çok düzeyli stili bul
            const $p = state.doc.resolve(pos);
            for (let d = $p.depth; d > 0; d--) {
              const anc = $p.node(d);
              if (anc.type.name === "orderedList" && MULTI.has(anc.attrs.listStyle)) {
                if (node.attrs.listStyle !== anc.attrs.listStyle) {
                  tr.setNodeMarkup(pos, undefined, { ...node.attrs, listStyle: anc.attrs.listStyle });
                  changed = true;
                }
                break;
              }
            }
          });
          if (!changed) return null;
          tr.setMeta("aw-skip", true);
          return tr;
        },
      }),
    ];
  },
});

// ---------- sayfa sonu ----------

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-type="page-break"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-type": "page-break", class: "aw-pagebreak" }, HTMLAttributes)];
  },
  addCommands() {
    return {
      insertPageBreak:
        () =>
        ({ chain }: any) =>
          chain().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run(),
    } as any;
  },
});

// ---------- işaretler: yorum, ekleme, silme ----------

export const CommentMark = Mark.create({
  name: "comment",
  excludes: "",
  inclusive: false,
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-comment-id"),
        renderHTML: (a: any) => ({ "data-comment-id": a.commentId }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "aw-comment" }, HTMLAttributes), 0];
  },
});

const trackAttrs = {
  author: { default: "Yazar", parseHTML: (el: HTMLElement) => el.getAttribute("data-author") || "Yazar", renderHTML: (a: any) => ({ "data-author": a.author }) },
  date: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-date") || "", renderHTML: (a: any) => ({ "data-date": a.date }) },
};

export const InsertionMark = Mark.create({
  name: "insertion",
  inclusive: true,
  addAttributes() {
    return trackAttrs;
  },
  parseHTML() {
    return [{ tag: "ins[data-author]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["ins", mergeAttributes({ class: "aw-ins" }, HTMLAttributes), 0];
  },
});

export const DeletionMark = Mark.create({
  name: "deletion",
  inclusive: false,
  addAttributes() {
    return trackAttrs;
  },
  parseHTML() {
    return [{ tag: "del[data-author]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["del", mergeAttributes({ class: "aw-del" }, HTMLAttributes), 0];
  },
});

// ---------- tablo verisi atfı (senkron) ----------

export const TableRef = Node.create({
  name: "tableRef",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      key: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-ref-key") || "", renderHTML: (a: any) => ({ "data-ref-key": a.key }) },
      text: { default: "", parseHTML: (el: HTMLElement) => el.textContent || "", renderHTML: () => ({}) },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-ref-key]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "aw-ref", title: `Tablo verisi: ${node.attrs.key}` }, HTMLAttributes), String(node.attrs.text || `⟦${node.attrs.key}⟧`)];
  },
});
