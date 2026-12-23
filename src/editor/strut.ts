import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { strutStyle } from "../lib/fontMetrics";

const key = new PluginKey<DecorationSet>("awStrut");
const cache = new WeakMap<any, string>();
const styleOf = (n: any) => {
  let s = cache.get(n);
  if (s === undefined) cache.set(n, (s = strutStyle(n, 1000)));
  return s;
};
const build = (doc: any) => {
  const out: Decoration[] = [];
  doc.descendants((n: any, pos: number) => {
    if (!n.isTextblock) return true;
    const s = styleOf(n);
    if (s) {
      out.push(Decoration.node(pos, pos + n.nodeSize, { style: s }));
      // puntosu yazılmamış metin, küçültülen paragraf puntosundan etkilenmesin
      if (/^font-size/.test(s) && (n.type.name === "paragraph" || n.attrs.asIs))
        n.forEach((c: any, off: number) => {
          if (c.isText ? !c.marks.some((m: any) => m.type.name === "textStyle" && m.attrs.fontSize) : c.type.name !== "hardBreak" && c.type.name !== "image")
            out.push(Decoration.inline(pos + 1 + off, pos + 1 + off + c.nodeSize, { class: "aw-bs" }));
        });
    }
    return false;
  });
  return DecorationSet.create(doc, out);
};

/** Satır yüksekliğini Word gibi yalnız satırdaki yazıların belirlemesi. */
export const LineStrut = Extension.create({
  name: "lineStrut",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: { init: (_, s) => build(s.doc), apply: (tr, v) => (tr.docChanged ? build(tr.doc) : v) },
        props: { decorations: (s) => key.getState(s) },
      }),
    ];
  },
});
