import { convertCase } from "./textCase";
import { nextHeadNumber } from "./headNum";
import { regionOnPage } from "./regionPages";
import {
  AlignmentType,
  BorderStyle,
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  DeletedTextRun,
  Document,
  ExternalHyperlink,
  FootnoteReferenceRun,
  TextDirection,
  PageBorderDisplay,
  PageBorderOffsetFrom,
  LeaderType,
  Footer,
  Header,
  HeadingLevel,
  HeightRule,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  ImageRun,
  InsertedTextRun,
  LevelFormat,
  LineRuleType,
  PageBreak,
  LastRenderedPageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ParagraphChild,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  TextWrappingSide,
  TextWrappingType,
  VerticalAlign,
  VerticalPositionRelativeFrom,
  WidthType,
  Tab,
} from "docx";
import type { CondRule, JNode, PageSettings, Region, ReviewComment } from "../types";
import { dataUrlToBytes, imageSize } from "./imageUtil";
import { pageDims, cmToTwip, PX_PER_CM, defaultPageSettings } from "./units";
import { parseNumber, ruleMatches } from "./formula";
import type { ShapeAttrs } from "./shapes";

export interface ExportInput {
  title: string;
  doc: JNode;
  page: PageSettings;
  comments: ReviewComment[];
  rules: CondRule[];
  baseFont: string;
  baseSize: number;
  author: string;
  toc?: { level: number; text: string; page: number }[];
}

export interface Raster {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface ExportOptions {
  rasterizeShape?: (a: ShapeAttrs, text: string) => Promise<Raster | null>;
}

// ---------- yardımcılar ----------

export function cssColorToHex(c?: string | null): string | undefined {
  if (!c) return undefined;
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return m[1].toUpperCase();
  m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = s.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return [m[1], m[2], m[3]].map((x) => Math.min(255, parseInt(x, 10)).toString(16).padStart(2, "0")).join("").toUpperCase();
  return undefined;
}

export function toPt(size?: string | number | null): number | undefined {
  if (size === undefined || size === null || size === "") return undefined;
  if (typeof size === "number") return size;
  const m = String(size).match(/^([\d.]+)\s*(pt|px)?$/i);
  if (!m) return undefined;
  const v = parseFloat(m[1]);
  return (m[2] || "pt").toLowerCase() === "px" ? v * 0.75 : v;
}

export function firstFont(css?: string | null): string | undefined {
  if (!css) return undefined;
  const f = css.split(",")[0].replace(/["']/g, "").trim();
  return f || undefined;
}

const alignOf = (a?: string | null) =>
  a === "center" ? AlignmentType.CENTER : a === "right" ? AlignmentType.RIGHT : a === "justify" ? AlignmentType.JUSTIFIED : a === "left" ? AlignmentType.LEFT : undefined;

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

interface NumCfg {
  reference: string;
  levels: any[];
}

interface Ctx {
  input: ExportInput;
  numbering: NumCfg[];
  textWidthTw: number;
  raster: Map<JNode, Raster>;
  commentIds: Map<string, number>;
  pendingPageBreak: boolean;
  seq: number;
  footnotes: Record<number, { children: Paragraph[] }>;
  fnSeq: number;
  region?: boolean; // üst/alt bilgi içeriği yazılıyor: {sayfa} vb. alan olur
}

const BULLET_CHARS: Record<string, string> = { disc: "•", circle: "◦", square: "▪", dash: "–", arrow: "➤", check: "✓" };
const DEFAULT_BULLETS = ["•", "◦", "▪"];

function levelFor(style: string, level: number, start: number, leftTw: number): any {
  const base = { level, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: leftTw, hanging: 360 } } } } as any;
  const n = level + 1;
  const legalText = Array.from({ length: n }, (_, i) => `%${i + 1}`).join(".") + (level === 0 ? "." : "");
  switch (style) {
    case "decimal-paren":
      return { ...base, format: LevelFormat.DECIMAL, text: `%${n})`, start };
    case "lower-alpha":
      return { ...base, format: LevelFormat.LOWER_LETTER, text: `%${n}.`, start };
    case "lower-alpha-paren":
      return { ...base, format: LevelFormat.LOWER_LETTER, text: `%${n})`, start };
    case "upper-alpha":
      return { ...base, format: LevelFormat.UPPER_LETTER, text: `%${n}.`, start };
    case "upper-alpha-paren":
      return { ...base, format: LevelFormat.UPPER_LETTER, text: `%${n})`, start };
    case "lower-roman-paren":
      return { ...base, format: LevelFormat.LOWER_ROMAN, text: `%${n})`, start };
    case "upper-roman-paren":
      return { ...base, format: LevelFormat.UPPER_ROMAN, text: `%${n})`, start };
    case "lower-roman":
      return { ...base, format: LevelFormat.LOWER_ROMAN, text: `%${n}.`, start };
    case "upper-roman":
      return { ...base, format: LevelFormat.UPPER_ROMAN, text: `%${n}.`, start };
    case "legal":
      return { ...base, format: LevelFormat.DECIMAL, text: legalText, start: level === 0 ? start : 1 };
    case "outline": {
      const fmts = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
      return { ...base, format: fmts[level % 3], text: `%${n}.`, start: level === 0 ? start : 1 };
    }
    default:
      return { ...base, format: LevelFormat.DECIMAL, text: `%${n}.`, start };
  }
}

// ---------- satır içi ----------

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  underline?: { type: any };
  strike?: boolean;
  color?: string;
  size?: number;
  font?: string;
  shading?: { type: any; fill: string; color: string };
  superScript?: boolean;
  subScript?: boolean;
  allCaps?: boolean;
  smallCaps?: boolean;
}

