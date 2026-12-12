import JSZip from "jszip";
import type { JNode, PageSettings, Region } from "../types";
import { XNode, attr, kid, kids, parseXml, path, textOf } from "./xml";
import { bytesToDataUrl, mimeFromName } from "./imageUtil";
import { defaultPageSettings, emptyRegion, twipToCm } from "./units";

export interface ImportedDoc {
  doc: JNode;
  page: PageSettings;
  baseFont?: string;
  baseSize?: number;
  warnings: string[];
}

interface Rels {
  [id: string]: { target: string; type: string; mode?: string };
}

interface NumLevel {
  fmt: string;
  text: string;
  start: number;
  left?: number;
}
interface NumDef {
  levels: Record<number, NumLevel>;
}

const EMU_PER_PX = 9525;

const W = (n: XNode | undefined, a: string) => attr(n, "w:" + a);

function isOn(n: XNode | undefined): boolean {
  if (!n) return false;
  const v = W(n, "val");
  return v === undefined || !["0", "false", "off", "none"].includes(v);
}

function parseRels(xml: string | undefined): Rels {
  const out: Rels = {};
  if (!xml) return out;
  const root = parseXml(xml);
  for (const r of kids(root, "Relationship")) {
    out[r.attrs.Id] = { target: r.attrs.Target, type: r.attrs.Type, mode: r.attrs.TargetMode };
  }
  return out;
}

function resolveTarget(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = (base.replace(/[^/]*$/, "") + target).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== ".") out.push(p);
  }
  return out.join("/");
}

const FMT_MAP: Record<string, string> = {
  decimal: "decimal",
  lowerLetter: "lower-alpha",
  upperLetter: "upper-alpha",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
  bullet: "bullet",
  none: "none",
};

function listStyleFor(level: NumLevel | undefined, allLevels?: Record<number, NumLevel>): string {
  if (!level) return "decimal";
  if (level.fmt === "bullet") {
    const t = level.text;
    if (t === "o" || t === "◦" || t === "○") return "circle";
    if (t === "§" || t === "▪" || t === "■" || t === "") return "square";
    if (t === "–" || t === "-") return "dash";
    if (t === "➤" || t === "") return "arrow";
    if (t === "✓" || t === "") return "check";
    return "disc";
  }
  if (level.fmt === "decimal") {
    // "1.1." gibi çok düzeyli
    const l2 = allLevels?.[1];
    if (l2 && l2.fmt === "decimal" && /%1.*%2/.test(l2.text)) return "legal";
    if (/^%\d\)$/.test(level.text)) return "decimal-paren";
    return "decimal";
  }
  if (level.fmt === "lowerLetter") return /\)$/.test(level.text) ? "lower-alpha-paren" : "lower-alpha";
  return FMT_MAP[level.fmt] || "decimal";
}

class Importer {
  warnings: string[] = [];
  rels: Rels = {};
  media = new Map<string, string>();
  numbering: Record<string, NumDef> = {};
  abstract: Record<string, NumDef> = {};
  styles: Record<string, { name?: string; based?: string; pPr?: XNode; rPr?: XNode; isHeading?: number }> = {};
  defaultsR?: XNode;
  commentsXml: Record<string, { author: string; date: string; text: string }> = {};
  footnotes: Record<string, string> = {};
  baseFont?: string;
  baseSize?: number;

  constructor(private zip: JSZip) {}

  async text(p: string): Promise<string | undefined> {
    const f = this.zip.file(p);
    return f ? f.async("string") : undefined;
  }

  async loadImage(relId: string, rels: Rels, base: string): Promise<string | undefined> {
    const rel = rels[relId];
    if (!rel) return undefined;
    const p = resolveTarget(base, rel.target);
    if (this.media.has(p)) return this.media.get(p);
    const f = this.zip.file(p);
    if (!f) return undefined;
    const bytes = await f.async("uint8array");
    const mime = mimeFromName(p);
    if (!mime) return undefined;
    const url = bytesToDataUrl(bytes, mime);
    this.media.set(p, url);
    return url;
  }

