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
  left?: number; ind?: XNode; rPr?: XNode; suff?: string; tab?: number;
}
interface NumDef {
  levels: Record<number, NumLevel>;
}

const EMU_PER_PX = 9525;
const PAGE_DIMS_CM: Record<string, [number, number]> = { A4: [21, 29.7], A3: [29.7, 42], A5: [14.8, 21], Letter: [21.59, 27.94], Legal: [21.59, 35.56] };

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
  const base = FMT_MAP[level.fmt] || "decimal";
  if (/\)$/.test(level.text) && ["upper-alpha", "lower-roman", "upper-roman"].includes(base)) return base + "-paren";
  return base;
}

/** PAGE ve NUMPAGES alanları (PAGEREF / sayfa atıfı değil: o alanların hazır sonucu korunur) */
const isPageField = (ins: string) => /^PAGE(\s|\\|$)/.test(ins) || ins.startsWith("NUMPAGES");

class Importer {
  warnings: string[] = [];
  rels: Rels = {};
  media = new Map<string, string>();
  numbering: Record<string, NumDef> = {};
  abstract: Record<string, NumDef> = {};
  styles: Record<string, { name?: string; type?: string; based?: string; pPr?: XNode; rPr?: XNode; tblPr?: XNode; isHeading?: number }> = {};
  defaultsR?: XNode;
  defaultsP?: XNode;
  cellPPr: XNode[] = [];
  cellRPr: XNode[] = [];
  counters: Record<string, number[]> = {};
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

  absOf: Record<string, string> = {};
  overridden = new Set<string>();
  themeFonts: Record<string, string> = {};
  fontOf(n: XNode | undefined): string | undefined {
    if (!n) return undefined;
    const th = W(n, "asciiTheme") || W(n, "hAnsiTheme");
    return (th && this.themeFonts[/^major/.test(th) ? "major" : "minor"]) || W(n, "ascii") || W(n, "hAnsi");
  }