function styleFromMarks(marks: JNode["marks"], extra?: { bold?: boolean; color?: string; bg?: string }): { style: RunStyle; link?: string; ins?: any; del?: any; comment?: string } {
  const s: RunStyle = {};
  let link: string | undefined;
  let ins: any;
  let del: any;
  let comment: string | undefined;
  for (const m of marks || []) {
    const a = m.attrs || {};
    switch (m.type) {
      case "bold":
        s.bold = true;
        break;
      case "italic":
        s.italics = true;
        break;
      case "underline":
        s.underline = { type: "single" };
        break;
      case "strike":
        s.strike = true;
        break;
      case "subscript":
        s.subScript = true;
        break;
      case "superscript":
        s.superScript = true;
        break;
      case "textStyle": {
        const c = cssColorToHex(a.color);
        if (c) s.color = c;
        const f = firstFont(a.fontFamily);
        if (f) s.font = f;
        const pt = toPt(a.fontSize);
        if (pt) s.size = Math.round(pt * 2);
        { const ls = toPt(a.letterSpacing); if (ls) (s as any).characterSpacing = Math.round(ls * 20); }
        if (a.textCase === "upper") s.allCaps = true;
        else if (a.textCase === "small") s.smallCaps = true;
        break;
      }
      case "highlight": {
        const c = cssColorToHex(a.color) || "FFFF00";
        s.shading = { type: ShadingType.CLEAR, fill: c, color: "auto" };
        break;
      }
      case "link":
        link = a.href;
        break;
      case "insertion":
        ins = a;
        break;
      case "deletion":
        del = a;
        break;
      case "comment":
        comment = a.commentId;
        break;
    }
  }
  if (extra?.bold) s.bold = true;
  if (extra?.color && !s.color) s.color = extra.color;
  if (extra?.bg && !s.shading) s.shading = { type: ShadingType.CLEAR, fill: extra.bg, color: "auto" };
  return { style: s, link, ins, del, comment };
}

function numId(ctx: Ctx, id: string): number {
  let n = ctx.commentIds.get(id);
  if (n === undefined) {
    n = ctx.commentIds.size;
    ctx.commentIds.set(id, n);
  }
  return n;
}

interface CellFx {
  bold?: boolean;
  color?: string;
  bg?: string;
}

function inlineChildren(nodes: JNode[] | undefined, ctx: Ctx, fx?: CellFx): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  let openComment: string | undefined;
  const closeComment = () => {
    if (openComment !== undefined) {
      const id = numId(ctx, openComment);
      out.push(new CommentRangeEnd(id));
      out.push(new TextRun({ children: [new CommentReference(id)] }));
      openComment = undefined;
    }
  };

  for (let n of nodes || []) {
    if (n.type === "image") {
      out.push(imageRun(n));
      continue;
    }
    if (n.type === "footnote") {
      const id = ++ctx.fnSeq;
      ctx.footnotes[id] = { children: [new Paragraph({ children: [new TextRun({ text: String(n.attrs?.text ?? "") })] })] };
      out.push(new FootnoteReferenceRun(id));
      continue;
    }
    if (n.type === "tableRef") n = { type: "text", text: String(n.attrs?.text ?? "") };
    if (n.type === "hardBreak") {
      out.push(new TextRun({ break: 1 }));
      continue;
    }
    if (n.type !== "text" || n.text === undefined) continue;
    { // küçük harf / sözcük başı büyük görünümü Word karşılığı olmadığından metne işlenir
      const tc = (n.marks || []).find((m) => m.type === "textStyle" && (m.attrs?.textCase === "lower" || m.attrs?.textCase === "title"))?.attrs?.textCase;
      if (tc) n = { ...n, text: convertCase(n.text, tc as any, { atStart: true }) };
    }
    const { style, link, ins, del, comment } = styleFromMarks(n.marks, fx);
    if (comment !== openComment) {
      closeComment();
      if (comment !== undefined) {
        out.push(new CommentRangeStart(numId(ctx, comment)));
        openComment = comment;
      }
    }
    if (ctx.region && /\{(sayfa|toplam|tarih|baslik)\}/i.test(n.text)) {
      const re = /\{(sayfa|toplam|tarih|baslik)\}/gi;
      let last = 0;
      let m: RegExpExecArray | null;
      const txt = n.text;
      while ((m = re.exec(txt))) {
        if (m.index > last) out.push(mkRun({ ...style, text: txt.slice(last, m.index) } as any, ins, del, ctx));
        const k = m[1].toLowerCase();
        if (k === "sayfa") out.push(new TextRun({ ...style, children: [PageNumber.CURRENT] } as any));
        else if (k === "toplam") out.push(new TextRun({ ...style, children: [PageNumber.TOTAL_PAGES] } as any));
        else if (k === "tarih") out.push(new TextRun({ ...style, text: new Date().toLocaleDateString("tr-TR") } as any));
        else out.push(new TextRun({ ...style, text: ctx.input.title.replace(/\.[^.]+$/, "") } as any));
        last = m.index + m[0].length;
      }
      if (last < txt.length) out.push(mkRun({ ...style, text: txt.slice(last) } as any, ins, del, ctx));
      continue;
    }
    const parts = n.text.split("\t");
    const runs: ParagraphChild[] = [];
    parts.forEach((part, i) => {
      if (i > 0) runs.push(mkRun({ ...style, children: [new Tab()] } as any, ins, del, ctx));
      if (part) runs.push(mkRun({ ...style, text: part } as any, ins, del, ctx));
    });
    if (link) out.push(new ExternalHyperlink({ link, children: runs as any }));
    else out.push(...runs);
  }
  closeComment();
  return out;
}

function mkRun(opts: any, ins: any, del: any, ctx: Ctx): ParagraphChild {
  if (del) return new DeletedTextRun({ ...opts, id: ++ctx.seq, author: del.author || "Yazar", date: del.date || new Date().toISOString() });
  if (ins) return new InsertedTextRun({ ...opts, id: ++ctx.seq, author: ins.author || "Yazar", date: ins.date || new Date().toISOString() });
  return new TextRun(opts);
}

// ---------- bloklar ----------