  async init() {
    this.rels = parseRels(await this.text("word/_rels/document.xml.rels"));

    const stylesXml = await this.text("word/styles.xml");
    if (stylesXml) {
      const root = parseXml(stylesXml);
      const dd = kid(root, "w:docDefaults");
      this.defaultsR = path(dd, "w:rPrDefault/w:rPr");
      for (const s of kids(root, "w:style")) {
        const id = W(s, "styleId");
        if (!id) continue;
        const name = W(kid(s, "w:name"), "val");
        let isHeading: number | undefined;
        const m = (name || "").match(/^(?:heading|başlık)\s*(\d)$/i);
        if (m) isHeading = parseInt(m[1], 10);
        if (/^title$|^başlık$/i.test(name || "")) isHeading = 1;
        this.styles[id] = { name, based: W(kid(s, "w:basedOn"), "val"), pPr: kid(s, "w:pPr"), rPr: kid(s, "w:rPr"), isHeading };
      }
      const fontNode = kid(this.defaultsR, "w:rFonts");
      this.baseFont = W(fontNode, "ascii") || W(fontNode, "hAnsi");
      const sz = W(kid(this.defaultsR, "w:sz"), "val");
      if (sz) this.baseSize = parseInt(sz, 10) / 2;
      // "Normal" stili varsa onun yazı tipi/punto daha doğru
      const normal = Object.values(this.styles).find((s) => (s.name || "").toLowerCase() === "normal" || (s.name || "").toLowerCase() === "normal (web)");
      if (normal?.rPr) {
        const f2 = kid(normal.rPr, "w:rFonts");
        const nf = W(f2, "ascii") || W(f2, "hAnsi");
        if (nf) this.baseFont = nf;
        const nsz = W(kid(normal.rPr, "w:sz"), "val");
        if (nsz) this.baseSize = parseInt(nsz, 10) / 2;
      }
    }

    const numXml = await this.text("word/numbering.xml");
    if (numXml) {
      const root = parseXml(numXml);
      for (const an of kids(root, "w:abstractNumId" as any).length ? [] : kids(root, "w:abstractNum")) {
        const id = W(an, "abstractNumId")!;
        const def: NumDef = { levels: {} };
        for (const lv of kids(an, "w:lvl")) {
          const il = parseInt(W(lv, "ilvl") || "0", 10);
          def.levels[il] = {
            fmt: W(kid(lv, "w:numFmt"), "val") || "decimal",
            text: W(kid(lv, "w:lvlText"), "val") || "",
            start: parseInt(W(kid(lv, "w:start"), "val") || "1", 10),
            left: W(path(lv, "w:pPr/w:ind"), "left") ? parseInt(W(path(lv, "w:pPr/w:ind"), "left")!, 10) : undefined,
          };
        }
        this.abstract[id] = def;
      }
      for (const num of kids(root, "w:num")) {
        const id = W(num, "numId")!;
        const an = W(kid(num, "w:abstractNumId"), "val")!;
        const base = this.abstract[an];
        if (base) {
          const def: NumDef = { levels: JSON.parse(JSON.stringify(base.levels)) };
          for (const ov of kids(num, "w:lvlOverride")) {
            const il = parseInt(W(ov, "ilvl") || "0", 10);
            const so = W(kid(ov, "w:startOverride"), "val");
            if (so && def.levels[il]) def.levels[il].start = parseInt(so, 10);
          }
          this.numbering[id] = def;
        }
      }
    }

    const cXml = await this.text("word/comments.xml");
    if (cXml) {
      for (const c of kids(parseXml(cXml), "w:comment")) {
        this.commentsXml[W(c, "id")!] = {
          author: W(c, "author") || "Yazar",
          date: W(c, "date") || new Date().toISOString(),
          text: kids(c, "w:p").map((p) => textOf(p)).join("\n"),
        };
      }
    }
  }

  styleChain(id?: string): { pPr: XNode[]; rPr: XNode[]; heading?: number } {
    const pPr: XNode[] = [];
    const rPr: XNode[] = [];
    let heading: number | undefined;
    let cur = id;
    let guard = 0;
    while (cur && this.styles[cur] && guard++ < 12) {
      const s = this.styles[cur];
      if (s.pPr) pPr.unshift(s.pPr);
      if (s.rPr) rPr.unshift(s.rPr);
      if (heading === undefined && s.isHeading) heading = s.isHeading;
      cur = s.based;
    }
    return { pPr, rPr, heading };
  }