  async init() {
    {
      const names = Object.keys(this.zip.files).filter((x) => /^word\/theme\/theme\d*\.xml$/.test(x));
      const tx = names.length ? await this.text(names[0]) : undefined;
      for (const k of ["major", "minor"]) {
        const m = tx?.match(new RegExp(`<a:${k}Font>[\\s\\S]*?<a:latin[^>]*typeface="([^"]+)"`));
        if (m) this.themeFonts[k] = m[1];
      }
    }
    this.rels = parseRels(await this.text("word/_rels/document.xml.rels"));

    const stylesXml = await this.text("word/styles.xml");
    if (stylesXml) {
      const root = parseXml(stylesXml);
      const dd = kid(root, "w:docDefaults");
      this.defaultsR = path(dd, "w:rPrDefault/w:rPr");
      this.defaultsP = path(dd, "w:pPrDefault/w:pPr");
      for (const s of kids(root, "w:style")) {
        const id = W(s, "styleId");
        if (!id) continue;
        const name = W(kid(s, "w:name"), "val");
        let isHeading: number | undefined;
        const m = (name || "").match(/^(?:heading|başlık)\s*(\d)$/i);
        if (m) isHeading = parseInt(m[1], 10);
        if (/^title$|^başlık$/i.test(name || "")) isHeading = 1;
        this.styles[id] = { name, type: W(s, "type"), based: W(kid(s, "w:basedOn"), "val"), pPr: kid(s, "w:pPr"), rPr: kid(s, "w:rPr"), tblPr: kid(s, "w:tblPr"), isHeading };
      }
      const fontNode = kid(this.defaultsR, "w:rFonts");
      this.baseFont = this.fontOf(fontNode) || "Times New Roman";
      const sz = W(kid(this.defaultsR, "w:sz"), "val");
      this.baseSize = sz ? parseInt(sz, 10) / 2 : 10;
      // "Normal" stili varsa onun yazı tipi/punto daha doğru
      const normal = Object.values(this.styles).find((s) => (s.name || "").toLowerCase() === "normal" );
      if (normal?.rPr) {
        const f2 = kid(normal.rPr, "w:rFonts");
        const nf = this.fontOf(f2);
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
            ind: path(lv, "w:pPr/w:ind"),
            rPr: kid(lv, "w:rPr"),
            suff: W(kid(lv, "w:suff"), "val"),
            tab: parseInt(W(path(lv, "w:pPr/w:tabs/w:tab"), "pos") || "0", 10) || undefined,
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
          this.absOf[id] = an;
          if (kids(num, "w:lvlOverride").some((o) => kid(o, "w:startOverride"))) this.overridden.add(id);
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
  runProps(rPrs: XNode[]) {
    const props = {
      bold: undefined as boolean | undefined,
      italic: undefined as boolean | undefined,
      underline: undefined as boolean | undefined,
      strike: undefined as boolean | undefined,
      color: undefined as string | undefined,
      font: undefined as string | undefined,
      size: undefined as number | undefined,
      spc: undefined as number | undefined,
      highlight: undefined as string | undefined,
      shade: undefined as string | undefined,
      sup: undefined as boolean | undefined,
      sub: undefined as boolean | undefined,
      vanish: false,
      caps: undefined as "upper" | "small" | undefined,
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
            props.font = this.fontOf(c) || props.font;
            break;
          case "w:spacing": {
            const v = parseInt(W(c, "val") || "", 10);
            props.spc = isNaN(v) ? undefined : v / 20;
            break;
          }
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
          case "w:caps":
            if (isOn(c)) props.caps = "upper"; else if (props.caps === "upper") props.caps = undefined;
            break;
          case "w:smallCaps":
            if (isOn(c)) props.caps = "small"; else if (props.caps === "small") props.caps = undefined;
            break;
        }
      }
    }
    return props;
  }
  runMarks(rPrs: XNode[], hyperlink?: string): { marks: NonNullable<JNode["marks"]>; vanish: boolean } {
    const props = this.runProps(rPrs);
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
    if (props.spc) ts.letterSpacing = `${props.spc}pt`;
    if (props.caps) ts.textCase = props.caps;
    if (Object.keys(ts).length) marks.push({ type: "textStyle", attrs: ts });
    const hl = props.highlight || props.shade;
    if (hl) marks.push({ type: "highlight", attrs: { color: hl } });
    if (hyperlink) marks.push({ type: "link", attrs: { href: hyperlink } });
    return { marks, vanish: props.vanish };
  }

  // ---- paragraf ----
  async paragraph(p: XNode, rels: Rels, base: string, ctx: { openComments: string[]; inIns?: { author: string; date: string }; inDel?: { author: string; date: string } }): Promise<{ node: JNode; num?: { info: any; numId: string; ilvl: number; left: number; first: number }; pageBreakBefore: boolean; lastPageBreak: boolean }> {
    const pPr = kid(p, "w:pPr");
    const styleId = W(kid(pPr, "w:pStyle"), "val");
    const chain = this.styleChain(styleId);
    const allP = [...(this.defaultsP ? [this.defaultsP] : []), ...this.cellPPr, ...chain.pPr, ...(pPr ? [pPr] : [])];
    let before: number | undefined;
    let after: number | undefined;

    let align: string | undefined;
    let ilvl = 0;
    let numId: string | undefined;
    let indentLeft = 0;
    let firstLine = 0;
    let hanging = 0;
    let line: number | undefined;
    let pageBreakBefore = false;
    let outline: number | undefined;
    let atLeast: number | undefined;
    let autoB = false, autoA = false, keepNext = false, keepLines = false, contextual = false;
    let indentRight = 0;
    const readInd = (c: XNode) => {
      const l = W(c, "left") ?? W(c, "start");
      if (l !== undefined) indentLeft = parseInt(l, 10);
      const rr = W(c, "right") ?? W(c, "end");
      if (rr !== undefined) indentRight = parseInt(rr, 10);
      const f = W(c, "firstLine");
      if (f !== undefined) { firstLine = parseInt(f, 10); hanging = 0; }
      const h = W(c, "hanging");
      if (h !== undefined) { hanging = parseInt(h, 10); firstLine = 0; }
    };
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
            const li = numId ? this.numbering[numId]?.levels[ilvl]?.ind : undefined;
            if (li) readInd(li); // numaralandırma düzeyinin girintisi; paragrafın kendi w:ind değeri bunu ezer
            break;
          }
          case "w:ind": {
            readInd(c);
            break;
          }
          case "w:spacing": {
            const ln = W(c, "line");
            const rule = W(c, "lineRule");
            if (ln) {
              const v = parseInt(ln, 10);
              if (!rule || rule === "auto") { line = v / 240; atLeast = undefined; }
              else if (rule === "exact") { line = -v / 20; atLeast = undefined; }
              else { line = 1; atLeast = v / 20; }
            }
            const b = W(c, "before"), a = W(c, "after");
            if (b !== undefined) before = parseInt(b, 10) / 20;
            if (a !== undefined) after = parseInt(a, 10) / 20;
            const ba = W(c, "beforeAutospacing"), aa = W(c, "afterAutospacing");
            if (ba !== undefined) autoB = ba === "1" || ba === "true" || ba === "on";
            if (aa !== undefined) autoA = aa === "1" || aa === "true" || aa === "on";
            break;
          }
          case "w:keepNext": keepNext = isOn(c); break;
          case "w:keepLines": keepLines = isOn(c); break;
          case "w:contextualSpacing": contextual = isOn(c); break;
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
    let wbreak: number | undefined;
    // Başlık paragraflarında stilin kalın/punto değerleri düğümün kendisinden gelir; run'lara işaret olarak yazılmaz.
    if (autoB) before = 14;
    if (autoA) after = 14;
    // not: paragraf işareti biçimi (pPr/rPr) metne uygulanmaz
    const base0 = [...this.cellRPr, ...chain.rPr];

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

    let fieldState: { instr: string; token?: boolean; skipping: boolean } | null = null;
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
              if (rc.name === "w:fldChar") {
                const ft = W(rc, "fldCharType");
                if (ft === "begin") { fieldState = { instr: "", skipping: false }; }
                else if (ft === "separate" && fieldState) { if (fieldState.token) fieldState.skipping = true; }
                else if (ft === "end") { fieldState = null; }
                continue;
              }
              if (rc.name === "w:instrText" && fieldState) {
                fieldState.instr += textOf(rc);
                const ins = fieldState.instr.trim().toUpperCase();
                if (!fieldState.token && (isPageField(ins))) {
                  fieldState.token = true;
                  buf += /^PAGE(\s|\\|$)/.test(ins) ? "{sayfa}" : "{toplam}";
                }
                continue;
              }
              if (fieldState?.skipping && rc.name === "w:t") continue;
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
                // Word'ün son çizimde sayfayı başlattığı yer: sayfalamada ipucu olarak kullanılır
                if (wbreak === undefined) wbreak = content.reduce((a, x) => a + (x.type === "text" ? x.text!.length : 1), 0) + buf.length;
              } else if (rc.name === "w:drawing" || rc.name === "w:pict" || rc.name === "w:object") {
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
          case "w:fldSimple": {
            const ins = (attr(c, "w:instr") || "").trim().toUpperCase();
            if (isPageField(ins)) {
              const rr = kid(c, "w:r");
              pushText(/^PAGE(\s|\\|$)/.test(ins) ? "{sayfa}" : "{toplam}", rr && kid(rr, "w:rPr") ? [kid(rr, "w:rPr")!] : [], link, track);
            } else await walk(c, link, track);
            break;
          }
          case "w:smartTag":
          case "w:sdt":
          case "w:sdtContent":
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
    {
      const ln = line ?? 1;
      attrs.lineHeight = ln > 0 ? String(Math.round(ln * 1000) / 1000) : `${Math.round(-ln * 10) / 10}pt`;
      if (after) attrs.spaceAfter = Math.round(after * 10) / 10;
      if (before) attrs.spaceBefore = Math.round(before * 10) / 10;
    }
    if (atLeast && this.baseSize) {
      // "en az": yazının doğal yüksekliği daha büyükse o geçerlidir
      const biggest = Math.max(0, ...clean.map((c) => parseFloat(c.marks?.find((m) => m.type === "textStyle")?.attrs?.fontSize || String(this.baseSize)))) || this.baseSize;
      if (atLeast > biggest * 1.15) attrs.lineHeight = `${atLeast}pt`;
    }
    {
      // boş paragrafın yüksekliğini paragraf işareti yazı boyutu belirler (Word)
      let ms: number | undefined;
      for (const rp of [...base0, ...(kid(pPr, "w:rPr") ? [kid(pPr, "w:rPr")!] : [])]) {
        const v = W(kid(rp, "w:sz"), "val");
        if (v) ms = parseInt(v, 10) / 2;
      }
      if (ms && ms !== this.baseSize) attrs.markSize = ms;
    }
    if (wbreak !== undefined) attrs.wbreak = wbreak;
    if (keepNext) attrs.keepNext = true;
    if (keepLines) attrs.keepLines = true;
    if (indentRight > 0) attrs.indentRight = Math.round((indentRight / 567) * 100) / 100;
    if (numId) attrs.__num = numId;
    if (autoB || autoA) attrs.__auto = (autoB ? 1 : 0) + (autoA ? 2 : 0);
    if (contextual) attrs.__ctx = styleId || "Normal";
    let numInfo: any = null;
    if (numId && this.numbering[numId]?.levels[ilvl]) {
      const def = this.numbering[numId];
      const lv = def.levels[ilvl];
      const mk = this.runProps([...base0, ...(kid(pPr, "w:rPr") ? [kid(pPr, "w:rPr")!] : []), ...(lv.rPr ? [lv.rPr] : [])]);
      const first = hanging ? -hanging : firstLine;
      const sizePx = ((mk.size || this.baseSize || 12) * 4) / 3;
      const sample = lv.text.replace(/%\d/g, "a");
      const wLbl = [...sample].reduce((a, ch) => a + (/[.,;:\s)(]/.test(ch) ? 0.28 : /[A-ZÇĞİÖŞÜMW]/.test(ch) ? 0.7 : 0.5), 0) * sizePx * 15; // twip
      const startTw = indentLeft + first;
      let stop = 0;
      if (first < 0) stop = indentLeft;
      else {
        const stops: number[] = [];
        for (const pp of allP) for (const t of kids(kid(pp, "w:tabs"), "w:tab")) { const v = parseInt(W(t, "pos") || "0", 10); if (W(t, "val") === "clear") { const k = stops.indexOf(v); if (k >= 0) stops.splice(k, 1); } else stops.push(v); }
        if (lv.tab) stops.push(lv.tab);
        stops.sort((a, b) => a - b);
        stop = stops.find((x) => x > startTw + wLbl) ?? (Math.floor((startTw + wLbl) / 709) + 1) * 709;
      }
      const suff = lv.suff || "tab";
      const maxL = Math.max(...Object.keys(def.levels).map(Number));
      const arr = <T,>(f: (l: NumLevel | undefined) => T) => Array.from({ length: maxL + 1 }, (_, k) => f(def.levels[k]));
      const isB = lv.fmt === "bullet";
      const glyph: Record<string, string> = { "\uf0b7": "•", "\uf0a7": "▪", "\uf0d8": "➤", "\uf0fc": "✓", "\uf02d": "–", o: "◦" };
      numInfo = {
        id: this.absOf[numId] && !this.overridden.has(numId) ? "a" + this.absOf[numId] : "n" + numId,
        lvl: ilvl, texts: arr((l) => (l ? l.text + ((l.suff || "tab") === "space" ? " " : "") : "")), fmts: arr((l) => l?.fmt || "decimal"), starts: arr((l) => l?.start ?? 1),
        first: Math.round((first / 15) * 10) / 10,
        gap: suff === "tab" ? Math.max(0, Math.round(((stop - startTw) / 15) * 10) / 10) : 0,
        left: Math.round((indentLeft / 15) * 10) / 10,
        ...(mk.bold ? { b: true } : {}), ...(mk.italic ? { i: true } : {}), ...(mk.size && mk.size !== this.baseSize ? { sz: mk.size } : {}), ...(mk.color ? { color: mk.color } : {}),
        ...(isB ? { bullet: glyph[lv.text] || lv.text || "•" } : {}),
      };
    }
    const level = chain.heading && chain.heading <= 3 ? chain.heading : outline !== undefined && outline <= 2 ? outline + 1 : undefined;
    const cm2 = (v: number) => String(Math.round((v / 567) * 1000) / 1000);
    const indAttrs = () => {
      const o: Record<string, any> = {};
      if (indentLeft) o.indent = cm2(indentLeft);
      const fl = hanging ? -hanging : firstLine;
      if (fl) o.firstLine = cm2(fl);
      return o;
    };
    let node: JNode;
    if (level) {
      node = { type: "heading", attrs: { ...attrs, ...indAttrs(), level: Math.min(6, level), asIs: true, ...(numInfo ? { num: numInfo } : {}), spaceAfter: attrs.spaceAfter || 0, spaceBefore: attrs.spaceBefore || 0 }, content: clean };
    } else {
      if (!numId) Object.assign(attrs, indAttrs());
      node = { type: "paragraph", ...(Object.keys(attrs).length ? { attrs } : {}), content: clean };
    }
    if (pbIdx >= 0) {
      const before = content.slice(0, pbIdx).filter((c) => c.type !== "__pageBreak");
      const after = content.slice(pbIdx + 1).filter((c) => c.type !== "__pageBreak");
      (node as any).__split = { before, after };
    }
    return { node, num: numId ? { info: numInfo, numId, ilvl, left: indentLeft / 15, first: (hanging ? -hanging : firstLine) / 15 } : undefined, pageBreakBefore, lastPageBreak };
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
    if (!rid) {
      // eski VML resim (w:pict / v:imagedata)
      const vi = find(d, "v:imagedata");
      const vrid = attr(vi, "r:id") || attr(vi, "r:pict");
      if (!vrid) return undefined;
      const vsrc = await this.loadImage(vrid, rels, base);
      if (!vsrc) return undefined;
      const shape = find(d, "v:shape") || find(d, "v:rect");
      const st = attr(shape, "style") || "";
      const wm = st.match(/width:\s*([\d.]+)(pt|px|in|cm)?/);
      let w = 120;
      if (wm) {
        const v = parseFloat(wm[1]);
        w = Math.round(wm[2] === "px" ? v : wm[2] === "in" ? v * 96 : wm[2] === "cm" ? v * 37.8 : v * 1.333);
      }
      return { type: "image", attrs: { src: vsrc, width: w } };
    }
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
  borderCss(n: XNode | undefined): string | undefined {
    if (!n) return undefined;
    const v = W(n, "val");
    if (!v) return undefined;
    if (v === "none" || v === "nil") return "none";
    const sz = parseInt(W(n, "sz") || "4", 10);
    const px = Math.max(0.3, Math.round((sz / 6) * 10) / 10);
    const col = W(n, "color");
    const color = col && col !== "auto" ? "#" + col : "#000000";
    const style = v === "double" ? "double" : v === "dashed" || v === "dashSmallGap" ? "dashed" : v === "dotted" ? "dotted" : "solid";
    return `${style === "double" ? Math.max(3, px) : px}px ${style} ${color}`;
  }

  tableStyleBorders(styleId?: string): Record<string, string | undefined> {
    const chain: XNode[] = [];
    let cur = styleId;
    let guard = 0;
    while (cur && this.styles[cur] && guard++ < 12) {
      const tp = this.styles[cur].tblPr;
      if (tp) chain.unshift(tp);
      cur = this.styles[cur].based;
    }
    const out: Record<string, string | undefined> = {};
    for (const tp of chain) {
      const tb = kid(tp, "w:tblBorders");
      for (const k of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
        const alt = k === "left" ? "start" : k === "right" ? "end" : k;
        const v = this.borderCss(kid(tb, "w:" + k) || kid(tb, "w:" + alt));
        if (v !== undefined) out[k] = v;
      }
    }
    return out;
  }

  inCell = 0;
  textWidthPx = 0;
  sectTypes: string[] = [];
  sectIdx = 0;
  async tbl(t: XNode, rels: Rels, base: string): Promise<JNode> {
    const grid = kids(kid(t, "w:tblGrid"), "w:gridCol").map((g) => parseInt(W(g, "w") || "0", 10) / 15);
    {
      // otomatik sığdırmalı (autofit) ve genişlik belirtilmemiş tablo, metin alanından geniş ise Word/LibreOffice gibi sığdır
      const pr0 = kid(t, "w:tblPr");
      const fixed = W(kid(pr0, "w:tblLayout"), "type") === "fixed";
      const wType = W(kid(pr0, "w:tblW"), "type");
      const total = grid.reduce((a, b) => a + b, 0);
      const ind0 = parseInt(W(kid(pr0, "w:tblInd"), "w") || "0", 10) / 15;
      const avail = this.textWidthPx - Math.max(0, ind0);
      if (!fixed && (!wType || wType === "auto") && this.textWidthPx > 0 && total > avail * 1.015 && avail > 100) {
        const f = avail / total;
        for (let i = 0; i < grid.length; i++) grid[i] = Math.max(12, grid[i] * f);
      }
    }
    const rows: JNode[] = [];
    const rowNodes = kids(t, "w:tr");
    const active: Record<number, JNode> = {};
    const tblPr = kid(t, "w:tblPr");
    const styleId = W(kid(tblPr, "w:tblStyle"), "val");
    const tb: Record<string, string | undefined> = this.tableStyleBorders(styleId);
    const own = kid(tblPr, "w:tblBorders");
    for (const k of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
      const alt = k === "left" ? "start" : k === "right" ? "end" : k;
      const v = this.borderCss(kid(own, "w:" + k) || kid(own, "w:" + alt));
      if (v !== undefined) tb[k] = v;
    }
    // hücre iç boşlukları (Word varsayılanı: sol/sağ 0,19 cm, üst/alt 0)
    const mar: Record<string, number> = { top: 0, bottom: 0, left: 108, right: 108 };
    const readMar = (m: XNode | undefined) => {
      for (const k of ["top", "bottom", "left", "right", "start", "end"]) {
        const n = kid(m, "w:" + k);
        const v = n ? parseInt(W(n, "w") || "", 10) : NaN;
        if (Number.isFinite(v)) mar[k === "start" ? "left" : k === "end" ? "right" : k] = v;
      }
    };
    const styleMar = (() => {
      let cur = styleId, g = 0, found: XNode | undefined;
      while (cur && this.styles[cur] && g++ < 12) {
        const m = kid(this.styles[cur].tblPr, "w:tblCellMar");
        if (m) { found = m; break; }
        cur = this.styles[cur].based;
      }
      return found;
    })();
    readMar(styleMar);
    readMar(kid(tblPr, "w:tblCellMar"));
    const stylePPr: XNode[] = [];
    {
      let cur = styleId, g = 0;
      while (cur && this.styles[cur] && g++ < 12) {
        if (this.styles[cur].pPr) stylePPr.unshift(this.styles[cur].pPr!);
        cur = this.styles[cur].based;
      }
    }
    const styleRPr: XNode[] = [];
    {
      let cur = styleId, g = 0;
      while (cur && this.styles[cur] && g++ < 12) {
        if (this.styles[cur].rPr) styleRPr.unshift(this.styles[cur].rPr!);
        cur = this.styles[cur].based;
      }
    }
    const prevPPr = this.cellPPr;
    const prevRPr = this.cellRPr;
    this.cellPPr = stylePPr;
    this.cellRPr = styleRPr;
    const ncols = grid.length || Math.max(1, ...rowNodes.map((r) => kids(r, "w:tc").length));
    const nrows = rowNodes.length;

    for (let ri = 0; ri < rowNodes.length; ri++) {
      const tr = rowNodes[ri];
      const cells: JNode[] = [];
      let col = 0;
      const gridBefore = parseInt(W(path(tr, "w:trPr/w:gridBefore"), "val") || "0", 10);
      const gridAfter = parseInt(W(path(tr, "w:trPr/w:gridAfter"), "val") || "0", 10);
      const blankCell = (span: number, from: number): JNode => ({
        type: "tableCell",
        attrs: { colspan: span, rowspan: 1, colwidth: Array.from({ length: span }, (_, k) => Math.round(grid[from + k] || 60)), padding: "0px", borders: { top: "none", bottom: "none", left: "none", right: "none" } },
        content: [{ type: "paragraph", attrs: { markSize: 1 } }],
      });
      if (gridBefore > 0) { cells.push(blankCell(gridBefore, 0)); col += gridBefore; }
      const hdrNode = path(tr, "w:trPr/w:tblHeader");
      const isHeaderRow = !!hdrNode && isOn(hdrNode);
      const trH = path(tr, "w:trPr/w:trHeight");
      const rowH = trH ? Math.round((parseInt(W(trH, "val") || "0", 10) / 15) * 100) / 100 : 0;
      const rowExact = !!trH && W(trH, "hRule") === "exact";
      for (const tc of kids(tr, "w:tc")) {
        const tcPr = kid(tc, "w:tcPr");
        const span = parseInt(W(kid(tcPr, "w:gridSpan"), "val") || "1", 10);
        const vm = kid(tcPr, "w:vMerge");
        const vmVal = W(vm, "val");
        const attrs: Record<string, any> = { colspan: span, rowspan: 1 };
        const wTw = parseInt(W(kid(tcPr, "w:tcW"), "w") || "0", 10);
        const cw: number[] = [];
        for (let k = 0; k < span; k++) cw.push(Math.round((grid[col + k] || wTw / 15 / span || 100) * 100) / 100);
        attrs.colwidth = cw;
        const shd = W(kid(tcPr, "w:shd"), "fill");
        if (shd && shd !== "auto") attrs.background = "#" + shd;
        const va = W(kid(tcPr, "w:vAlign"), "val");
        if (va) attrs.vAlign = va === "center" ? "middle" : va;
        // kenarlıklar: tablo/stil kenarlığı + hücreye özel geçersiz kılma
        const bd: Record<string, string> = {
          top: (ri === 0 ? tb.top : tb.insideH) ?? "none",
          bottom: (ri === nrows - 1 ? tb.bottom : tb.insideH) ?? "none",
          left: (col === 0 ? tb.left : tb.insideV) ?? "none",
          right: (col + span >= ncols ? tb.right : tb.insideV) ?? "none",
        };
        const tcb = kid(tcPr, "w:tcBorders");
        for (const k of ["top", "bottom", "left", "right"]) {
          const alt = k === "left" ? "start" : k === "right" ? "end" : k;
          const v = this.borderCss(kid(tcb, "w:" + k) || kid(tcb, "w:" + alt));
          if (v !== undefined) bd[k] = v;
        }
        attrs.borders = bd;
        // iç boşluk
        const cm: Record<string, number> = { ...mar };
        const tcMar = kid(tcPr, "w:tcMar");
        for (const k of ["top", "bottom", "left", "right", "start", "end"]) {
          const n = kid(tcMar, "w:" + k);
          const v = n ? parseInt(W(n, "w") || "", 10) : NaN;
          if (Number.isFinite(v)) cm[k === "start" ? "left" : k === "end" ? "right" : k] = v;
        }
        const f = (v: number) => Math.round((v / 15) * 100) / 100;
        // Word kenarlık kalınlığını metin genişliğinden düşmez; CSS düşer → yarısını iç boşluktan geri al
        const hb = (v: string | undefined) => (!v || v === "none" ? 0 : Math.max(1, parseFloat(v) || 0) / 2) * 15;
        attrs.padding = `${f(cm.top)}px ${f(Math.max(0, cm.right - hb(bd.right)))}px ${f(cm.bottom)}px ${f(Math.max(0, cm.left - hb(bd.left)))}px`;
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
      if (gridAfter > 0) cells.push(blankCell(gridAfter, col));
      rows.push({ type: "tableRow", attrs: { ...(rowH > 8 ? { height: rowH, ...(rowExact ? { exact: true } : {}) } : {}), ...(kid(kid(tr, "w:trPr"), "w:cantSplit") && isOn(kid(kid(tr, "w:trPr"), "w:cantSplit")!) ? { cantSplit: true } : {}) }, content: cells });
    }
    this.cellPPr = prevPPr;
    this.cellRPr = prevRPr;
    // tablonun sayfadaki konumu ve girintisi
    const tAttrs: Record<string, any> = {};
    const tjc = W(kid(tblPr, "w:jc"), "val");
    if (tjc === "center") tAttrs.align = "center";
    else if (tjc === "right" || tjc === "end") tAttrs.align = "right";
    const ind = parseInt(W(kid(tblPr, "w:tblInd"), "w") || "0", 10);
    if (Math.abs(ind) > 30) tAttrs.indent = Math.round(ind / 15);
    return { type: "table", ...(Object.keys(tAttrs).length ? { attrs: tAttrs } : {}), content: rows };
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
        // gizli (vanish) paragraf işareti taşıyan boş paragraf Word'de yer kaplamaz (tablolar arası ayraç)
        {
          const mk = kid(kid(kid(el, "w:pPr"), "w:rPr"), "w:vanish");
          const hasContent = (node.content || []).some((c: any) => c.type !== "text" || (c.text || "").length > 0);
          if (mk && W(mk, "val") !== "0" && W(mk, "val") !== "false" && !hasContent && !r.num && !r.pageBreakBefore && !pendingBreak) continue;
        }
        const split = (node as any).__split as { before: JNode[]; after: JNode[] } | undefined;
        delete (node as any).__split;
        if (r.pageBreakBefore || pendingBreak) {
          flushList();
          if (!this.inCell) addBreak();
          pendingBreak = false;
        }
        if (r.num && node.type === "paragraph") {
          const def = this.numbering[r.num.numId];
          const lvl = def?.levels[r.num.ilvl];
          const isBullet = lvl?.fmt === "bullet";
          const style = listStyleFor(lvl, def?.levels);
          const nm = r.num;
          // girintiler Word'deki gerçek değerlerle: iç içe listede üst maddeye göre
          const mkItem = (parentLeft = 0): JNode => {
            const it: JNode = { type: "listItem", attrs: { left: Math.round((nm.left - parentLeft) * 10) / 10, ...(nm.info ? { num: nm.info } : nm.first > 0 ? { first: Math.round(nm.first * 10) / 10 } : {}) }, content: [node] };
            (it as any).__abs = nm.left;
            return it;
          };
          // Word'deki gibi numaralandırma sayaçları: araya paragraf girse de aynı numId devam eder
          const cnt = (this.counters[r.num.numId] ||= []);
          cnt[r.num.ilvl] = cnt[r.num.ilvl] === undefined ? (lvl?.start ?? 1) : cnt[r.num.ilvl] + 1;
          for (let l = r.num.ilvl + 1; l < 10; l++) cnt[l] = undefined as any;
          const itemNo = cnt[r.num.ilvl];
          if (!cur || cur.numId !== r.num.numId) {
            const root: JNode = { type: isBullet ? "bulletList" : "orderedList", attrs: { exactIndent: true, listStyle: style, ...(isBullet ? {} : { start: itemNo }) }, content: [] };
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
              const sub: JNode = { type: lv2?.fmt === "bullet" ? "bulletList" : "orderedList", attrs: { exactIndent: true, listStyle: listStyleFor(lv2, def?.levels), ...(lv2?.fmt === "bullet" ? {} : { start: itemNo }) }, content: [] };
              parentItem.content!.push(sub);
              st.push({ list: sub, level: r.num.ilvl });
              sub.content!.push(mkItem((parentItem as any).__abs || 0));
            } else {
              const par = st.length > 1 ? st[st.length - 2].list.content! : null;
              top.list.content!.push(mkItem(par ? (par[par.length - 1] as any).__abs || 0 : 0));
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
        // paragraf düzeyinde bölüm sonu: sonraki bölüm 'continuous' değilse yeni sayfa
        if (path(el, "w:pPr/w:sectPr")) {
          const nt = this.sectTypes[++this.sectIdx] || "nextPage";
          if (nt !== "continuous") pendingBreak = true;
        }
      } else if (el.name === "w:tbl") {
        flushList();
        const p0 = kid(kid(kid(el, "w:tr"), "w:tc"), "w:p");
        const pbb = path(p0, "w:pPr/w:pageBreakBefore");
        if ((pendingBreak || (pbb && isOn(pbb))) && !this.inCell) addBreak();
        pendingBreak = false;
        this.inCell++;
        const tb = await this.tbl(el, rels, base);
        this.inCell--;
        out.push(tb);
      } else if (el.name === "w:sdt") {
        const c = kid(el, "w:sdtContent");
        if (c) {
          flushList();
          out.push(...(await this.blocks(c, rels, base)));
        }
      }
    }
    // contextualSpacing: aynı biçemli komşu paragraflar arasında boşluk bırakılmaz
    const flat: JNode[] = [];
    const walkP = (ns: JNode[]) => { for (const n of ns) { if (n.type === "paragraph" || n.type === "heading") flat.push(n); else if (n.type === "bulletList" || n.type === "orderedList" || n.type === "listItem") { delete (n as any).__abs; walkP(n.content || []); } else flat.push(n); } };
    walkP(out);
    flat.forEach((n, i) => {
      const c = n.attrs?.__ctx;
      if (!c) return;
      if (flat[i + 1]?.attrs?.__ctx === c) (n.attrs as any).__noA = 1;
      if (i > 0 && (flat[i - 1]?.attrs?.__ctx === c || (flat[i - 1]?.attrs as any)?.__was === c)) n.attrs!.spaceBefore = 0;
      (n.attrs as any).__was = c;
    });
    // otomatik (HTML) aralık: komşu iki aralığın toplamı değil, büyüğü geçerlidir
    flat.forEach((n, i) => {
      const a: any = n.attrs, b: any = flat[i + 1]?.attrs;
      if (a && b && a.__num && a.__num === b.__num) { if ((a.__auto || 0) & 2) a.spaceAfter = 0; if ((b.__auto || 0) & 1) b.spaceBefore = 0; }
      else if (a && b && (a.__auto || 0) & 2 && (b.__auto || 0) & 1) b.spaceBefore = Math.max(0, (b.spaceBefore || 0) - (a.spaceAfter || 0));
    });
    for (const n of flat) if (n.attrs) { const x: any = n.attrs; delete x.__auto; delete x.__num; if (x.__noA) x.spaceAfter = 0; delete x.__ctx; delete x.__noA; delete x.__was; }
    return out;
  }
}

function regionFromXml(root: XNode | undefined, importer: Importer, rels: Rels, base: string): Promise<Region> {
  return (async () => {
    const r = emptyRegion();
    if (!root) return r;

    const find = (n: XNode, pred: (x: XNode) => boolean): XNode | undefined => {
      if (pred(n)) return n;
      if (n.name === "mc:Fallback") return undefined;
      for (const c of kids(n)) {
        const f = find(c, pred);
        if (f) return f;
      }
      return undefined;
    };
    const flatten = (n: XNode, out: XNode[], tables: XNode[]) => {
      for (const c of kids(n)) {
        if (c.name === "w:p") out.push(c);
        else if (c.name === "w:tbl") tables.push(c);
        else if (c.name === "w:sdt" || c.name === "w:sdtContent") flatten(c, out, tables);
      }
    };
    const paraImage = async (p: XNode): Promise<{ src: string; width: number } | undefined> => {
      const d = find(p, (x) => x.name === "w:drawing");
      if (d) {
        const img = await importer.drawing(d, rels, base);
        if (img?.attrs?.src) return { src: img.attrs.src, width: img.attrs.width || 120 };
      }
      const vi = find(p, (x) => x.name === "v:imagedata");
      if (vi) {
        const rid = attr(vi, "r:id") || attr(vi, "r:pict");
        const src = rid ? await importer.loadImage(rid, rels, base) : undefined;
        if (src) {
          const shape = find(p, (x) => x.name === "v:shape" || x.name === "v:rect");
          const st = attr(shape, "style") || "";
          const m = st.match(/width:\s*([\d.]+)(pt|px|in|cm)?/);
          let w = 120;
          if (m) {
            const v = parseFloat(m[1]);
            w = Math.round(m[2] === "px" ? v : m[2] === "in" ? v * 96 : m[2] === "cm" ? v * 37.8 : v * 1.333);
          }
          return { src, width: w };
        }
      }
      return undefined;
    };
    const paraText = (p: XNode): string => {
      let txt = "";
      const walk = (n: XNode) => {
        for (const c of kids(n)) {
          if (c.name === "w:pPr" || c.name === "w:rPr" || c.name === "mc:Fallback") continue;
          if (c.name === "w:t") txt += textOf(c);
          else if (c.name === "w:tab") txt += "\t";
          else if (c.name === "w:br" || c.name === "w:cr") txt += "\n";
          else if (c.name === "w:instrText") {
            const ins = textOf(c).trim().toUpperCase();
            if (/^PAGE(\s|\\|$)/.test(ins)) txt += "{sayfa}";
            else if (ins.startsWith("NUMPAGES")) txt += "{toplam}";
          } else if (c.name === "w:fldSimple") {
            const ins = (attr(c, "w:instr") || "").trim().toUpperCase();
            if (/^PAGE(\s|\\|$)/.test(ins)) txt += "{sayfa}";
            else if (ins.startsWith("NUMPAGES")) txt += "{toplam}";
          } else walk(c);
        }
      };
      walk(p);
      return txt;
    };

    const paras: XNode[] = [];
    const tables: XNode[] = [];
    flatten(root, paras, tables);

    const textParas: string[] = [];
    for (const p of paras) {
      const img = await paraImage(p);
      if (img && !r.image) {
        r.image = img.src;
        r.imageWidth = img.width;
        const jc = W(path(p, "w:pPr/w:jc"), "val");
        r.imageAlign = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : "left";
      }
      const txt = paraText(p);
      if (txt.trim()) textParas.push(txt);
    }
    if (textParas.length) {
      const first = textParas[0];
      const parts = first.split("\t");
      if (textParas.length === 1 && parts.length > 1) {
        if (parts.length === 2) {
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

    // tablo içine yerleştirilmiş antet / logo (çok yaygın): sütunlar sol-orta-sağ olur
    for (const t of tables) {
      const rowsT = kids(t, "w:tr");
      if (!rowsT.length) continue;
      const colsT: { texts: string[]; jc?: string; img?: { src: string; width: number } }[] = [];
      for (const tr of rowsT) {
        kids(tr, "w:tc").forEach((tc, ci) => {
          colsT[ci] ||= { texts: [] };
          const cp: XNode[] = [];
          const nested: XNode[] = [];
          flatten(tc, cp, nested);
          cp.forEach((p) => {
            const tx = paraText(p).replace(/\t/g, " ").trim();
            if (tx) {
              colsT[ci].texts.push(tx);
              colsT[ci].jc ||= W(path(p, "w:pPr/w:jc"), "val");
            }
          });
        });
      }
      // resimler (asenkron) — ilk satır hücrelerinde ara
      const imgs: ({ src: string; width: number } | undefined)[] = [];
      for (const tc of kids(rowsT[0], "w:tc")) {
        let found: { src: string; width: number } | undefined;
        const cp: XNode[] = [];
        flatten(tc, cp, []);
        for (const p of cp) {
          found = await paraImage(p);
          if (found) break;
        }
        imgs.push(found);
      }
      const n = colsT.length;
      const pos = (i: number): "left" | "center" | "right" => (n === 1 ? "left" : n === 2 ? (i === 0 ? "left" : "right") : i === 0 ? "left" : i === n - 1 ? "right" : "center");
      colsT.forEach((c, i) => {
        let where = pos(i);
        // hücre içi hizalama esas alınır (ör. sağ sütunda ortalı metin → ortada)
        if (c.texts.length && i > 0) {
          if (c.jc === "center") where = "center";
          else if (c.jc === "right" || c.jc === "end") where = "right";
        }
        const text = c.texts.join("\n");
        if (text) r[where] = r[where] ? r[where] + "\n" + text : text;
        const im = imgs[i];
        if (im && !r.image) {
          r.image = im.src;
          r.imageWidth = im.width;
          r.imageAlign = where;
        }
      });
    }
    // tam içerik: tablo, resim, hizalama, biçim korunarak (çift tıklayınca düzenlenebilir)
    try {
      const wrapper: XNode = { name: "w:body", attrs: {}, children: [] };
      const lift = (n: XNode) => {
        for (const c of kids(n)) {
          if (c.name === "w:sdt" || c.name === "w:sdtContent") lift(c);
          else wrapper.children.push(c);
        }
      };
      lift(root);
      const blocks = await importer.blocks(wrapper, rels, base);
      const hasContent = (b: JNode): boolean => b.type === "image" || b.type === "table" || (b.type === "text" && !!b.text?.trim()) || (b.content || []).some(hasContent);
      if (blocks.some(hasContent)) {
        // sondaki boş paragraflar da Word'de yükseklik kaplar; gövdenin başladığı yeri belirler
        r.blocks = blocks;
        if (importer.baseSize) r.fontSize = importer.baseSize;
      }
    } catch {
      /* eski alan modeli kullanılır */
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

  {
    const s0 = kids(body, "w:sectPr")[0];
    const sz0 = kid(s0, "w:pgSz"), mr0 = kid(s0, "w:pgMar");
    if (sz0 && mr0) {
      const pw = parseInt(W(sz0, "w") || "11906", 10), ph = parseInt(W(sz0, "h") || "16838", 10);
      const w0 = W(sz0, "orient") === "landscape" ? Math.max(pw, ph) : Math.min(pw, ph);
      imp.textWidthPx = (w0 - parseInt(W(mr0, "left") || "1417", 10) - parseInt(W(mr0, "right") || "1417", 10)) / 15;
    }
  }
  {
    const ss: XNode[] = [];
    for (const p of kids(body, "w:p")) { const sp = path(p, "w:pPr/w:sectPr"); if (sp) ss.push(sp); }
    for (const bs of kids(body, "w:sectPr")) ss.push(bs);
    imp.sectTypes = ss.map((x) => W(kid(x, "w:type"), "val") || "nextPage");
  }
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

  // çok bölümlü belgelerde (kapak + gövde) üst/alt bilgi, sayfa kenarlığı ve 'ilk sayfa farklı' ilk tanımlayan bölümden alınır
  const allSects: XNode[] = [];
  for (const p of kids(body, "w:p")) { const sp = path(p, "w:pPr/w:sectPr"); if (sp) allSects.push(sp); }
  for (const bs of kids(body, "w:sectPr")) allSects.push(bs);
  const hs: XNode | undefined = allSects.find((x) => kids(x, "w:headerReference").length || kids(x, "w:footerReference").length) || sect;
  const bs0: XNode | undefined = allSects.find((x) => kid(x, "w:pgBorders")) || sect;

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
      const g = (k: string, d: number) => Math.round(twipToCm(parseInt(W(mar, k) || String(d), 10)) * 1000) / 1000;
      page.margins = { top: Math.abs(g("top", 1417)), bottom: Math.abs(g("bottom", 1417)), left: g("left", 1417), right: g("right", 1417) };
      if (g("top", 1417) < 0) page.exactTop = true; // Word'de negatif üst boşluk = tam değer
      if (g("bottom", 1417) < 0) page.exactBottom = true;
      page.headerDistance = g("header", 708);
      page.footerDistance = g("footer", 708);
    }
    page.differentFirstPage = !!kid(hs, "w:titlePg");
    {
      const pb = kid(bs0, "w:pgBorders");
      const side = kid(pb, "w:top") || kid(pb, "w:left") || kid(pb, "w:bottom") || kid(pb, "w:right");
      const val = W(side, "val");
      if (pb && side && val && val !== "nil" && val !== "none") {
        const sz = parseInt(W(side, "sz") || "4", 10);
        const col = W(side, "color");
        const disp = W(pb, "display");
        page.border = {
          style: val === "double" ? "double" : val === "dashed" || val === "dashSmallGap" ? "dashed" : val === "dotted" ? "dotted" : val === "thick" ? "thick" : "single",
          widthPx: Math.max(1, Math.round((((val === "double" ? 3 : 1) * sz) / 8) * (96 / 72))),
          color: col && col !== "auto" ? "#" + col : "#000000",
          spacePt: parseInt(W(side, "space") || "24", 10),
          offsetFrom: W(pb, "offsetFrom") === "text" ? "text" : "page",
          display: disp === "firstPage" ? "firstPage" : disp === "notFirstPage" ? "notFirst" : "all",
        };
      }
    }
    const relsDoc = imp.rels;
    const refs = kids(hs, "w:headerReference");
    const frefs = kids(hs, "w:footerReference");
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
      if (!foot.blocks && hasNum(foot[col])) {
        pn.show = true;
        pn.position = ("footer-" + col) as any;
        pn.format = /\{toplam\}/.test(foot[col]) ? (/sayfa\s*\{sayfa\}/i.test(foot[col]) ? "Sayfa 1 / N" : "1 / N") : /sayfa\s*\{sayfa\}/i.test(foot[col]) ? "Sayfa 1" : /-\s*\{sayfa\}\s*-/.test(foot[col]) ? "- 1 -" : "1";
        foot[col] = "";
        break;
      }
    }
    if (!pn.show && !page.header.blocks) {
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
    {
      const st = W(kid(hs, "w:pgNumType"), "start");
      if (st !== undefined && !isNaN(parseInt(st, 10))) page.startPage = parseInt(st, 10);
    }
    // 'ilk sayfa farklı' işaretli ama ilk sayfa alt bilgisi tanımsızsa Word orayı boş bırakır
    if (page.differentFirstPage && !firstFooterRegion) page.firstFooterEmpty = true;
    if (page.differentFirstPage && firstFooterRegion) {
      const ff0 = firstFooterRegion;
      const empty = !(ff0.left || ff0.center || ff0.right || ff0.image || ff0.title || ff0.subtitle || (ff0.blocks && ff0.blocks.length));
      if (empty) page.firstFooterEmpty = true;
    }
    if (pn.show && page.differentFirstPage && firstFooterRegion) {
      const ff = firstFooterRegion;
      if (!hasNum(ff.left + ff.center + ff.right)) pn.excludeFirst = true;
    }
    if (page.differentFirstPage && !(page.firstHeader.left || page.firstHeader.center || page.firstHeader.right || page.firstHeader.image || page.firstHeader.blocks)) {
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

  // metin alanından taşan tabloları oranlayarak sığdır
  {
    const dims = PAGE_DIMS_CM[page.size] || [21, 29.7];
    const wcm = page.orientation === "landscape" ? dims[1] : dims[0];
    const textPx = (wcm - page.margins.left - page.margins.right) * 37.795;
    const fixT = (n: JNode) => {
      if (n.type === "table") {
        const first = n.content?.[0];
        const total = (first?.content || []).reduce((sum, c) => sum + ((c.attrs?.colwidth as number[] | undefined) || [0]).reduce((a, b) => a + (b || 0), 0), 0);
        const pagePx = wcm * 37.795 - 40;
        if (total > pagePx && textPx > 100) {
          const k = pagePx / total;
          for (const row of n.content || []) for (const c of row.content || []) if (c.attrs?.colwidth) c.attrs.colwidth = (c.attrs.colwidth as number[]).map((w) => Math.round(w * k));
        }
      }
      (n.content || []).forEach(fixT);
    };
    content.forEach(fixT);
  }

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