function paragraphOpts(node: JNode, extra: { numbering?: { reference: string; level: number }; left?: number } = {}): any {
  const a = node.attrs || {};
  const o: any = {};
  const al = alignOf(a.textAlign);
  if (al) o.alignment = al;
  const sp: any = {};
  if (a.lineHeight) {
    const isPt = /pt$/.test(String(a.lineHeight));
    const v = parseFloat(a.lineHeight);
    if (Number.isFinite(v) && v > 0) {
      sp.line = Math.round(isPt ? v * 20 : v * 240);
      sp.lineRule = isPt ? LineRuleType.AT_LEAST : LineRuleType.AUTO;
    }
  }
  if (a.spaceAfter !== null && a.spaceAfter !== undefined) sp.after = Math.round(Number(a.spaceAfter) * 20);
  if (a.spaceBefore !== null && a.spaceBefore !== undefined) sp.before = Math.round(Number(a.spaceBefore) * 20);
  if (Object.keys(sp).length) o.spacing = sp;
  const left = (a.indent ? Math.round(parseFloat(a.indent) * 567) : 0) + (extra.left || 0);
  const first = a.firstLine ? Math.round(parseFloat(a.firstLine) * 567) : 0;
  const right = a.indentRight ? Math.round(parseFloat(a.indentRight) * 567) : 0;
  if (left || first || right) o.indent = { left: left || undefined, right: right || undefined, ...(first < 0 ? { hanging: -first } : { firstLine: first || undefined }) };
  if (a.__pbb) o.pageBreakBefore = true;
  if (a.keepNext) o.keepNext = true;
  if (a.keepLines) o.keepLines = true;
  if (a.markSize) o.run = { size: Math.round(Number(a.markSize) * 2) };
  if (extra.numbering) o.numbering = extra.numbering;
  return o;
}

/** Word'ün sayfa başlangıcı ipucu dosyada korunur; yeniden açınca aynı yerden sayfa başlar. */
const pageHint = (n: JNode): ParagraphChild[] => (n.attrs?.wbreak === 0 && n.content?.length ? [new TextRun({ children: [new LastRenderedPageBreak()] } as any)] : []);

function cellText(n: JNode): string {
  if (n.type === "text") return n.text || "";
  return (n.content || []).map(cellText).join(n.type === "paragraph" ? "" : " ");
}

async function blocks(nodes: JNode[] | undefined, ctx: Ctx, opts: { fx?: CellFx; listLeft?: number } = {}): Promise<(Paragraph | Table)[]> {
  const out: (Paragraph | Table)[] = [];
  const all = nodes || [];
  for (let i = 0; i < all.length; i++) {
    const node = all[i];
    // [paragraf][sayfa sonu][paragraf] ve biri boşsa: Word'deki gibi tek paragraf içinde sayfa sonu (fazladan boş satır/sayfa oluşmaz)
    const nx = all[i + 2];
    if (!ctx.pendingPageBreak && node.type === "paragraph" && all[i + 1]?.type === "pageBreak" && nx?.type === "paragraph" && (!node.content?.length || !nx.content?.length)) {
      const o = paragraphOpts(node.content?.length ? node : nx.content?.length ? nx : node, { left: opts.listLeft });
      out.push(new Paragraph({ ...o, children: [...inlineChildren(node.content, ctx, opts.fx), new PageBreak(), ...inlineChildren(nx.content, ctx, opts.fx)] }));
      i += 2;
      continue;
    }
    // iki tablo arka arkaya gelirse Word birleştirir: araya yer kaplamayan gizli paragraf konur
    if (node.type === "table" && out[out.length - 1] instanceof Table)
      out.push(new Paragraph({ spacing: { line: 2, lineRule: LineRuleType.EXACT, before: 0, after: 0 }, run: { size: 2, vanish: true }, children: [] } as any));
    out.push(...(await block(node, ctx, opts)));
  }
  return out;
}

/** Word'den gelen numaralandırma: tanım bir kez yazılır, paragraflar ona bağlanır (A.1. gibi etiketler korunur). */
function wordNum(I: any, ctx: Ctx): { numbering: { reference: string; level: number }; indent: any; tabStops?: any[] } {
  const reg: Map<string, any> = ((ctx as any).wnum ||= new Map());
  let d = reg.get(I.id);
  const F: Record<string, any> = { lowerLetter: LevelFormat.LOWER_LETTER, upperLetter: LevelFormat.UPPER_LETTER, lowerRoman: LevelFormat.LOWER_ROMAN, upperRoman: LevelFormat.UPPER_ROMAN, bullet: LevelFormat.BULLET, none: LevelFormat.NONE };
  if (!d) {
    d = { reference: `wnum-${reg.size + 1}`, levels: I.texts.map((t: string, k: number) => ({ level: k, format: F[I.fmts[k]] || LevelFormat.DECIMAL, text: I.fmts[k] === "bullet" ? "•" : t || `%${k + 1}.`, start: I.starts[k] ?? 1, alignment: AlignmentType.LEFT })) };
    reg.set(I.id, d);
    ctx.numbering.push(d);
  }
  const L = d.levels[I.lvl];
  if (L && !L.done) {
    L.done = true;
    if (I.bullet) L.text = I.bullet;
    L.style = { run: { bold: !!I.b, italics: !!I.i, ...(I.sz ? { size: Math.round(I.sz * 2) } : {}), ...(I.color && cssColorToHex(I.color) ? { color: cssColorToHex(I.color) } : {}) }, paragraph: { indent: { left: Math.round((I.left || 0) * 15), ...(I.first < 0 ? { hanging: Math.round(-I.first * 15) } : { firstLine: Math.round(I.first * 15) }) } } };
  }
  const left = Math.round((I.left || 0) * 15), first = Math.round(I.first * 15);
  return {
    numbering: { reference: d.reference, level: I.lvl },
    indent: { left, ...(first < 0 ? { hanging: -first } : { firstLine: first }) },
    ...(first >= 0 && I.gap ? { tabStops: [{ type: TabStopType.LEFT, position: left + first + Math.round(I.gap * 15) }] } : {}),
  };
}