  // ---- run biçimi ----
  runMarks(rPrs: XNode[], hyperlink?: string): { marks: NonNullable<JNode["marks"]>; vanish: boolean } {
    const props = {
      bold: undefined as boolean | undefined,
      italic: undefined as boolean | undefined,
      underline: undefined as boolean | undefined,
      strike: undefined as boolean | undefined,
      color: undefined as string | undefined,
      font: undefined as string | undefined,
      size: undefined as number | undefined,
      highlight: undefined as string | undefined,
      shade: undefined as string | undefined,
      sup: undefined as boolean | undefined,
      sub: undefined as boolean | undefined,
      vanish: false,
    };
    for (const r of rPrs) {
      for (const c of kids(r)) {
        switch (c.name) {
          case "w:b":
            props.bold = isOn(c);
            break;
          case "w:i":
            props.italic = isOn(c);
            break;
          case "w:u":
            props.underline = W(c, "val") !== "none";
            break;
          case "w:strike":
          case "w:dstrike":
            props.strike = isOn(c);
            break;
          case "w:color": {
            const v = W(c, "val");
            props.color = v && v !== "auto" ? "#" + v : undefined;
            break;
          }
          case "w:rFonts":
            props.font = W(c, "ascii") || W(c, "hAnsi") || props.font;
            break;
          case "w:sz":
            props.size = parseInt(W(c, "val") || "0", 10) / 2 || undefined;
            break;
          case "w:highlight": {
            const v = W(c, "val");
            const map: Record<string, string> = { yellow: "#ffff00", green: "#00ff00", cyan: "#00ffff", magenta: "#ff00ff", blue: "#0000ff", red: "#ff0000", darkBlue: "#000080", darkCyan: "#008080", darkGreen: "#008000", darkMagenta: "#800080", darkRed: "#800000", darkYellow: "#808000", darkGray: "#808080", lightGray: "#c0c0c0", black: "#000000", white: "#ffffff" };
            props.highlight = v && v !== "none" ? map[v] || "#ffff00" : undefined;
            break;
          }
          case "w:shd": {
            const f = W(c, "fill");
            props.shade = f && f !== "auto" ? "#" + f : undefined;
            break;
          }
          case "w:vertAlign": {
            const v = W(c, "val");
            props.sup = v === "superscript";
            props.sub = v === "subscript";
            break;
          }
          case "w:vanish":
            props.vanish = isOn(c);
            break;
        }
      }
    }
    const marks: NonNullable<JNode["marks"]> = [];
    if (props.bold) marks.push({ type: "bold" });
    if (props.italic) marks.push({ type: "italic" });
    if (props.underline) marks.push({ type: "underline" });
    if (props.strike) marks.push({ type: "strike" });
    if (props.sup) marks.push({ type: "superscript" });
    if (props.sub) marks.push({ type: "subscript" });
    const ts: Record<string, any> = {};
    if (props.color) ts.color = props.color;
    if (props.font && props.font !== this.baseFont) ts.fontFamily = props.font;
    if (props.size && props.size !== this.baseSize) ts.fontSize = `${props.size}pt`;
    if (Object.keys(ts).length) marks.push({ type: "textStyle", attrs: ts });
    const hl = props.highlight || props.shade;
    if (hl) marks.push({ type: "highlight", attrs: { color: hl } });
    if (hyperlink) marks.push({ type: "link", attrs: { href: hyperlink } });
    return { marks, vanish: props.vanish };
  }

