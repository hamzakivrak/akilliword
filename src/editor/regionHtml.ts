import { getSchema } from "@tiptap/core";
import { DOMSerializer, Node as PMNode } from "@tiptap/pm/model";
import type { JNode, Region } from "../types";
import { expandTokens } from "../lib/units";
import { buildExtensions } from "./extensions";

let schemaCache: any = null;
const schema = () => (schemaCache ||= getSchema(buildExtensions()));

/** Üst/alt bilgi bloklarını (JSON) salt-okunur HTML'e çevirir; {sayfa}, {toplam}… belirteçleri açılır. */
export function regionBlocksHtml(blocks: JNode[], pageNo: number, total: number, title: string): string {
  try {
    const sc = schema();
    const doc = PMNode.fromJSON(sc, { type: "doc", content: blocks });
    const frag = DOMSerializer.fromSchema(sc).serializeFragment(doc.content, { document });
    const box = document.createElement("div");
    box.appendChild(frag);
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = w.nextNode())) n.nodeValue = expandTokens(n.nodeValue || "", pageNo, total, title);
    return box.innerHTML;
  } catch {
    return "";
  }
}

/** Eski alan modelini (sol/orta/sağ, resim, başlık) düzenlenebilir bloklara çevirir. */
export function legacyToBlocks(r: Region): JNode[] {
  const out: JNode[] = [];
  const para = (text: string, align?: string): JNode => ({
    type: "paragraph",
    ...(align ? { attrs: { textAlign: align } } : {}),
    content: text ? [{ type: "text", text }] : [],
  });
  if (r.image) {
    out.push({ type: "paragraph", attrs: { textAlign: r.imageAlign }, content: [{ type: "image", attrs: { src: r.image, width: r.imageWidth } }] });
  }
  if (r.title) out.push({ type: "paragraph", attrs: { textAlign: r.titleAlign }, content: [{ type: "text", text: r.title, marks: [{ type: "bold" }] }] });
  if (r.subtitle) r.subtitle.split("\n").forEach((l) => out.push(para(l, r.titleAlign)));
  if (r.left || r.center || r.right) {
    const none = { top: "none", bottom: "none", left: "none", right: "none" };
    const cell = (t: string, al: string): JNode => ({
      type: "tableCell",
      attrs: { borders: none },
      content: (t ? t.split("\n") : [""]).map((l) => para(l, al)),
    });
    out.push({ type: "table", content: [{ type: "tableRow", content: [cell(r.left, "left"), cell(r.center, "center"), cell(r.right, "right")] }] });
  }
  if (!out.length) out.push(para(""));
  return out;
}