async function block(node: JNode, ctx: Ctx, opts: { fx?: CellFx; listLeft?: number } = {}): Promise<(Paragraph | Table)[]> {
  const pb = ctx.pendingPageBreak;
  ctx.pendingPageBreak = false;
  const withBreak = (o: any) => (pb ? { ...o, pageBreakBefore: true } : o);

  switch (node.type) {
    case "paragraph": {
      const o = paragraphOpts(node, { left: opts.listLeft });
      return [new Paragraph(withBreak({ ...o, children: [...pageHint(node), ...inlineChildren(node.content, ctx, opts.fx)] }))];
    }
    case "heading": {
      const lvl = Math.min(6, Math.max(1, node.attrs?.level || 1));
      const o = paragraphOpts(node);
      const kids = inlineChildren(node.content, ctx, opts.fx);
      if (node.attrs?.numStyle && !ctx.region) {
        const hc: number[] = ((ctx as any).hc ||= [0, 0, 0]);
        const num = nextHeadNumber(hc, lvl, node.attrs.numStyle);
        if (num) kids.unshift(new TextRun({ text: num + " " }));
      }
      if (node.attrs?.num) Object.assign(o, wordNum(node.attrs.num, ctx));
      if (node.attrs?.asIs) {
        // belgenin kendi biçimi: başlık stili yerine ana hat düzeyi (içindekiler yine çalışır)
        return [new Paragraph(withBreak({ ...o, outlineLevel: lvl - 1, children: kids }))];
      }
      return [new Paragraph(withBreak({ ...o, heading: HEADINGS[lvl - 1], children: kids }))];
    }
    case "toc": {
      let entries = ctx.input.toc;
      if (!entries) {
        entries = [];
        const max = node.attrs?.maxLevel || 3;
        const walk = (n: JNode) => {
          if (n.type === "heading" && (n.attrs?.level || 1) <= max) entries!.push({ level: n.attrs?.level || 1, text: (n.content || []).map((c) => c.text || "").join(""), page: 0 });
          else (n.content || []).forEach(walk);
        };
        walk(ctx.input.doc as JNode);
      }
      const A: any = node.attrs || {};
      const fmt: any = {};
      if (A.fontFamily) fmt.font = A.fontFamily;
      if (A.fontSize) fmt.size = Math.round(Number(A.fontSize) * 2);
      if (A.color) fmt.color = String(A.color).replace("#", "");
      const lineSp: any = A.lineHeight ? { line: Math.round(Number(A.lineHeight) * 240), lineRule: "auto" } : {};
      const boldSet = new Set(String(A.boldLevels ?? "1").split(",").map((x) => Number(x.trim())).filter(Boolean));
      const al = A.titleAlign === "left" ? AlignmentType.LEFT : A.titleAlign === "right" ? AlignmentType.RIGHT : AlignmentType.CENTER;
      const out: Paragraph[] = [new Paragraph(withBreak({ alignment: al, spacing: { after: 120, ...lineSp }, children: [new TextRun({ text: String(A.title || "İÇİNDEKİLER"), bold: true, ...fmt })] }))];
      const leader = A.leader === "none" ? LeaderType.NONE : A.leader === "line" ? LeaderType.UNDERSCORE : LeaderType.DOT;
      const showPage = A.showPage !== false;
      const indEm = A.levelIndent === undefined || A.levelIndent === null ? 1.2 : Number(A.levelIndent);
      const ptSize = Number(A.fontSize) || 11;
      for (const e of entries) {
        if (e.level > (A.maxLevel || 3)) continue;
        const bold = boldSet.has(e.level);
        out.push(new Paragraph({
          tabStops: showPage ? [{ type: TabStopType.RIGHT, position: ctx.textWidthTw, leader }] : [],
          indent: { left: Math.round((e.level - 1) * indEm * ptSize * 20) },
          spacing: { after: 40 + Math.round((Number(A.rowGap) || 0) * 20), ...lineSp },
          children: [new TextRun({ text: e.text, bold, ...fmt }), ...(showPage ? [new TextRun({ children: [new Tab(), e.page ? String(e.page) : ""], ...fmt })] : [])],
        }));
      }
      return out;
    }
    case "pageBreak": {
      ctx.pendingPageBreak = true;
      return [];
    }
    case "horizontalRule":
      return [new Paragraph(withBreak({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "808080", space: 1 } }, children: [] }))];
    case "blockquote": {
      const inner = await blocks(node.content, ctx, { ...opts, listLeft: (opts.listLeft || 0) + 567 });
      return inner;
    }
    case "codeBlock": {
      const text = (node.content || []).map((c) => c.text || "").join("");
      return text.split("\n").map(
        (ln, i) =>
          new Paragraph(
            withBreak(i === 0 ? { shading: { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" }, children: [new TextRun({ text: ln, font: "Courier New", size: 20 })] } : { shading: { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" }, children: [new TextRun({ text: ln, font: "Courier New", size: 20 })] })
          )
      );
    }
    case "bulletList":
    case "orderedList":
      return list(node, ctx, 0, undefined, opts);
    case "table": {
      if (!pb) return [await table(node, ctx)];
      // tablodan önceki sayfa sonu: ilk hücrenin ilk paragrafına "önce sayfa sonu" yazılır (fazladan boş satır oluşmaz)
      const copy: JNode = JSON.parse(JSON.stringify(node));
      let done = false;
      const mark = (n: JNode) => { if (done) return; if (n.type === "paragraph" || n.type === "heading") { n.attrs = { ...(n.attrs || {}), __pbb: true }; done = true; return; } (n.content || []).forEach(mark); };
      mark(copy);
      return [await table(copy, ctx)];
    }
    case "image":
      return [imageParagraph(node, ctx, withBreak)];
    case "shape":
      return [shapeParagraph(node, ctx, withBreak)];
    default:
      return [];
  }
}

// --- listeler ---

interface ListAnc {
  ref: string;
  style: string;
  baseDepth: number;
}

