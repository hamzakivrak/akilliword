import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";

/**
 * Değişiklikleri İzle: açıkken yazılan metin "ekleme", silinen metin "silme" olarak işaretlenir.
 * Kabul/ret işlemleri belge JSON'u üzerinden yapılır ve .docx'e gerçek izlenen değişiklik olarak yazılır.
 */
export interface TrackedChange {
  id: string;
  kind: "insertion" | "deletion";
  author: string;
  date: string;
  from: number;
  to: number;
  text: string;
}

const key = new PluginKey("awTrack");

function rangeHasMark(state: any, from: number, to: number, type: string, author?: string): boolean {
  let all = true;
  let any = false;
  state.doc.nodesBetween(from, to, (n: any) => {
    if (n.isText) {
      const m = n.marks.find((x: any) => x.type.name === type && (!author || x.attrs.author === author));
      if (m) any = true;
      else all = false;
    }
  });
  return any && all;
}

export const TrackChanges = Extension.create({
  name: "trackChanges",
  addStorage() {
    return { enabled: false, author: "Yazar" };
  },
  addKeyboardShortcuts() {
    const del = (dir: -1 | 1) => () => {
      const st = this.storage;
      if (!st.enabled) return false;
      const { state, view } = this.editor;
      const sel = state.selection;
      let from = sel.from;
      let to = sel.to;
      if (sel.empty) {
        const $p = sel.$from;
        if (dir < 0) {
          if ($p.parentOffset === 0) return false; // blok birleştirme: varsayılan
          from = sel.from - 1;
        } else {
          if ($p.parentOffset >= $p.parent.content.size) return false;
          to = sel.from + 1;
        }
      }
      const mine = rangeHasMark(state, from, to, "insertion", st.author);
      if (mine) return false; // kendi eklediğini gerçekten sil
      const mark = state.schema.marks.deletion.create({ author: st.author, date: new Date().toISOString() });
      const tr = state.tr.addMark(from, to, mark).setMeta("aw-skip", true);
      const target = dir < 0 ? from : to;
      tr.setSelection(TextSelection.create(tr.doc, target));
      view.dispatch(tr);
      return true;
    };
    return { Backspace: del(-1), Delete: del(1) };
  },
  addProseMirrorPlugins() {
    const st = this.storage;
    return [
      new Plugin({
        key,
        appendTransaction(trs, _old, state) {
          if (!st.enabled) return null;
          if (!trs.some((t) => t.docChanged)) return null;
          if (trs.some((t) => t.getMeta("aw-skip") || t.getMeta("aw-formula") || t.getMeta("history$"))) return null;
          const mark = state.schema.marks.insertion;
          const tr = state.tr;
          let changed = false;
          for (const t of trs) {
            t.steps.forEach((step: any, i: number) => {
              const slice = step.slice;
              if (!slice || slice.size === 0 || step.from === undefined) return;
              const mapping = t.mapping.slice(i + 1);
              const from = mapping.map(step.from, -1);
              const to = mapping.map(step.from + slice.size, 1);
              const after = trs.slice(trs.indexOf(t) + 1);
              let a = from;
              let b = to;
              for (const t2 of after) {
                a = t2.mapping.map(a, -1);
                b = t2.mapping.map(b, 1);
              }
              if (b > a && b <= state.doc.content.size) {
                tr.addMark(a, b, mark.create({ author: st.author, date: new Date().toISOString() }));
                changed = true;
              }
            });
          }
          if (!changed) return null;
          tr.setMeta("aw-skip", true);
          return tr;
        },
      }),
    ];
  },
});

/** Belgedeki tüm izlenen değişiklikleri sıralı listeler (bitişik aynı yazar/tür birleştirilir). */
export function listChanges(doc: any): TrackedChange[] {
  const out: TrackedChange[] = [];
  doc.descendants((node: any, pos: number) => {
    if (!node.isText) return;
    for (const m of node.marks) {
      if (m.type.name !== "insertion" && m.type.name !== "deletion") continue;
      const last = out[out.length - 1];
      if (last && last.kind === m.type.name && last.author === m.attrs.author && last.to === pos) {
        last.to = pos + node.nodeSize;
        last.text += node.text;
      } else {
        out.push({ id: `${m.type.name}-${pos}`, kind: m.type.name, author: m.attrs.author, date: m.attrs.date, from: pos, to: pos + node.nodeSize, text: node.text || "" });
      }
    }
  });
  return out;
}

function apply(editor: any, ranges: TrackedChange[], accept: boolean) {
  const { state, view } = editor;
  const tr = state.tr;
  const sorted = [...ranges].sort((a, b) => b.from - a.from);
  for (const c of sorted) {
    const removeText = (accept && c.kind === "deletion") || (!accept && c.kind === "insertion");
    if (removeText) tr.delete(c.from, c.to);
    else tr.removeMark(c.from, c.to, state.schema.marks[c.kind]);
  }
  tr.setMeta("aw-skip", true);
  view.dispatch(tr);
}

export const acceptChange = (editor: any, c: TrackedChange) => apply(editor, [c], true);
export const rejectChange = (editor: any, c: TrackedChange) => apply(editor, [c], false);
export const acceptAll = (editor: any) => apply(editor, listChanges(editor.state.doc), true);
export const rejectAll = (editor: any) => apply(editor, listChanges(editor.state.doc), false);
