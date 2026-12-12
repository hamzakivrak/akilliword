import { Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { PasteMode } from "../types";
import { joinBrokenLines, normalizePlain, parseHtmlTable, PastedTable } from "../lib/smartPaste";
import { loadImageFile } from "../lib/imageUtil";

const key = new PluginKey("awPaste");

export interface LastPaste {
  text: string;
  html: string;
  mode: PasteMode;
  at: number;
}

function insertPlain(view: any, text: string, mode: PasteMode) {
  const { state } = view;
  const $from = state.selection.$from;
  const marks = state.storedMarks || $from.marks();
  const parent = $from.parent;
  const baseAttrs: Record<string, any> = {};
  if (parent.type.name === "paragraph" || parent.type.name === "heading") {
    for (const k of ["textAlign", "lineHeight", "indent", "firstLine", "spaceAfter"]) if (parent.attrs[k] !== undefined && parent.attrs[k] !== null) baseAttrs[k] = parent.attrs[k];
  }
  const paras = mode === "adapt" ? joinBrokenLines(text) : normalizePlain(text);
  if (paras.length <= 1 && !/\n/.test(text.trim())) {
    view.dispatch(state.tr.insertText((paras[0] ?? text).replace(/\s*\n\s*/g, " "), state.selection.from, state.selection.to).scrollIntoView());
    return;
  }
  const nodes = paras.map((p) => state.schema.nodes.paragraph.create(baseAttrs, p ? state.schema.text(p, marks) : null));
  const slice = new Slice(Fragment.from(nodes), 1, 1);
  view.dispatch(state.tr.replaceSelection(slice).scrollIntoView());
}

function insertTable(view: any, t: PastedTable) {
  const { schema } = view.state;
  const rows = t.rows.map((r) =>
    schema.nodes.tableRow.create(
      null,
      r.map((c) => {
        const para = schema.nodes.paragraph.create(c.numeric ? { textAlign: "right" } : null, c.text ? schema.text(c.text, c.bold ? [schema.marks.bold.create()] : []) : null);
        const type = c.header ? schema.nodes.tableHeader : schema.nodes.tableCell;
        return type.create({ colspan: c.colspan, rowspan: c.rowspan, background: c.bg || null }, para);
      })
    )
  );
  const table = schema.nodes.table.create(null, rows);
  view.dispatch(view.state.tr.replaceSelectionWith(table).scrollIntoView());
}

export async function insertImageFile(editor: any, file: File, maxDisplayWidth = 480) {
  const r = await loadImageFile(file);
  const w = Math.min(r.width, maxDisplayWidth);
  const h = Math.round(w * (r.height / Math.max(1, r.width)));
  editor.chain().focus().setImage({ src: r.src, width: w, height: h, alt: file.name }).run();
}

export const PasteTools = Extension.create({
  name: "pasteTools",
  addStorage() {
    return {
      mode: "adapt" as PasteMode,
      last: null as LastPaste | null,
      onPasted: null as ((p: LastPaste) => void) | null,
    };
  },
  addProseMirrorPlugins() {
    const st = this.storage;
    const editor = this.editor;
    return [
      new Plugin({
        key,
        props: {
          handlePaste(view, event) {
            const cd = (event as ClipboardEvent).clipboardData;
            if (!cd) return false;
            const html = cd.getData("text/html") || "";
            const text = cd.getData("text/plain") || "";
            const imgs = Array.from(cd.files || []).filter((f) => f.type.startsWith("image/"));
            if (imgs.length && !text.trim()) {
              event.preventDefault();
              imgs.forEach((f) => void insertImageFile(editor, f));
              return true;
            }
            if (html && /<table[\s>]/i.test(html)) {
              const t = parseHtmlTable(html);
              if (t) {
                event.preventDefault();
                insertTable(view, t);
                return true;
              }
            }
            if (st.mode === "source" || !text) return false;
            event.preventDefault();
            insertPlain(view, text, st.mode);
            const last = { text, html, mode: st.mode as PasteMode, at: Date.now() };
            st.last = last;
            st.onPasted?.(last);
            return true;
          },
          handleDrop(view, event) {
            const files = Array.from((event as DragEvent).dataTransfer?.files || []).filter((f) => f.type.startsWith("image/"));
            if (!files.length) return false;
            event.preventDefault();
            const pos = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY });
            if (pos) view.dispatch(view.state.tr.setSelection((view.state.selection.constructor as any).near(view.state.doc.resolve(pos.pos))));
            files.forEach((f) => void insertImageFile(editor, f));
            return true;
          },
        },
      }),
    ];
  },
});

/** Son yapıştırmayı geri alıp başka bir modla yeniden uygular (köşedeki hızlı geçiş çubuğu için). */
export function repaste(editor: any, mode: PasteMode) {
  const st = editor.storage.pasteTools;
  const last: LastPaste | null = st.last;
  if (!last) return;
  editor.commands.undo();
  if (mode === "source") {
    if (last.html) editor.view.pasteHTML(last.html);
    else insertPlain(editor.view, last.text, "plain");
  } else insertPlain(editor.view, last.text, mode);
  st.last = { ...last, mode };
}