async function list(node: JNode, ctx: Ctx, depth: number, anc: ListAnc | undefined, opts: { fx?: CellFx; listLeft?: number }): Promise<(Paragraph | Table)[]> {
  const ordered = node.type === "orderedList";
  const rawStyle: string | undefined = node.attrs?.listStyle || undefined;
  let style = rawStyle || (ordered ? "decimal" : "");
  // çok düzeyli stiller alt listelere aktarılır (CSS ile aynı davranış)
  let ref: string;
  let level: number;
  let sharedAnc = anc;
  if (ordered && anc && (anc.style === "legal" || anc.style === "outline")) {
    style = anc.style;
    ref = anc.ref;
    level = depth - anc.baseDepth;
  } else {
    const start = ordered ? Number(node.attrs?.start) || 1 : 1;
    ref = `list-${ctx.numbering.length + 1}`;
    const leftTw = 720 + depth * 540 + (opts.listLeft || 0);
    const levels: any[] = [];
    if (ordered) {
      const multi = style === "legal" || style === "outline";
      for (let l = 0; l < (multi ? 9 : 1); l++) levels.push(levelFor(style, l, l === 0 ? start : 1, 720 + (multi ? l : 0) * 540 + (opts.listLeft || 0)));
      if (!multi) levels[0] = levelFor(style, 0, start, leftTw);
      if (multi) sharedAnc = { ref, style, baseDepth: depth };
      else sharedAnc = undefined;
    } else {
      const ch = BULLET_CHARS[style] || DEFAULT_BULLETS[depth % 3];
      levels.push({ level: 0, format: LevelFormat.BULLET, text: ch, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: leftTw, hanging: 360 } } } });
      sharedAnc = undefined;
    }
    ctx.numbering.push({ reference: ref, levels });
    level = 0;
  }

  const out: (Paragraph | Table)[] = [];
  for (const item of node.content || []) {
    let first = true;
    for (const child of item.content || []) {
      if (child.type === "bulletList" || child.type === "orderedList") {
        out.push(...(await list(child, ctx, depth + 1, sharedAnc, opts)));
      } else if (child.type === "paragraph" && first) {
        const o = paragraphOpts(child);
        const pb = ctx.pendingPageBreak;
        ctx.pendingPageBreak = false;
        const wn = item.attrs?.num ? wordNum(item.attrs.num, ctx) : null;
        if (wn) out.push(new Paragraph({ ...o, ...wn, indent: { ...wn.indent, ...(o.indent?.right ? { right: o.indent.right } : {}) }, ...(pb ? { pageBreakBefore: true } : {}), children: [...pageHint(child), ...inlineChildren(child.content, ctx, opts.fx)] }));
        else out.push(new Paragraph({ ...o, ...(pb ? { pageBreakBefore: true } : {}), numbering: { reference: ref, level }, children: inlineChildren(child.content, ctx, opts.fx) }));
        first = false;
      } else {
        out.push(...(await block(child, ctx, { ...opts, listLeft: (opts.listLeft || 0) + 720 + depth * 540 })));
        first = false;
      }
    }
  }
  return out;
}

// --- tablo ---