  // ---- paragraf ----
  async paragraph(p: XNode, rels: Rels, base: string, ctx: { openComments: string[]; inIns?: { author: string; date: string }; inDel?: { author: string; date: string } }): Promise<{ node: JNode; num?: { numId: string; ilvl: number }; pageBreakBefore: boolean; lastPageBreak: boolean }> {
    const pPr = kid(p, "w:pPr");
    const styleId = W(kid(pPr, "w:pStyle"), "val");
    const chain = this.styleChain(styleId);
    const allP = [...chain.pPr, ...(pPr ? [pPr] : [])];

    let align: string | undefined;
    let ilvl = 0;
    let numId: string | undefined;
    let indentLeft = 0;
    let firstLine = 0;
    let hanging = 0;
    let line: number | undefined;
    let pageBreakBefore = false;
    let outline: number | undefined;
    for (const pp of allP) {
      for (const c of kids(pp)) {
        switch (c.name) {
          case "w:jc": {
            const v = W(c, "val");
            align = v === "both" || v === "distribute" ? "justify" : v === "center" ? "center" : v === "right" || v === "end" ? "right" : v === "left" || v === "start" ? "left" : align;
            break;
          }
          case "w:numPr": {
            const n = W(kid(c, "w:numId"), "val");
            const l = W(kid(c, "w:ilvl"), "val");
            if (n !== undefined) numId = n === "0" ? undefined : n;
            if (l !== undefined) ilvl = parseInt(l, 10);
            break;
          }
          case "w:ind": {
            const l = W(c, "left") ?? W(c, "start");
            if (l !== undefined) indentLeft = parseInt(l, 10);
            const f = W(c, "firstLine");
            if (f !== undefined) { firstLine = parseInt(f, 10); hanging = 0; }
            const h = W(c, "hanging");
            if (h !== undefined) { hanging = parseInt(h, 10); firstLine = 0; }
            break;
          }
          case "w:spacing": {
            const ln = W(c, "line");
            const rule = W(c, "lineRule");
            if (ln && (!rule || rule === "auto")) line = parseInt(ln, 10) / 240;
            break;
          }
          case "w:pageBreakBefore":
            pageBreakBefore = isOn(c);
            break;
          case "w:outlineLvl":
            outline = parseInt(W(c, "val") || "9", 10);
            break;
        }
      }
    }

    // run'ları topla
    const content: JNode[] = [];
    let lastPageBreak = false;
    // Başlık paragraflarında stilin kalın/punto değerleri düğümün kendisinden gelir; run'lara işaret olarak yazılmaz.
    const isHeadingPara = !!(chain.heading || (outline !== undefined && outline < 6));
    const base0 = [...(isHeadingPara ? [] : chain.rPr), ...(kid(pPr, "w:rPr") && !isHeadingPara ? [kid(pPr, "w:rPr")!] : [])];

    const pushText = (text: string, rPrs: XNode[], link?: string, track?: { kind: "ins" | "del"; author: string; date: string }) => {
      if (!text) return;
      const { marks, vanish } = this.runMarks([...base0, ...rPrs], link);
      if (vanish) return;
      for (const oc of ctx.openComments) marks.push({ type: "comment", attrs: { commentId: oc } });
      if (track) marks.push({ type: track.kind === "ins" ? "insertion" : "deletion", attrs: { author: track.author, date: track.date } });
      const last = content[content.length - 1];
      const sameMarks = last && last.type === "text" && JSON.stringify(last.marks || []) === JSON.stringify(marks);
      if (sameMarks) last.text += text;
      else content.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
    };

    const walk = async (parent: XNode, link?: string, track?: { kind: "ins" | "del"; author: string; date: string }) => {
      for (const c of kids(parent)) {
        switch (c.name) {
          case "w:r": {
            const rPr = kid(c, "w:rPr");
            const rs = rPr ? [rPr] : [];
            let buf = "";
            const flush = () => {
              pushText(buf, rs, link, track);
              buf = "";
            };
            for (const rc of kids(c)) {
              if (rc.name === "w:t" || rc.name === "w:delText") buf += textOf(rc);
              else if (rc.name === "w:tab") buf += "\t";
              else if (rc.name === "w:br" || rc.name === "w:cr") {
                const t = W(rc, "type");
                if (t === "page") {
                  flush();
                  lastPageBreak = true;
                  content.push({ type: "__pageBreak" });
                } else {
                  flush();
                  content.push({ type: "hardBreak" });
                }
              } else if (rc.name === "w:lastRenderedPageBreak") {
                /* yok say */
              } else if (rc.name === "w:drawing" || rc.name === "w:pict") {
                flush();
                const img = await this.drawing(rc, rels, base);
                if (img) content.push(img);
              } else if (rc.name === "w:commentReference") {
                /* işaretleme aralığı zaten yakalandı */
              } else if (rc.name === "w:footnoteReference") {
                buf += "¹";
              }
            }
            flush();
            break;
          }
          case "w:hyperlink": {
            const rid = attr(c, "r:id");
            const href = rid && rels[rid]?.target ? rels[rid].target : attr(c, "w:anchor") ? "#" + attr(c, "w:anchor") : undefined;
            await walk(c, href, track);
            break;
          }
          case "w:ins":
            await walk(c, link, { kind: "ins", author: W(c, "author") || "Yazar", date: W(c, "date") || "" });
            break;
          case "w:del":
            await walk(c, link, { kind: "del", author: W(c, "author") || "Yazar", date: W(c, "date") || "" });
            break;
          case "w:smartTag":
          case "w:sdt":
          case "w:sdtContent":
          case "w:fldSimple":
            await walk(c, link, track);
            break;
          case "w:commentRangeStart": {
            const id = W(c, "id")!;
            if (!ctx.openComments.includes(id)) ctx.openComments.push(id);
            break;
          }
          case "w:commentRangeEnd": {
            const id = W(c, "id")!;
            ctx.openComments = ctx.openComments.filter((x) => x !== id);
            break;
          }
        }
      }
    };
    await walk(p);

    // sayfa sonu içeren paragrafı böl
    const pbIdx = content.findIndex((c) => c.type === "__pageBreak");
    const clean = content.filter((c) => c.type !== "__pageBreak");
    const attrs: Record<string, any> = {};
    if (align) attrs.textAlign = align;
    if (line && Math.abs(line - 1.15) > 0.001 && Math.abs(line - 1) > 0.001) attrs.lineHeight = String(Math.round(line * 100) / 100);
    else if (line === 1) attrs.lineHeight = "1";
    const level = chain.heading || (outline !== undefined && outline < 6 ? outline + 1 : undefined);
    let node: JNode;
    if (level) {
      node = { type: "heading", attrs: { level: Math.min(6, level), ...(align ? { textAlign: align } : {}) }, content: clean };
    } else {
      if (!numId) {
        if (hanging > 0) attrs.indent = String(Math.max(0, Math.round(((indentLeft - hanging) / 567) * 100) / 100));
        else if (indentLeft) attrs.indent = String(Math.round((indentLeft / 567) * 100) / 100);
        if (firstLine) attrs.firstLine = String(Math.round((firstLine / 567) * 100) / 100);
      }
      node = { type: "paragraph", ...(Object.keys(attrs).length ? { attrs } : {}), content: clean };
    }
    if (pbIdx >= 0) {
      const before = content.slice(0, pbIdx).filter((c) => c.type !== "__pageBreak");
      const after = content.slice(pbIdx + 1).filter((c) => c.type !== "__pageBreak");
      (node as any).__split = { before, after };
    }
    return { node, num: numId ? { numId, ilvl } : undefined, pageBreakBefore, lastPageBreak };
  }

