import { parseTextTable, tableJson } from "../lib/tableJson";
import type { TextStylePreset } from "../types";
import { CaseMode, convertCase, detectCase } from "../lib/textCase";
import { autoFitTable, insertParaAroundTable, splitTableHere, activeCell, alignTableText, currentTable, equalColumns, fitToContent, fitToWindow, selectLinkedTables, setAllCells, setTablePosition, toggleSep } from "./tables";

/** TipTap Editor tipi bu dosyada gevşek tutulur (özel komutlar için). */
export type Ed = any;

export const ch = (e: Ed) => e.chain().focus();

export function currentFont(e: Ed): string {
  return e.getAttributes("textStyle").fontFamily?.split(",")[0].replace(/["']/g, "").trim() || "";
}
export function currentSizePt(e: Ed): string {
  const s = e.getAttributes("textStyle").fontSize;
  return s ? String(parseFloat(s)) : "";
}

export function setFont(e: Ed, family: string) {
  if (!family) ch(e).unsetFontFamily().run();
  else ch(e).setFontFamily(`"${family}"`).run();
}
export function setSize(e: Ed, pt: number | string) {
  if (!pt) ch(e).unsetFontSize().run();
  else ch(e).setFontSize(`${pt}pt`).run();
}
export function stepSize(e: Ed, sizes: number[], dir: 1 | -1, baseSize: number) {
  const cur = parseFloat(currentSizePt(e)) || baseSize;
  let next = cur;
  if (dir > 0) next = sizes.find((s) => s > cur) ?? cur + 2;
  else next = [...sizes].reverse().find((s) => s < cur) ?? Math.max(1, cur - 1);
  setSize(e, next);
}

/** Boş seçimde paragrafın tamamını geçici olarak seçip işlemi uygular, imleci geri koyar. */
export function withBlockRange(e: Ed, fn: () => void) {
  const { state, view } = e;
  const sel = state.selection;
  if (!sel.empty) {
    fn();
    return;
  }
  const $from = sel.$from;
  const start = $from.start();
  const end = $from.end();
  if (start === end) {
    fn();
    return;
  }
  const TS = sel.constructor as any;
  view.dispatch(state.tr.setSelection(TS.create(state.doc, start, end)));
  fn();
  const s2 = e.state;
  view.dispatch(s2.tr.setSelection(TS.create(s2.doc, Math.min(sel.from, s2.doc.content.size))));
}

/** Başlık numaralandırmasını verir/kaldırır. all=true: belgedeki tüm başlıklar (tutarlı numaralama için); false: yalnız imlecin/seçimin başlıkları. */
export function setHeadNum(e: Ed, style: string | null, all: boolean) {
  const { state, view } = e;
  const tr = state.tr;
  const apply = (from: number, to: number) => state.doc.nodesBetween(from, to, (n: any, pos: number) => {
    if (n.type.name === "heading") tr.setNodeMarkup(pos, undefined, { ...n.attrs, numStyle: style });
    return n.type.name !== "heading";
  });
  if (all) apply(0, state.doc.content.size);
  else { const { from, to } = state.selection; apply(from, to); }
  if (tr.docChanged) view.dispatch(tr);
}

export function applyPreset(e: Ed, p: TextStylePreset) {
  const c = e.chain().focus();
  if (p.block === "h1") c.setHeading({ level: 1 });
  else if (p.block === "h2") c.setHeading({ level: 2 });
  else if (p.block === "h3") c.setHeading({ level: 3 });
  else if (p.block === "paragraph") c.setParagraph();
  c.run();
  if (p.block?.startsWith("h") && p.headNum) setHeadNum(e, p.headNum, false);
  if (p.block === "bullet") e.commands.setListStyle(p.listStyle || "disc", "bullet");
  if (p.block === "ordered") e.commands.setListStyle(p.listStyle || "decimal", "ordered");

  const hasInline = p.fontFamily || p.fontSize || p.color || p.bold !== undefined || p.italic !== undefined || p.underline !== undefined;
  if (hasInline || p.block === "paragraph") {
    withBlockRange(e, () => {
      const cc = e.chain().focus();
      if (p.block === "paragraph" && !hasInline) cc.unsetAllMarks();
      if (p.fontFamily) cc.setFontFamily(`"${p.fontFamily}"`);
      if (p.fontSize) cc.setFontSize(p.fontSize);
      if (p.color) cc.setColor(p.color);
      if (p.bold) cc.setBold();
      else if (p.block === "paragraph") cc.unsetBold();
      if (p.italic) cc.setItalic();
      else if (p.block === "paragraph") cc.unsetItalic();
      if (p.underline) cc.setUnderline();
      else if (p.block === "paragraph") cc.unsetUnderline();
      cc.run();
    });
  }
  const pc = e.chain().focus();
  if (p.align) pc.setTextAlign(p.align);
  else if (p.block === "paragraph") pc.unsetTextAlign();
  pc.run();
  if (p.lineHeight !== undefined || p.block === "paragraph") e.commands.setLineHeight(p.lineHeight ? String(p.lineHeight) : null);
  if (p.firstLine !== undefined || p.block === "paragraph") e.commands.setFirstLine(p.firstLine || null);
}

/** İmlecin/seçimin biçiminden yeni bir stil ön ayarı üretir. */
export function captureStyle(e: Ed, name: string): TextStylePreset {
  const ts = e.getAttributes("textStyle");
  const par = e.isActive("heading") ? e.getAttributes("heading") : e.getAttributes("paragraph");
  let block: TextStylePreset["block"] = "paragraph";
  for (const l of [1, 2, 3] as const) if (e.isActive("heading", { level: l })) block = ("h" + l) as any;
  let listStyle: string | undefined;
  if (e.isActive("orderedList")) {
    block = "ordered";
    listStyle = e.getAttributes("orderedList").listStyle || "decimal";
  } else if (e.isActive("bulletList")) {
    block = "bullet";
    listStyle = e.getAttributes("bulletList").listStyle || "disc";
  }
  const p: TextStylePreset = { id: "s_" + Date.now().toString(36), name, block };
  if (listStyle) p.listStyle = listStyle;
  if (ts.fontFamily) p.fontFamily = ts.fontFamily.split(",")[0].replace(/["']/g, "").trim();
  if (ts.fontSize) p.fontSize = ts.fontSize;
  if (ts.color) p.color = ts.color;
  if (e.isActive("bold")) p.bold = true;
  if (e.isActive("italic")) p.italic = true;
  if (e.isActive("underline")) p.underline = true;
  if (par.textAlign) p.align = par.textAlign;
  if (par.lineHeight) p.lineHeight = parseFloat(par.lineHeight);
  if (par.firstLine) p.firstLine = Number(par.firstLine);
  if (block.startsWith("h") && par.numStyle) p.headNum = par.numStyle;
  return p;
}

export function selectedText(e: Ed): string {
  const { from, to } = e.state.selection;
  if (from === to) return "";
  return e.state.doc.textBetween(from, to, "\n\n", "\n");
}

/** Yapay zeka çıktısını seçimin yerine koyar veya altına ekler. */
export function insertAiText(e: Ed, text: string, mode: "replace" | "after") {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (!clean) return;
  const paras = clean.split(/\n{2,}/);
  const { state, view } = e;
  const { from, to, $to } = state.selection;
  if (mode === "replace" && paras.length === 1) {
    const lines = paras[0].split("\n");
    if (lines.length === 1) {
      view.dispatch(state.tr.insertText(lines[0], from, to).scrollIntoView());
      view.focus();
      return;
    }
  }
  const content: any[] = paras.map((p) => {
    const tb = parseTextTable(p.split("\n"));
    if (tb) return tableJson(tb);
    return {
      type: "paragraph",
      content: p.split("\n").flatMap((ln, i) => (i ? [{ type: "hardBreak" }, ...(ln ? [{ type: "text", text: ln }] : [])] : ln ? [{ type: "text", text: ln }] : [])),
    };
  });
  if (content.some((c) => c.type === "table") && mode === "replace") { e.chain().focus().insertContentAt({ from, to }, content).run(); return; }
  if (mode === "replace") e.chain().focus().insertContentAt({ from, to }, content).run();
  else e.chain().focus().insertContentAt($to.after($to.depth > 0 ? 1 : 0) || to, content).run();
}

/** Sesli yazma / kısa metin ekleme: satır sonlarını sert satır sonuna çevirir. */
export function insertDictated(e: Ed, text: string) {
  const parts = text.split("\n");
  const nodes: any[] = [];
  parts.forEach((p, i) => {
    if (i > 0) nodes.push({ type: "hardBreak" });
    if (p) nodes.push({ type: "text", text: p });
  });
  e.chain().focus().insertContent(nodes).run();
}

export function charBeforeEndsSentence(e: Ed): boolean {
  const { $from } = e.state.selection;
  const t = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼").trimEnd();
  return t === "" || /[.!?…]$/.test(t);
}

export interface Op {
  id: string;
  label: string;
  run: () => void;
  danger?: boolean;
  sep?: boolean;
}

/** Tablo işlemleri: sağ tık menüsü, köşe menüsü ve araç çubuğu ortak kullanır. */
export function tableOps(e: Ed, ask: { formula: () => void; keyword: () => void; rules: () => void; border: () => void; color: () => void; textWidthPx: number; props?: () => void }): Op[] {
  const c = () => e.chain().focus();
  const cell = activeCell(e);
  const hasFormula = !!cell?.node.attrs.formula;
  return [
    { id: "rowAbove", label: "Üstüne satır ekle", run: () => c().addRowBefore().run() },
    { id: "rowBelow", label: "Altına satır ekle", run: () => c().addRowAfter().run() },
    { id: "colLeft", label: "Soluna sütun ekle", run: () => c().addColumnBefore().run() },
    { id: "colRight", label: "Sağına sütun ekle", run: () => c().addColumnAfter().run() },
    { id: "delRow", label: "Satırı sil", run: () => c().deleteRow().run(), sep: true },
    { id: "delCol", label: "Sütunu sil", run: () => c().deleteColumn().run() },
    { id: "merge", label: "Hücreleri birleştir", run: () => c().mergeCells().run(), sep: true },
    { id: "split", label: "Hücreyi böl", run: () => c().splitCell().run() },
    { id: "header", label: "Başlık satırı aç/kapat", run: () => c().toggleHeaderRow().run() },
    { id: "bg", label: "Hücre rengi…", run: ask.color, sep: true },
    { id: "border", label: "Kenarlık…", run: ask.border },
    { id: "bordersOn", label: "Kenarlıkları göster", run: () => setAllCells(e, { borderWidth: 1, borders: null }) },
    { id: "bordersOff", label: "Kenarlıkları gizle", run: () => setAllCells(e, { borderWidth: 0, borders: null }) },
    { id: "vtop", label: "Dikey hizala: üst", run: () => c().setCellAttribute("vAlign", "top").run() },
    { id: "vmid", label: "Dikey hizala: orta", run: () => c().setCellAttribute("vAlign", "middle").run() },
    { id: "vbot", label: "Dikey hizala: alt", run: () => c().setCellAttribute("vAlign", "bottom").run() },
    { id: "tpl", label: "Tablo konumu: sola", run: () => setTablePosition(e, "left", 0), sep: true },
    { id: "tpc", label: "Tablo konumu: ortala", run: () => setTablePosition(e, "center") },
    { id: "tpr", label: "Tablo konumu: sağa", run: () => setTablePosition(e, "right") },
    { id: "tal", label: "Tablodaki/seçili hücrelerdeki metin: sola", run: () => alignTableText(e, "left") },
    { id: "tac", label: "Tablodaki/seçili hücrelerdeki metin: ortala", run: () => alignTableText(e, "center") },
    { id: "tar", label: "Tablodaki/seçili hücrelerdeki metin: sağa", run: () => alignTableText(e, "right") },
    { id: "taj", label: "Tablodaki/seçili hücrelerdeki metin: iki yana", run: () => alignTableText(e, "justify") },
    { id: "autoFit", label: "İçeriğe sığdır (otomatik)", run: () => { const i = currentTable(e.state); if (i) autoFitTable(e, i.pos, ask.textWidthPx || 0); } },
    { id: "fitWin", label: "Pencereye sığdır", run: () => fitToWindow(e, ask.textWidthPx), sep: true },
    { id: "fitCont", label: "İçeriğe sığdır", run: () => fitToContent(e, ask.textWidthPx) },
    { id: "eq", label: "Sütunları eşitle", run: () => equalColumns(e) },
    { id: "formula", label: hasFormula ? "Formülü düzenle…" : "Formül ekle…", run: ask.formula, sep: true },
    { id: "noformula", label: "Formülü kaldır", run: () => c().setCellAttribute("formula", null).run() },
    { id: "keyword", label: "Anahtar kelime ata…", run: ask.keyword },
    { id: "rules", label: "Koşullu kurallar…", run: ask.rules },
    { id: "props", label: "Tablo özellikleri…", run: () => ask.props?.(), sep: true },
    { id: "sepUp", label: "Üstündeki tablodan ayır / bağla", run: () => void toggleSep(e, false) },
    { id: "sepDown", label: "Alttaki tablodan ayır / bağla", run: () => void toggleSep(e, true) },
    { id: "splitHere", label: "Tabloyu buradan ikiye böl (Ctrl+Shift+Enter)", run: () => void splitTableHere(e) },
    { id: "paraBefore", label: "Tablonun üstüne paragraf ekle", run: () => void insertParaAroundTable(e, false) },
    { id: "paraAfter", label: "Tablonun altına paragraf ekle", run: () => void insertParaAroundTable(e, true) },
    { id: "selLinked", label: "Bağlı tabloların hepsini seç", run: () => void selectLinkedTables(e) },
    { id: "delTable", label: "Tabloyu sil", run: () => c().deleteTable().run(), danger: true, sep: true },
  ];
}

export { currentTable, setAllCells };

/** Biçim boyacısı: seçimin biçimini yakalar, sonraki seçime/paragrafa uygular. */
export const painter: { preset: TextStylePreset | null } = { preset: null };
export function startPainter(e: Ed): boolean {
  if (painter.preset) { painter.preset = null; document.body.classList.remove("aw-painting"); return false; }
  painter.preset = captureStyle(e, "_");
  document.body.classList.add("aw-painting");
  return true;
}
export function applyPainter(e: Ed): boolean {
  const p = painter.preset;
  if (!p) return false;
  const { from, to, empty } = e.state.selection;
  if (empty) {
    const $f = e.state.selection.$from;
    if (!$f.parent.isTextblock || $f.parent.content.size === 0) return false;
    e.chain().focus().setTextSelection({ from: $f.start(), to: $f.end() }).run();
  } else void (from + to);
  applyPreset(e, p);
  painter.preset = null;
  document.body.classList.remove("aw-painting");
  return true;
}

// ---- Biçim yapıştır: kopyalanan metnin biçimini (içeriğini değil) başka metne uygular ----
export interface CopiedFormat {
  caseHint?: "upper" | "title";
  marks: { type: string; attrs: any }[];
  block: { type: "paragraph" | "heading"; level?: number; attrs: Record<string, any> };
  list?: { kind: "bullet" | "ordered"; style: string };
}
export const copiedFormat: { fmt: CopiedFormat | null } = { fmt: null };
const SKIP_MARKS = new Set(["link", "comment", "insertion", "deletion"]);
const BLOCK_ATTRS = ["textAlign", "lineHeight", "indent", "firstLine", "spaceBefore", "spaceAfter", "numStyle"];

export function captureFormat(e: Ed): CopiedFormat | null {
  const { state } = e;
  const { from, to, empty, $from } = state.selection;
  let marks: any[] = [];
  if (empty) marks = $from.marks();
  else state.doc.nodesBetween(from, to, (n: any) => { if (n.isText && !marks.length) { marks = [...n.marks]; return false; } return true; });
  const par = $from.parent;
  if (par.type.name !== "paragraph" && par.type.name !== "heading") return null;
  const attrs: Record<string, any> = {};
  for (const k of BLOCK_ATTRS) if (par.attrs[k] !== undefined && par.attrs[k] !== null) attrs[k] = par.attrs[k];
  const copiedText = empty ? "" : state.doc.textBetween(from, to, " ", " ");
  const fmt: CopiedFormat = {
    caseHint: copiedText ? detectCase(copiedText) || undefined : undefined,
    marks: marks.filter((m) => !SKIP_MARKS.has(m.type.name)).map((m) => ({ type: m.type.name, attrs: { ...m.attrs } })),
    block: { type: par.type.name as any, level: par.type.name === "heading" ? par.attrs.level : undefined, attrs },
  };
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "orderedList" || n.type.name === "bulletList") { fmt.list = { kind: n.type.name === "orderedList" ? "ordered" : "bullet", style: n.attrs.listStyle || (n.type.name === "orderedList" ? "decimal" : "disc") }; break; }
  }
  return fmt;
}

export function pasteFormat(e: Ed): boolean {
  const f = copiedFormat.fmt;
  if (!f) return false;
  const { state, view } = e;
  let { from, to } = state.selection;
  const $f = state.selection.$from;
  if (from === to) { if (!$f.parent.isTextblock) return false; from = $f.start(); to = $f.end(); }
  const tr = state.tr;
  // karakter biçimi: önce mevcut biçim işaretlerini kaldır, sonra kopyalananları ekle
  for (const name of Object.keys(state.schema.marks)) if (!SKIP_MARKS.has(name)) tr.removeMark(from, to, state.schema.marks[name]);
  for (const m of f.marks) { const mt = state.schema.marks[m.type]; if (mt && to > from) tr.addMark(from, to, mt.create(m.attrs)); }
  // paragraf biçimi
  tr.doc.nodesBetween(from, to, (n: any, pos: number) => {
    if (n.type.name === "paragraph" || n.type.name === "heading") {
      const type = f.block.type === "heading" ? state.schema.nodes.heading : state.schema.nodes.paragraph;
      const next: Record<string, any> = { ...n.attrs };
      for (const k of BLOCK_ATTRS) if (k in (type.spec.attrs || {}) || k in n.attrs) next[k] = f.block.attrs[k] ?? null;
      if (f.block.type === "heading") next.level = f.block.level || 1;
      tr.setNodeMarkup(pos, type, next);
      return false;
    }
    return true;
  });
  view.dispatch(tr);
  // yazılı büyük/küçük harf örüntüsü (TÜMÜ BÜYÜK, Sözcük Başları Büyük) hedef metne de uygulanır
  if (f.caseHint) { const ss = e.state.selection; const sv = { from: ss.from, to: ss.to }; if (ss.from === ss.to) e.chain().setTextSelection({ from, to }).run(); changeCase(e, f.caseHint); if (sv.from === sv.to) e.chain().setTextSelection(sv.from).run(); }
  // liste biçimi
  if (f.list) e.chain().focus().setListStyle(f.list.style, f.list.kind).run();
  else if (e.isActive("listItem")) e.chain().focus().liftListItem("listItem").run();
  return true;
}

/** Seçili metnin (seçim yoksa imlecin bulunduğu sözcüğün) harf düzenini değiştirir; biçimler korunur. */
export function changeCase(e: Ed, mode: CaseMode): boolean {
  const { state, view } = e;
  let { from, to } = state.selection;
  if (from === to) {
    const $f = state.selection.$from;
    const t = $f.parent.textBetween(0, $f.parent.content.size, "\n", "\ufffc");
    let a = $f.parentOffset, b = $f.parentOffset;
    while (a > 0 && /[\p{L}\p{N}'’]/u.test(t[a - 1])) a--;
    while (b < t.length && /[\p{L}\p{N}'’]/u.test(t[b])) b++;
    if (a === b) return false;
    from = $f.start() + a; to = $f.start() + b;
  }
  const parts: { pos: number; node: any }[] = [];
  state.doc.nodesBetween(from, to, (n: any, pos: number) => { if (n.isText) parts.push({ pos, node: n }); return true; });
  const st = { atStart: true };
  if (mode === "sentence") {
    // başlangıç: aralıktan önceki metin cümle sonu mu?
    const before = state.doc.textBetween(Math.max(0, from - 40), from, " ", " ");
    st.atStart = !before.trim() || /[.!?…]\s*$/.test(before) || state.doc.resolve(from).parentOffset === 0;
  }
  const tr = state.tr;
  const edits = parts.map(({ pos, node }) => {
    const a = Math.max(from, pos), b = Math.min(to, pos + node.nodeSize);
    const old = node.text.slice(a - pos, b - pos);
    return { a, b, node, text: convertCase(old, mode, st) };
  });
  for (let i = edits.length - 1; i >= 0; i--) { const x = edits[i]; tr.replaceWith(x.a, x.b, state.schema.text(x.text, x.node.marks)); }
  view.dispatch(tr);
  return true;
}
/** Shift+F3: büyük → küçük → sözcük başları büyük → büyük… */
export function cycleCase(e: Ed): boolean {
  const { from, to } = e.state.selection;
  const t = from === to ? "" : e.state.doc.textBetween(from, to, " ", " ");
  const d = t ? detectCase(t) : null;
  const isLower = !!t && !/\p{Lu}/u.test(t);
  return changeCase(e, d === "upper" ? "lower" : isLower ? "title" : d === "title" ? "upper" : "upper");
}