async function table(node: JNode, ctx: Ctx): Promise<Table> {
  const rowsJ = node.content || [];
  const cols = Math.max(1, (rowsJ[0]?.content || []).reduce((s, c) => s + (c.attrs?.colspan || 1), 0));
  const widthsPx: (number | undefined)[] = Array(cols).fill(undefined);

  // her satırdaki hücrelerin sütun konumunu rowspan'ı hesaba katarak bul
  const occupied: boolean[][] = rowsJ.map(() => Array(cols).fill(false));
  const placed: { r: number; c: number; cell: JNode }[] = [];
  rowsJ.forEach((row, r) => {
    let c = 0;
    for (const cell of row.content || []) {
      while (c < cols && occupied[r][c]) c++;
      const cs = cell.attrs?.colspan || 1;
      const rs = cell.attrs?.rowspan || 1;
      for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) if (occupied[r + dr]) occupied[r + dr][c + dc] = true;
      const cw: number[] | null = cell.attrs?.colwidth;
      if (cw && cw.length) cw.forEach((w, k) => { if (w && c + k < cols && widthsPx[c + k] === undefined) widthsPx[c + k] = w; });
      placed.push({ r, c, cell });
      c += cs;
    }
  });

  const textPx = ctx.textWidthTw / 15;
  const known = widthsPx.filter((w): w is number => !!w);
  const unknownCount = cols - known.length;
  const knownSum = known.reduce((a, b) => a + b, 0);
  const fill = unknownCount > 0 ? Math.max(40, (textPx - knownSum) / unknownCount) : 0;
  let colPx = widthsPx.map((w) => w ?? fill);
  const sum = colPx.reduce((a, b) => a + b, 0);
  if (sum > textPx * 1.12) colPx = colPx.map((w) => (w * textPx) / sum);
  const colTw = colPx.map((w) => Math.round(w * 15));

  const trs: TableRow[] = [];
  for (let r = 0; r < rowsJ.length; r++) {
    const cells: TableCell[] = [];
    for (const p of placed.filter((x) => x.r === r)) {
      const { cell, c } = p;
      const a = cell.attrs || {};
      const cs = a.colspan || 1;
      const isHead = cell.type === "tableHeader";
      const text = cellText(cell).trim();
      const num = parseNumber(text);
      const fx: CellFx = {};
      if (isHead) fx.bold = true;
      for (const rule of ctx.input.rules) {
        if (num !== null && ruleMatches(rule.op, rule.value, num)) {
          if (rule.color) fx.color = cssColorToHex(rule.color);
          if (rule.bold) fx.bold = true;
          if (rule.bg) fx.bg = cssColorToHex(rule.bg);
        }
      }
      const bgHex = fx.bg || cssColorToHex(a.background) || (isHead ? "F3F4F6" : undefined);
      let inner = await blocks(cell.content, ctx, { fx: { bold: fx.bold, color: fx.color } });
      if (inner.length === 0 || inner[inner.length - 1] instanceof Table) inner.push(new Paragraph({ children: [] }));
      const cssB = (v?: string): any => {
        if (!v || v === "none") return { style: BorderStyle.NONE, size: 0, color: "auto" };
        const m = v.match(/([\d.]+)px\s+(\w+)\s+(#[0-9a-fA-F]{3,8}|\w+)/);
        if (!m) return { style: BorderStyle.SINGLE, size: 4, color: "000000" };
        return { style: m[2] === "double" ? BorderStyle.DOUBLE : m[2] === "dashed" ? BorderStyle.DASHED : m[2] === "dotted" ? BorderStyle.DOTTED : BorderStyle.SINGLE, size: Math.max(2, Math.round(parseFloat(m[1]) * 6)), color: cssColorToHex(m[3]) || "000000" };
      };
      const bw = a.borderWidth === undefined || a.borderWidth === null || a.borderWidth === "" ? 1 : Number(a.borderWidth);
      const bcol = cssColorToHex(a.borderColor) || "A0A0A0";
      const border = bw <= 0 ? { style: BorderStyle.NONE, size: 0, color: "auto" } : { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(bw * 6)), color: bcol };
      let w = 0;
      for (let k = 0; k < cs; k++) w += colTw[c + k] ?? 0;
      cells.push(
        new TableCell({
          children: inner as any,
          width: { size: Math.max(w, 200), type: WidthType.DXA },
          columnSpan: cs > 1 ? cs : undefined,
          rowSpan: (a.rowspan || 1) > 1 ? a.rowspan : undefined,
          shading: bgHex ? { type: ShadingType.CLEAR, fill: bgHex, color: "auto" } : undefined,
          ...(a.textDir === "tb" ? { textDirection: TextDirection.TOP_TO_BOTTOM_RIGHT_TO_LEFT } : a.textDir === "bt" ? { textDirection: TextDirection.BOTTOM_TO_TOP_LEFT_TO_RIGHT } : {}),
          verticalAlign: a.vAlign === "middle" || a.vAlign === "center" ? VerticalAlign.CENTER : a.vAlign === "bottom" ? VerticalAlign.BOTTOM : undefined,
          borders: a.borders ? { top: cssB(a.borders.top), bottom: cssB(a.borders.bottom), left: cssB(a.borders.left), right: cssB(a.borders.right) } : { top: border, bottom: border, left: border, right: border },
          ...(a.padding
            ? (() => {
                const pv = String(a.padding).split(/\s+/).map((x) => parseFloat(x) * 15 || 0);
                const hb = (v?: string) => (a.borders && v && v !== "none" ? Math.max(1, parseFloat(v) || 0) * 7.5 : 0); // içe aktarırken düşülen yarım kenarlık
                const [t, r2, b2, l] = [pv[0] ?? 0, pv[1] ?? pv[0] ?? 0, pv[2] ?? pv[0] ?? 0, pv[3] ?? pv[1] ?? pv[0] ?? 0];
                return { margins: { top: Math.round(t), bottom: Math.round(b2), left: Math.round(l + hb(a.borders?.left) - 1), right: Math.round(r2 + hb(a.borders?.right) - 1) } };
              })()
            : {}),
        } as any)
      );
    }
    const isHeaderRow = r === 0 && (rowsJ[r].content || []).length > 0 && (rowsJ[r].content || []).every((c) => c.type === "tableHeader");
    trs.push(new TableRow({ children: cells, ...(isHeaderRow ? { tableHeader: true } : {}), ...(rowsJ[r].attrs?.cantSplit ? { cantSplit: true } : {}), ...(rowsJ[r].attrs?.height ? { height: { value: Math.round(Number(rowsJ[r].attrs!.height) * 15), rule: rowsJ[r].attrs?.exact ? HeightRule.EXACT : HeightRule.ATLEAST } } : {}) }));
  }
  return new Table({
    rows: trs,
    columnWidths: colTw,
    width: { size: colTw.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    ...(node.attrs?.align === "center" ? { alignment: AlignmentType.CENTER } : node.attrs?.align === "right" ? { alignment: AlignmentType.RIGHT } : {}),
    ...(node.attrs?.indent && !node.attrs?.align ? { indent: { size: Math.round(Number(node.attrs.indent) * 15), type: WidthType.DXA } } : {}),
  });
}

// --- görsel & şekil ---

const IMG_TYPES: Record<string, "png" | "jpg" | "gif" | "bmp"> = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/bmp": "bmp" };

function imageRun(node: JNode): ParagraphChild {
  const a = node.attrs || {};
  const parsed = typeof a.src === "string" ? dataUrlToBytes(a.src) : null;
  const type = parsed ? IMG_TYPES[parsed.mime] : undefined;
  if (!parsed || !type) return new TextRun({ text: "[Görsel]", italics: true, color: "888888" });
  const dims = imageSize(parsed.bytes);
  const width = Math.max(10, Math.round(Number(a.width) || dims?.width || 300));
  const ratio = dims ? dims.height / dims.width : Number(a.height) && Number(a.width) ? Number(a.height) / Number(a.width) : 0.66;
  const height = Math.max(10, Math.round(width * ratio));
  const align = a.align as string | undefined;
  const floating =
    align === "float-left" || align === "float-right"
      ? {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.MARGIN, align: align === "float-left" ? HorizontalPositionAlign.LEFT : HorizontalPositionAlign.RIGHT },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
          wrap: { type: TextWrappingType.SQUARE, side: TextWrappingSide.BOTH_SIDES },
          margins: { left: 114300, right: 114300, top: 0, bottom: 0 },
        }
      : undefined;
  return new ImageRun({
    type,
    data: parsed.bytes,
    transformation: { width, height, rotation: a.rotate ? Number(a.rotate) : undefined },
    floating,
    altText: { title: a.alt || "Görsel", description: a.alt || "Görsel", name: "Görsel" },
  } as any);
}

function imageParagraph(node: JNode, ctx: Ctx, withBreak: (o: any) => any): Paragraph {
  return new Paragraph(withBreak({ children: [imageRun(node)] }));
}

function shapeParagraph(node: JNode, ctx: Ctx, withBreak: (o: any) => any): Paragraph {
  const a = node.attrs || {};
  const text = (node.content || []).map((c) => c.text || "").join("");
  const r = ctx.raster.get(node);
  const al = a.align === "center" ? AlignmentType.CENTER : a.align === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT;
  if (!r) return new Paragraph(withBreak({ alignment: al, children: [new TextRun({ text: text ? `[${text}]` : "[Şekil]", italics: true })] }));
  return new Paragraph(
    withBreak({ alignment: al, children: [new ImageRun({ type: "png", data: r.data, transformation: { width: Number(a.width) || r.width, height: Number(a.height) || r.height }, altText: { title: "Şekil", description: text || "Şekil", name: "Şekil" } } as any)] })
  );
}

// ---------- üst / alt bilgi ----------

function numberingTemplate(fmt: PageSettings["numbering"]["format"]): string {
  switch (fmt) {
    case "Sayfa 1":
      return "Sayfa {sayfa}";
    case "1 / N":
      return "{sayfa} / {toplam}";
    case "Sayfa 1 / N":
      return "Sayfa {sayfa} / {toplam}";
    case "- 1 -":
      return "- {sayfa} -";
    default:
      return "{sayfa}";
  }
}