  async drawing(d: XNode, rels: Rels, base: string): Promise<JNode | undefined> {
    const find = (n: XNode, name: string): XNode | undefined => {
      if (n.name === name) return n;
      for (const c of kids(n)) {
        const r = find(c, name);
        if (r) return r;
      }
      return undefined;
    };
    const blip = find(d, "a:blip");
    const rid = attr(blip, "r:embed");
    if (!rid) return undefined;
    const src = await this.loadImage(rid, rels, base);
    if (!src) return undefined;
    const ext = find(d, "wp:extent");
    const cx = parseInt(attr(ext, "cx") || "0", 10);
    const cy = parseInt(attr(ext, "cy") || "0", 10);
    const anchor = find(d, "wp:anchor");
    let align = "inline";
    if (anchor) {
      const ph = find(anchor, "wp:positionH");
      const pa = textOf(kid(ph, "wp:align"));
      align = pa === "right" ? "float-right" : pa === "center" ? "center" : "float-left";
    }
    const docPr = find(d, "wp:docPr");
    return {
      type: "image",
      attrs: { src, width: cx ? Math.round(cx / EMU_PER_PX) : null, height: cy ? Math.round(cy / EMU_PER_PX) : null, alt: attr(docPr, "descr") || attr(docPr, "name") || null, align },
    };
  }

  // ---- tablo ----
  async tbl(t: XNode, rels: Rels, base: string): Promise<JNode> {
    const grid = kids(kid(t, "w:tblGrid"), "w:gridCol").map((g) => parseInt(W(g, "w") || "0", 10) / 15);
    const rows: JNode[] = [];
    const rowNodes = kids(t, "w:tr");
    // dikey birleştirme için hangi hücre hangisini sürdürüyor
    const spans: { rowIdx: number; colIdx: number; cell: JNode }[] = [];
    const active: Record<number, JNode> = {};
    const tblBorders = path(t, "w:tblPr/w:tblBorders");
    const noBorders = tblBorders && ["top", "left", "bottom", "right", "insideH", "insideV"].every((k) => ["none", "nil"].includes(W(kid(tblBorders, "w:" + k), "val") || ""));

    for (const tr of rowNodes) {
      const cells: JNode[] = [];
      let col = 0;
      const hdrNode = path(tr, "w:trPr/w:tblHeader");
      const isHeaderRow = !!hdrNode && isOn(hdrNode);
      for (const tc of kids(tr, "w:tc")) {
        const tcPr = kid(tc, "w:tcPr");
        const span = parseInt(W(kid(tcPr, "w:gridSpan"), "val") || "1", 10);
        const vm = kid(tcPr, "w:vMerge");
        const vmVal = W(vm, "val");
        const attrs: Record<string, any> = { colspan: span, rowspan: 1 };
        const wTw = parseInt(W(kid(tcPr, "w:tcW"), "w") || "0", 10);
        const cw: number[] = [];
        for (let k = 0; k < span; k++) cw.push(Math.round(grid[col + k] || (wTw / 15 / span) || 100));
        attrs.colwidth = cw;
        const shd = W(kid(tcPr, "w:shd"), "fill");
        if (shd && shd !== "auto") attrs.background = "#" + shd;
        const va = W(kid(tcPr, "w:vAlign"), "val");
        if (va) attrs.vAlign = va === "center" ? "middle" : va;
        if (noBorders) attrs.borderWidth = 0;
        const content = await this.blocks(tc, rels, base);
        const cellNode: JNode = { type: isHeaderRow ? "tableHeader" : "tableCell", attrs, content: content.length ? content : [{ type: "paragraph" }] };
        if (vm && (vmVal === undefined || vmVal === "continue")) {
          const owner = active[col];
          if (owner) {
            owner.attrs!.rowspan = (owner.attrs!.rowspan || 1) + 1;
            col += span;
            continue; // devam hücresi çıkarılır (rowspan sahibi kaplar)
          }
        } else if (vm && vmVal === "restart") {
          active[col] = cellNode;
        } else {
          delete active[col];
        }
        cells.push(cellNode);
        col += span;
      }
      rows.push({ type: "tableRow", content: cells });
    }
    void spans;
    return { type: "table", content: rows };
  }

