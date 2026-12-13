import { Extension } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { SmartVariable } from "../types";

/**
 * Kişisel akıllı değişkenler.
 *  - `@@adres` gibi bir anahtar yazıp boşluk / noktalama / Enter / Tab'a basınca karşılığı yerleşir.
 *  - `@@` yazınca öneri listesi açılır (değişkenler + tablo anahtar kelimeleri).
 */

export interface PopupItem {
  kind: "var" | "ref";
  key: string;
  label: string;
  preview: string;
}
export interface PopupState {
  open: boolean;
  from: number;
  to: number;
  items: PopupItem[];
  index: number;
  left: number;
  top: number;
}

const key = new PluginKey("awVariables");
const TERMINATORS = /^[\s.,;:!?)\]}”"'»]$/;
const OPENERS = /^[([{“"'«]$/;

function tokenBefore(state: any, pos: number): { start: number; token: string } | null {
  const $p = state.doc.resolve(pos);
  if (!$p.parent.isTextblock) return null;
  const text = $p.parent.textBetween(0, $p.parentOffset, undefined, "￼");
  const m = text.match(/(\S+)$/);
  if (!m) return null;
  return { start: pos - m[1].length, token: m[1] };
}

function varNodes(schema: any, v: SmartVariable): any {
  if (v.json && v.json.length) {
    try {
      return Fragment.fromJSON(schema, v.json);
    } catch {
      /* düz metne düş */
    }
  }
  const lines = v.text.split("\n");
  const nodes: any[] = [];
  lines.forEach((ln, i) => {
    if (i > 0) nodes.push(schema.nodes.hardBreak.create());
    if (ln) nodes.push(schema.text(ln));
  });
  return Fragment.fromArray(nodes);
}

export const Variables = Extension.create({
  name: "variables",
  addStorage() {
    return {
      variables: [] as SmartVariable[],
      popup: { open: false, from: 0, to: 0, items: [], index: 0, left: 0, top: 0 } as PopupState,
      onPopup: null as ((p: PopupState) => void) | null,
      dismissedAt: -1,
      highlight: false,
    };
  },
  addCommands() {
    return {
      insertVariable:
        (v: SmartVariable) =>
        ({ state, tr, dispatch }: any) => {
          if (dispatch) dispatch(tr.replaceWith(state.selection.from, state.selection.to, varNodes(state.schema, v)));
          return true;
        },
    } as any;
  },
  addProseMirrorPlugins() {
    const ext = this;
    const st = this.storage;

    const lookup = (state: any, pos: number): { start: number; v: SmartVariable } | null => {
      const t = tokenBefore(state, pos);
      if (!t) return null;
      for (let i = 0; i < t.token.length; i++) {
        const sub = t.token.slice(i);
        if (i > 0 && !OPENERS.test(t.token[i - 1])) break; // yalnızca açılış işaretleri atlanabilir
        const v = (st.variables as SmartVariable[]).find((x) => x.key === sub);
        if (v) return { start: t.start + i, v };
      }
      return null;
    };

    const items = (query: string): PopupItem[] => {
      const q = query.toLowerCase();
      const out: PopupItem[] = [];
      const ranked: { r: number; it: PopupItem }[] = [];
      for (const v of st.variables as SmartVariable[]) {
        if (!v.key.startsWith("@@")) continue;
        const k = v.key.slice(2).toLowerCase();
        // eşleşme sırası: tam eşleşme > başlangıç > içerme (ilk tanımlanan değil, en iyi eşleşen seçilir)
        const r = !q ? 2 : k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : -1;
        if (r >= 0) ranked.push({ r, it: { kind: "var", key: v.key, label: v.key, preview: v.text.slice(0, 60) } });
      }
      ranked.sort((a, b) => a.r - b.r || a.it.key.length - b.it.key.length);
      for (const x of ranked) out.push(x.it);
      const kws: { key: string; text: string }[] = (ext.editor.storage as any).tableLogic?.keywords || [];
      for (const k of kws) if (!q || k.key.toLowerCase().includes(q)) out.push({ kind: "ref", key: k.key, label: "@@" + k.key + "  (tablo)", preview: k.text.slice(0, 60) });
      return out.slice(0, 8);
    };

    const setPopup = (p: PopupState) => {
      st.popup = p;
      st.onPopup?.(p);
    };

    const choose = (view: any, it: PopupItem) => {
      const p: PopupState = st.popup;
      const { state } = view;
      let frag: any;
      if (it.kind === "var") {
        const v = (st.variables as SmartVariable[]).find((x) => x.key === it.key);
        if (!v) return;
        frag = varNodes(state.schema, v);
      } else {
        const kw = ((ext.editor.storage as any).tableLogic?.keywords || []).find((k: any) => k.key === it.key);
        frag = Fragment.from(state.schema.nodes.tableRef.create({ key: it.key, text: kw ? kw.text : "" }));
      }
      const tr = state.tr.replaceWith(p.from, p.to, frag);
      tr.setSelection(TextSelection.create(tr.doc, p.from + frag.size));
      view.dispatch(tr);
      setPopup({ ...p, open: false, items: [] });
    };

    return [
      new Plugin({
        key: new PluginKey("awVarHighlight"),
        props: {
          decorations(state) {
            if (!st.highlight) return null;
            const decos: Decoration[] = [];
            const vars = (st.variables as SmartVariable[]).filter((v) => v.text && v.text.length >= 3 && !v.text.includes("\n"));
            const palette = ["#fde68a", "#bfdbfe", "#bbf7d0", "#fbcfe8", "#ddd6fe", "#fed7aa", "#a5f3fc"];
            state.doc.descendants((nd: any, pos: number) => {
              if (nd.type.name === "tableRef") decos.push(Decoration.node(pos, pos + nd.nodeSize, { style: "background:#fde68a;outline:1px dashed #b45309", title: "Tablo atıfı: " + nd.attrs.key }));
              if (!nd.isText) return;
              vars.forEach((v, vi) => {
                let i = nd.text.indexOf(v.text);
                while (i >= 0) {
                  decos.push(Decoration.inline(pos + i, pos + i + v.text.length, { style: `background:${palette[vi % palette.length]};border-bottom:2px solid #b45309`, title: "Değişken: " + v.key }));
                  i = nd.text.indexOf(v.text, i + v.text.length);
                }
              });
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
      new Plugin({
        key,
        props: {
          handleTextInput(view, from, to, text) {
            if (from !== to || !TERMINATORS.test(text)) return false;
            const hit = lookup(view.state, from);
            if (!hit) return false;
            const frag = varNodes(view.state.schema, hit.v);
            const tr = view.state.tr.replaceWith(hit.start, from, frag);
            const end = hit.start + frag.size;
            tr.insertText(text, end);
            tr.setSelection(TextSelection.create(tr.doc, end + text.length));
            view.dispatch(tr);
            return true;
          },
          handleKeyDown(view, e) {
            const p: PopupState = st.popup;
            if (p.open && p.items.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                const n = p.items.length;
                setPopup({ ...p, index: (p.index + (e.key === "ArrowDown" ? 1 : n - 1)) % n });
                return true;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                choose(view, p.items[p.index]);
                return true;
              }
              if (e.key === "Escape") {
                st.dismissedAt = p.from;
                setPopup({ ...p, open: false, items: [] });
                return true;
              }
            }
            if (e.key === "Enter" || e.key === "Tab") {
              const sel = view.state.selection;
              if (!sel.empty) return false;
              const hit = lookup(view.state, sel.from);
              if (!hit) return false;
              const frag = varNodes(view.state.schema, hit.v);
              const tr = view.state.tr.replaceWith(hit.start, sel.from, frag);
              tr.setSelection(TextSelection.create(tr.doc, hit.start + frag.size));
              view.dispatch(tr);
              return e.key === "Tab"; // Enter: varsayılan satır sonu devam eder
            }
            return false;
          },
        },
        view() {
          return {
            update(view) {
              const sel = view.state.selection;
              if (!sel.empty) {
                if (st.popup.open) setPopup({ ...st.popup, open: false, items: [] });
                return;
              }
              const t = tokenBefore(view.state, sel.from);
              if (t && t.token.startsWith("@@") && st.dismissedAt !== t.start) {
                const list = items(t.token.slice(2));
                if (list.length) {
                  const c = view.coordsAtPos(sel.from);
                  const sameQuery = st.popup.open && st.popup.from === t.start && st.popup.to === sel.from;
                  const index = sameQuery ? Math.min(st.popup.index, list.length - 1) : 0;
                  const next: PopupState = { open: true, from: t.start, to: sel.from, items: list, index, left: c.left, top: c.bottom };
                  const prev = st.popup;
                  if (!prev.open || prev.from !== next.from || prev.to !== next.to || prev.items.length !== next.items.length || prev.index !== next.index) setPopup(next);
                  return;
                }
              }
              if (!t || !t.token.startsWith("@@")) st.dismissedAt = -1;
              if (st.popup.open) setPopup({ ...st.popup, open: false, items: [] });
            },
          };
        },
      }),
    ];
  },
});

export function chooseFromPopup(editor: any, item: PopupItem) {
  const st = editor.storage.variables;
  const p: PopupState = st.popup;
  const { state, view } = editor;
  let frag: any;
  if (item.kind === "var") {
    const v = (st.variables as SmartVariable[]).find((x) => x.key === item.key);
    if (!v) return;
    frag = varNodes(state.schema, v);
  } else {
    const kw = (editor.storage.tableLogic?.keywords || []).find((k: any) => k.key === item.key);
    frag = Fragment.from(state.schema.nodes.tableRef.create({ key: item.key, text: kw ? kw.text : "" }));
  }
  const tr = state.tr.replaceWith(p.from, p.to, frag);
  tr.setSelection(TextSelection.create(tr.doc, p.from + frag.size));
  view.dispatch(tr);
  view.focus();
}

/** Değişken değerlerinin metindeki yerlerini renkle göster / gizle. */
export function toggleVarHighlight(editor: any): boolean {
  const st = editor.storage.variables;
  st.highlight = !st.highlight;
  editor.view.dispatch(editor.state.tr.setMeta("awVarRefresh", true));
  return st.highlight;
}