function tokenRuns(text: string, title: string, size: number, color?: string): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  const re = /\{(sayfa|toplam|tarih|baslik)\}/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  const base = { size: Math.round(size * 2), color: cssColorToHex(color) };
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ ...base, text: text.slice(last, m.index) }));
    const k = m[1].toLowerCase();
    if (k === "sayfa") out.push(new TextRun({ ...base, children: [PageNumber.CURRENT] }));
    else if (k === "toplam") out.push(new TextRun({ ...base, children: [PageNumber.TOTAL_PAGES] }));
    else if (k === "tarih") out.push(new TextRun({ ...base, text: new Date().toLocaleDateString("tr-TR") }));
    else out.push(new TextRun({ ...base, text: title.replace(/\.[^.]+$/, "") }));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(new TextRun({ ...base, text: text.slice(last) }));
  return out;
}

function regionIsEmpty(r: Region): boolean {
  return !r.left && !r.center && !r.right && !r.image && !r.title && !r.subtitle;
}

function regionParagraphs(region: Region, injectNumber: { col: "left" | "center" | "right"; text: string } | null, input: ExportInput, textWidthTw: number): Paragraph[] {
  const out: Paragraph[] = [];
  const title = input.title;
  if (region.image) {
    const parsed = dataUrlToBytes(region.image);
    const type = parsed ? IMG_TYPES[parsed.mime] : undefined;
    if (parsed && type) {
      const d = imageSize(parsed.bytes);
      const w = Math.max(10, Math.round(region.imageWidth || 120));
      const h = Math.max(10, Math.round(w * (d ? d.height / d.width : 0.5)));
      out.push(
        new Paragraph({
          alignment: region.imageAlign === "center" ? AlignmentType.CENTER : region.imageAlign === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT,
          children: [new ImageRun({ type, data: parsed.bytes, transformation: { width: w, height: h }, altText: { title: "Amblem", description: "Amblem", name: "Amblem" } } as any)],
        })
      );
    }
  }
  if (region.title) {
    out.push(new Paragraph({ alignment: alignOf(region.titleAlign), children: tokenRuns(region.title, title, region.fontSize + 3, region.color).map((c) => c) , spacing: { after: 20 } }));
  }
  if (region.subtitle) {
    for (const ln of region.subtitle.split("\n")) out.push(new Paragraph({ alignment: alignOf(region.titleAlign), children: tokenRuns(ln, title, region.fontSize, region.color), spacing: { after: 20 } }));
  }
  const cols = { left: region.left || "", center: region.center || "", right: region.right || "" };
  if (injectNumber) cols[injectNumber.col] = cols[injectNumber.col] ? cols[injectNumber.col] + "\n" + injectNumber.text : injectNumber.text;
  if (cols.left || cols.center || cols.right) {
    const L = cols.left.split("\n");
    const C = cols.center.split("\n");
    const R = cols.right.split("\n");
    const n = Math.max(L.length, C.length, R.length);
    for (let i = 0; i < n; i++) {
      const children: ParagraphChild[] = [...tokenRuns(L[i] || "", title, region.fontSize, region.color)];
      if (C[i] || R[i]) {
        children.push(new TextRun({ children: [new Tab()] }));
        children.push(...tokenRuns(C[i] || "", title, region.fontSize, region.color));
      }
      if (R[i]) {
        children.push(new TextRun({ children: [new Tab()] }));
        children.push(...tokenRuns(R[i], title, region.fontSize, region.color));
      }
      out.push(
        new Paragraph({
          children,
          spacing: { after: 0 },
          tabStops: [
            { type: TabStopType.CENTER, position: Math.round(textWidthTw / 2) },
            { type: TabStopType.RIGHT, position: textWidthTw },
          ],
        })
      );
    }
  }
  return out;
}

// ---------- ana giriş ----------