  // ---- blok listesi ----
  async blocks(container: XNode, rels: Rels, base: string): Promise<JNode[]> {
    const out: JNode[] = [];
    const ctx = { openComments: [] as string[] };
    let pendingBreak = false;
    // liste durumu: ardışık numaralı paragrafları liste düğümlerine dönüştür
    interface ListState { numId: string; root: JNode; stack: { list: JNode; level: number }[] }
    let cur: ListState | null = null;

    const flushList = () => {
      cur = null;
    };

    const addBreak = () => out.push({ type: "pageBreak" });

    for (const el of kids(container)) {
      if (el.name === "w:p") {
        const r = await this.paragraph(el, rels, base, ctx);
        const node = r.node;
        const split = (node as any).__split as { before: JNode[]; after: JNode[] } | undefined;
        delete (node as any).__split;
        if (r.pageBreakBefore || pendingBreak) {
          flushList();
          addBreak();
          pendingBreak = false;
        }
        if (r.num && node.type === "paragraph") {
          const def = this.numbering[r.num.numId];
          const lvl = def?.levels[r.num.ilvl];
          const isBullet = lvl?.fmt === "bullet";
          const style = listStyleFor(lvl, def?.levels);
          const mkItem = (): JNode => ({ type: "listItem", content: [node] });
          if (!cur || cur.numId !== r.num.numId) {
            const root: JNode = { type: isBullet ? "bulletList" : "orderedList", attrs: { listStyle: style, ...(isBullet ? {} : { start: lvl?.start && lvl.start !== 1 ? lvl.start : 1 }) }, content: [] };
            cur = { numId: r.num.numId, root, stack: [{ list: root, level: r.num.ilvl }] };
            out.push(root);
            // başlangıç seviyesi 0'dan büyükse üstüne boş katman gerekmez; düz ekle
            cur.stack[0].level = r.num.ilvl;
            root.content!.push(mkItem());
          } else {
            const st = cur.stack;
            while (st.length > 1 && st[st.length - 1].level > r.num.ilvl) st.pop();
            const top = st[st.length - 1];
            if (r.num.ilvl > top.level) {
              const parentItem = top.list.content![top.list.content!.length - 1];
              const lv2 = def?.levels[r.num.ilvl];
              const sub: JNode = { type: lv2?.fmt === "bullet" ? "bulletList" : "orderedList", attrs: { listStyle: listStyleFor(lv2, def?.levels), ...(lv2?.fmt === "bullet" ? {} : { start: lv2?.start && lv2.start !== 1 ? lv2.start : 1 }) }, content: [] };
              parentItem.content!.push(sub);
              st.push({ list: sub, level: r.num.ilvl });
              sub.content!.push(mkItem());
            } else {
              top.list.content!.push(mkItem());
            }
          }
        } else {
          flushList();
          if (split) {
            const a: JNode = { ...node, content: split.before };
            out.push(a);
            addBreak();
            out.push({ ...node, content: split.after });
          } else out.push(node);
        }
        if (r.lastPageBreak && !split) pendingBreak = false;
      } else if (el.name === "w:tbl") {
        flushList();
        out.push(await this.tbl(el, rels, base));
      } else if (el.name === "w:sdt") {
        const c = kid(el, "w:sdtContent");
        if (c) {
          flushList();
          out.push(...(await this.blocks(c, rels, base)));
        }
      }
    }
    return out.filter((n) => !(n.type === "paragraph" && !n.content?.length && false));
  }
}

