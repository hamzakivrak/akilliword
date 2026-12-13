import type { JNode, Region } from "../types";
import { regionBlocksHtml, legacyToBlocks } from "../editor/regionHtml";

export interface PrintRegion {
  url: string; // data:image/svg+xml
  heightPx: number;
  counter?: { expr: string; align: "left" | "center" | "right" }; // {sayfa} içeren satır: sayfa sayacıyla basılır
}

const esc = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\A ") + '"';

const CSS = `table{border-collapse:collapse;table-layout:fixed;width:100%}td,th{padding:0 7px;vertical-align:top;overflow-wrap:anywhere}p{margin:0}img{max-width:100%}`;

/** Sayfa numarası belirteci içeren ilk paragrafı bulur, metnini boşaltıp CSS sayaç ifadesine çevirir. */
function extractCounter(blocks: JNode[]): { blocks: JNode[]; counter?: PrintRegion["counter"] } {
  const copy: JNode[] = JSON.parse(JSON.stringify(blocks));
  let counter: PrintRegion["counter"];
  const walk = (n: JNode) => {
    if (counter) return;
    if (n.type === "paragraph") {
      const txt = (n.content || []).map((c) => (c.type === "text" ? c.text || "" : "")).join("");
      if (/\{(sayfa|toplam)\}/i.test(txt)) {
        const parts = txt.split(/(\{sayfa\}|\{toplam\})/i).filter(Boolean).map((p) => (/^\{sayfa\}$/i.test(p) ? "counter(page)" : /^\{toplam\}$/i.test(p) ? "counter(pages)" : esc(p)));
        const al = (n.attrs?.textAlign as string) || "left";
        counter = { expr: parts.join(" "), align: al === "center" ? "center" : al === "right" ? "right" : "left" };
        n.content = [{ type: "text", text: " " }];
      }
      return;
    }
    (n.content || []).forEach(walk);
  };
  copy.forEach(walk);
  return { blocks: copy, counter };
}

export async function regionToPrint(region: Region, widthPx: number, fontFamily: string, title: string): Promise<PrintRegion | null> {
  const src = region.blocks && region.blocks.length ? region.blocks : region.image ? legacyToBlocks(region) : null;
  if (!src) return null;
  const { blocks, counter } = extractCounter(src);
  const html = regionBlocksHtml(blocks, 1, 1, title);
  if (!html) return null;
  const style = `font-family:'${fontFamily.replace(/'/g, "")}',serif;font-size:${region.fontSize || 10}pt;color:${region.color || "#000"};width:${widthPx}px;box-sizing:border-box`;
  // yüksekliği ölç
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:-99999px;top:0;visibility:hidden;" + style;
  probe.innerHTML = `<style>${CSS}</style>` + html;
  document.body.appendChild(probe);
  await Promise.all(Array.from(probe.querySelectorAll("img")).map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = () => r(null); }))));
  const h = Math.max(1, Math.ceil(probe.getBoundingClientRect().height));
  document.body.removeChild(probe);
  const wrap = document.createElement("div");
  wrap.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  wrap.style.cssText = style;
  wrap.innerHTML = `<style>${CSS}</style>` + html;
  const xhtml = new XMLSerializer().serializeToString(wrap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${h}" viewBox="0 0 ${widthPx} ${h}"><foreignObject x="0" y="0" width="${widthPx}" height="${h}">${xhtml}</foreignObject></svg>`;
  return { url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), heightPx: h, counter };
}