export async function buildDocx(input: ExportInput, opts: ExportOptions = {}): Promise<Document> {
  const page = input.page || defaultPageSettings();
  const dims = pageDims(page);
  const textWidthTw = cmToTwip(dims.w - page.margins.left - page.margins.right);

  const ctx: Ctx = { input, numbering: [], textWidthTw, raster: new Map(), commentIds: new Map(), pendingPageBreak: false, seq: 0, footnotes: {}, fnSeq: 0 };

  // şekilleri önceden rasterize et
  if (opts.rasterizeShape) {
    const shapes: JNode[] = [];
    const walk = (n: JNode) => {
      if (n.type === "shape") shapes.push(n);
      (n.content || []).forEach(walk);
    };
    walk(input.doc as JNode);
    for (const s of shapes) {
      const a = s.attrs as ShapeAttrs;
      const text = (s.content || []).map((c) => c.text || "").join("");
      try {
        const r = await opts.rasterizeShape(a, text);
        if (r) ctx.raster.set(s, r);
      } catch {
        /* şekil metin olarak yazılır */
      }
    }
  }

  const doc = (typeof input.doc === "string" ? { type: "doc", content: [] } : input.doc) as JNode;
  let children = await blocks(doc.content, ctx);
  if (ctx.pendingPageBreak) children.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  if (!children.length) children = [new Paragraph({ children: [] })];

  // üst / alt bilgi
  const n = page.numbering;
  const firstTitle = page.differentFirstPage;
  const regionContent = async (region: Region, inj: { col: "left" | "center" | "right"; text: string } | null): Promise<(Paragraph | Table)[]> => {
    if (!region.blocks || !region.blocks.length) return regionParagraphs(region, inj, input, textWidthTw);
    ctx.region = true;
    try {
      const out = await blocks(region.blocks, ctx);
      if (inj) out.push(new Paragraph({ alignment: alignOf(inj.col), children: tokenRuns(inj.text, input.title, region.fontSize, region.color) }));
      return out;
    } finally {
      ctx.region = false;
    }
  };
  const makeHeader = async (region: Region, withNum: boolean) => {
    const inj = withNum && n.show && n.position.startsWith("header") ? { col: n.position.split("-")[1] as "left" | "center" | "right", text: numberingTemplate(n.format) } : null;
    const ps = await regionContent(region, inj);
    return ps.length ? new Header({ children: ps as any }) : undefined;
  };
  const makeFooter = async (region: Region, withNum: boolean) => {
    const inj = withNum && n.show && n.position.startsWith("footer") ? { col: n.position.split("-")[1] as "left" | "center" | "right", text: numberingTemplate(n.format) } : null;
    const ps = await regionContent(region, inj);
    return ps.length ? new Footer({ children: ps as any }) : undefined;
  };
  // hangi sayfalarda: 1., 2., 3. sayfa örnekleriyle ilk/çift/varsayılan üst-alt bilgi türleri belirlenir
  const pgH = page.header.pages || "all", pgF = page.footer.pages || "all";
  const needEven = [pgH, pgF].some((x) => x === "odd" || x === "even");
  const titlePage = firstTitle || n.excludeFirst || [pgH, pgF].some((x) => x === "notFirst" || x === "firstOnly");
  const emptyH = () => new Header({ children: [new Paragraph({ children: [] })] });
  const emptyF = () => new Footer({ children: [new Paragraph({ children: [] })] });
  const headers: any = {};
  const footers: any = {};
  const hReg = await makeHeader(page.header, true);
  const fReg = await makeFooter(page.footer, true);
  const pick = <T,>(reg: T | undefined, r: Region, pg: number, empty: () => T): T | undefined => (regionOnPage(r, pg) ? reg : empty());
  const hDef = pick(hReg, page.header, 3, emptyH);
  if (hDef) headers.default = hDef;
  const fDef = pick(fReg, page.footer, 3, emptyF);
  if (fDef) footers.default = fDef;
  if (needEven) {
    const hE = pick(hReg, page.header, 2, emptyH);
    if (hE) headers.even = hE;
    const fE = pick(fReg, page.footer, 2, emptyF);
    if (fE) footers.even = fE;
  }
  if (titlePage) {
    const hFirst = firstTitle ? await makeHeader(page.firstHeader, !n.excludeFirst) : n.excludeFirst && regionOnPage(page.header, 1) ? await makeHeader(page.header, false) : pick(hReg, page.header, 1, emptyH);
    if (hFirst) headers.first = hFirst;
    const fFirst = page.firstFooterEmpty ? emptyF() : n.excludeFirst && regionOnPage(page.footer, 1) ? await makeFooter(page.footer, false) : pick(fReg, page.footer, 1, emptyF);
    if (fFirst) footers.first = fFirst;
  }

  const base = input.baseSize || 12;
  const font = firstFont(input.baseFont) || "Times New Roman";
  const headSize = (mult: number) => Math.round(base * mult * 2);

  const comments = input.comments.length
    ? {
        children: input.comments.map((c) => ({
          id: numId(ctx, c.id),
          author: c.author || "Yazar",
          date: new Date(c.date || Date.now()),
          children: [
            new Paragraph({ children: [new TextRun({ text: c.text })] }),
            ...c.replies.map((r) => new Paragraph({ children: [new TextRun({ text: `↳ ${r.author}: ${r.text}`, italics: true })] })),
          ],
        })),
      }
    : undefined;

  return new Document({
    evenAndOddHeaderAndFooters: needEven || undefined,
    creator: input.author || "AkıllıWord",
    title: input.title.replace(/\.[^.]+$/, ""),
    description: "AkıllıWord ile hazırlandı",
    comments: comments as any,
    footnotes: Object.keys(ctx.footnotes).length ? (ctx.footnotes as any) : undefined,
    numbering: ctx.numbering.length ? { config: ctx.numbering } : undefined,
    styles: {
      default: {
        document: { run: { font, size: Math.round(base * 2) }, paragraph: { spacing: { line: 240, after: 0 } } },
        heading1: { run: { font, size: headSize(1.5), bold: true, color: "000000" }, paragraph: { spacing: { before: 240, after: 120 } } },
        heading2: { run: { font, size: headSize(1.25), bold: true, color: "000000" }, paragraph: { spacing: { before: 200, after: 100 } } },
        heading3: { run: { font, size: headSize(1.1), bold: true, color: "000000" }, paragraph: { spacing: { before: 160, after: 80 } } },
        heading4: { run: { font, size: headSize(1), bold: true, color: "000000" } },
        heading5: { run: { font, size: headSize(1), bold: true, italics: true, color: "000000" } },
        heading6: { run: { font, size: headSize(1), italics: true, color: "000000" } },
      },
    },
    sections: [
      {
        properties: {
          titlePage,
          page: {
            ...(page.startPage !== undefined && page.startPage !== 1 ? { pageNumbers: { start: page.startPage } } : {}),
            ...(page.border
              ? {
                  borders: (() => {
                    const b = page.border!;
                    const side = { style: b.style === "double" ? BorderStyle.DOUBLE : b.style === "dashed" ? BorderStyle.DASHED : b.style === "dotted" ? BorderStyle.DOTTED : b.style === "thick" ? BorderStyle.THICK : BorderStyle.SINGLE, size: Math.max(2, Math.round(((b.widthPx * 72) / 96 / (b.style === "double" ? 3 : 1)) * 8)), color: cssColorToHex(b.color) || "000000", space: Math.round(b.spacePt) };
                    return {
                      pageBorders: { display: b.display === "firstPage" ? PageBorderDisplay.FIRST_PAGE : b.display === "notFirst" ? PageBorderDisplay.NOT_FIRST_PAGE : PageBorderDisplay.ALL_PAGES, offsetFrom: b.offsetFrom === "text" ? PageBorderOffsetFrom.TEXT : PageBorderOffsetFrom.PAGE },
                      pageBorderTop: side, pageBorderBottom: side, pageBorderLeft: side, pageBorderRight: side,
                    };
                  })(),
                }
              : {}),
            size: { width: cmToTwip(page.orientation === "landscape" ? dims.h : dims.w), height: cmToTwip(page.orientation === "landscape" ? dims.w : dims.h), orientation: page.orientation === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
            margin: {
              // negatif değer Word'de "tam" (exact) anlamına gelir: üst/alt bilgi taşsa da gövde bu uzaklıktan başlar
              top: (page.exactTop ? -1 : 1) * cmToTwip(page.margins.top),
              bottom: (page.exactBottom ? -1 : 1) * cmToTwip(page.margins.bottom),
              left: cmToTwip(page.margins.left),
              right: cmToTwip(page.margins.right),
              header: cmToTwip(page.headerDistance),
              footer: cmToTwip(page.footerDistance),
            },
          },
        },
        headers: Object.keys(headers).length ? headers : undefined,
        footers: Object.keys(footers).length ? footers : undefined,
        children: children as any,
      },
    ],
  });
}

export { PX_PER_CM };