function regionFromXml(root: XNode | undefined, importer: Importer, rels: Rels, base: string): Promise<Region> {
  return (async () => {
    const r = emptyRegion();
    if (!root) return r;
    const paras = kids(root, "w:p");
    const textParas: string[] = [];
    for (const p of paras) {
      // görsel mi?
      const drawing = (function findD(n: XNode): XNode | undefined {
        if (n.name === "w:drawing") return n;
        for (const c of kids(n)) {
          const f = findD(c);
          if (f) return f;
        }
        return undefined;
      })(p);
      if (drawing && !r.image) {
        const img = await importer.drawing(drawing, rels, base);
        if (img?.attrs?.src) {
          r.image = img.attrs.src;
          r.imageWidth = img.attrs.width || 120;
          const jc = W(path(p, "w:pPr/w:jc"), "val");
          r.imageAlign = jc === "center" ? "center" : jc === "right" ? "right" : "left";
        }
      }
      // metin; PAGE/NUMPAGES alanlarını simgelere çevir
      let txt = "";
      const walk = (n: XNode) => {
        for (const c of kids(n)) {
          if (c.name === "w:pPr" || c.name === "w:rPr") continue; // sekme durağı tanımları metin değildir
          if (c.name === "w:t") txt += textOf(c);
          else if (c.name === "w:tab") txt += "\t";
          else if (c.name === "w:instrText") {
            const ins = textOf(c).trim().toUpperCase();
            if (ins.startsWith("PAGE")) txt += "{sayfa}";
            else if (ins.startsWith("NUMPAGES")) txt += "{toplam}";
          } else if (c.name === "w:fldSimple") {
            const ins = (attr(c, "w:instr") || "").trim().toUpperCase();
            if (ins.startsWith("PAGE")) txt += "{sayfa}";
            else if (ins.startsWith("NUMPAGES")) txt += "{toplam}";
          } else walk(c);
        }
      };
      walk(p);
      if (txt.trim()) textParas.push(txt);
    }
    if (textParas.length) {
      const first = textParas[0];
      const parts = first.split("\t");
      if (textParas.length === 1 && parts.length > 1) {
        if (parts.length === 2) {
          // Word'de tek sekme, paragrafın (ve stilinin) ilk sekme durağına gider: genelde ortalı, yoksa sağa.
          const firstPara = paras.find((p) => textOf(p).trim() || kids(p).length);
          const styleId = W(kid(kid(firstPara, "w:pPr"), "w:pStyle"), "val");
          const chain = importer.styleChain(styleId);
          const tabs: { val: string; pos: number }[] = [];
          for (const pp of [...chain.pPr, ...(kid(firstPara, "w:pPr") ? [kid(firstPara, "w:pPr")!] : [])])
            for (const t of kids(kid(pp, "w:tabs"), "w:tab")) tabs.push({ val: W(t, "val") || "left", pos: parseInt(W(t, "pos") || "0", 10) });
          const firstTab = tabs.filter((t) => t.val !== "clear").sort((a, b) => a.pos - b.pos)[0];
          if (firstTab && firstTab.val === "center") { r.left = parts[0]; r.center = parts[1]; }
          else { r.left = parts[0]; r.right = parts[1]; }
        } else { r.left = parts[0]; r.center = parts[1]; r.right = parts.slice(2).join(" "); }
      } else {
        const jc = W(path(paras.find((p) => textOf(p).trim()), "w:pPr/w:jc"), "val");
        const col = jc === "center" ? "center" : jc === "right" ? "right" : "left";
        r[col] = textParas.join("\n").replace(/\t/g, "  ");
      }
    }
    return r;
  })();
}

export async function importDocx(data: ArrayBuffer | Uint8Array): Promise<ImportedDoc> {
  const zip = await JSZip.loadAsync(data);
  const imp = new Importer(zip);
  await imp.init();

  const docXml = await imp.text("word/document.xml");
  if (!docXml) throw new Error("Geçerli bir .docx dosyası değil (word/document.xml yok).");
  const root = parseXml(docXml);
  const body = kid(root, "w:body");
  if (!body) throw new Error("Belge gövdesi bulunamadı.");

  const content = await imp.blocks(body, imp.rels, "word/document.xml");

  // sayfa ayarları
  const page = defaultPageSettings();
  const sect = (kids(body, "w:sectPr")[0] || (function findLast(): XNode | undefined {
    let last: XNode | undefined;
    for (const p of kids(body, "w:p")) {
      const s = path(p, "w:pPr/w:sectPr");
      if (s) last = s;
    }
    return last;
  })());

  if (sect) {
    const pgSz = kid(sect, "w:pgSz");
    if (pgSz) {
      let w = parseInt(W(pgSz, "w") || "11906", 10);
      let h = parseInt(W(pgSz, "h") || "16838", 10);
      const landscape = W(pgSz, "orient") === "landscape" || w > h;
      if (landscape && w < h) [w, h] = [h, w];
      page.orientation = landscape ? "landscape" : "portrait";
      const wc = twipToCm(Math.min(w, h));
      const hc = twipToCm(Math.max(w, h));
      const sizes: [PageSettings["size"], number, number][] = [["A4", 21, 29.7], ["A3", 29.7, 42], ["A5", 14.8, 21], ["Letter", 21.59, 27.94], ["Legal", 21.59, 35.56]];
      const hit = sizes.find(([, sw, sh]) => Math.abs(sw - wc) < 0.25 && Math.abs(sh - hc) < 0.25);
      page.size = hit ? hit[0] : "A4";
      if (!hit) imp.warnings.push("Sayfa boyutu standart değil; A4 olarak açıldı.");
    }
    const mar = kid(sect, "w:pgMar");
    if (mar) {
      const g = (k: string, d: number) => Math.round(twipToCm(parseInt(W(mar, k) || String(d), 10)) * 100) / 100;
      page.margins = { top: g("top", 1417), bottom: g("bottom", 1417), left: g("left", 1417), right: g("right", 1417) };
      page.headerDistance = g("header", 708);
      page.footerDistance = g("footer", 708);
    }
    page.differentFirstPage = !!kid(sect, "w:titlePg");
    const relsDoc = imp.rels;
    const refs = kids(sect, "w:headerReference");
    const frefs = kids(sect, "w:footerReference");
    const pickRef = (list: XNode[], type: string) => list.find((r) => W(r, "type") === type);
    let firstFooterRegion: Region | undefined;
    for (const [list, kind] of [[refs, "header"], [frefs, "footer"]] as [XNode[], string][]) {
      const def = pickRef(list, "default");
      const first = pickRef(list, "first");
      for (const [ref, which] of [[def, "default"], [first, "first"]] as [XNode | undefined, string][]) {
        if (!ref) continue;
        const rid = attr(ref, "r:id");
        const rel = rid ? relsDoc[rid] : undefined;
        if (!rel) continue;
        const p = resolveTarget("word/document.xml", rel.target);
        const xml = await imp.text(p);
        if (!xml) continue;
        const relsPath = p.replace(/([^/]+)$/, "_rels/$1.rels");
        const hr = parseRels(await imp.text(relsPath));
        const region = await regionFromXml(parseXml(xml), imp, hr, p);
        if (kind === "header") {
          if (which === "default") page.header = region;
          else page.firstHeader = region;
        } else if (which === "default") {
          // alt bilgideki sayfa numarası simgesi ise numaralandırmaya taşı
          page.footer = region;
        } else {
          firstFooterRegion = region;
        }
      }
    }
    // alt bilgi / üst bilgide tek başına {sayfa} varsa numaralandırma ayarına çevir
    const pn = page.numbering;
    const foot = page.footer;
    const hasNum = (s: string) => /\{sayfa\}/.test(s);
    pn.show = false;
    for (const col of ["left", "center", "right"] as const) {
      if (hasNum(foot[col])) {
        pn.show = true;
        pn.position = ("footer-" + col) as any;
        pn.format = /\{toplam\}/.test(foot[col]) ? (/sayfa\s*\{sayfa\}/i.test(foot[col]) ? "Sayfa 1 / N" : "1 / N") : /sayfa\s*\{sayfa\}/i.test(foot[col]) ? "Sayfa 1" : /-\s*\{sayfa\}\s*-/.test(foot[col]) ? "- 1 -" : "1";
        foot[col] = "";
        break;
      }
    }
    if (!pn.show) {
      for (const col of ["left", "center", "right"] as const) {
        if (hasNum(page.header[col])) {
          pn.show = true;
          pn.position = ("header-" + col) as any;
          pn.format = /\{toplam\}/.test(page.header[col]) ? "1 / N" : /sayfa\s*\{sayfa\}/i.test(page.header[col]) ? "Sayfa 1" : "1";
          page.header[col] = "";
          break;
        }
      }
    }
    if (pn.show && page.differentFirstPage && firstFooterRegion) {
      const ff = firstFooterRegion;
      if (!hasNum(ff.left + ff.center + ff.right)) pn.excludeFirst = true;
    }
    if (page.differentFirstPage && !(page.firstHeader.left || page.firstHeader.center || page.firstHeader.right || page.firstHeader.image)) {
      page.differentFirstPage = true;
      pn.excludeFirst = true;
    }
  }

  // yorumlar
  const commentIds = new Set<string>();
  const walk = (n: JNode) => {
    for (const m of n.marks || []) if (m.type === "comment") commentIds.add(m.attrs?.commentId);
    (n.content || []).forEach(walk);
  };
  content.forEach(walk);
  void commentIds;

  const docNode: JNode = { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
  (docNode as any).__comments = imp.commentsXml;
  return { doc: docNode, page, baseFont: imp.baseFont, baseSize: imp.baseSize, warnings: imp.warnings };
}

export function extractImportedComments(doc: JNode): { id: string; author: string; date: string; text: string; quote: string }[] {
  const store = (doc as any).__comments as Record<string, { author: string; date: string; text: string }> | undefined;
  if (!store) return [];
  const quotes: Record<string, string> = {};
  const walk = (n: JNode) => {
    for (const m of n.marks || []) if (m.type === "comment") quotes[m.attrs?.commentId] = (quotes[m.attrs?.commentId] || "") + (n.text || "");
    (n.content || []).forEach(walk);
  };
  walk(doc);
  return Object.entries(store).map(([id, c]) => ({ id, ...c, quote: quotes[id] || "" }));
}
