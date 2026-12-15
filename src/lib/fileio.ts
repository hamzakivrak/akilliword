import { Packer } from "docx";
import JSZip from "jszip";
import { marked } from "marked";
import type { JNode, OpenedFile, PageSettings, ReviewComment } from "../types";
import { buildDocx, ExportInput, Raster } from "./docxExport";
import { extractImportedComments, importDocx } from "./docxImport";
import { joinBrokenLines } from "./smartPaste";
import { isTauri } from "./storage";
import { ShapeAttrs, shapeToSvgString } from "./shapes";
import { pageDims } from "./units";

export type FileFormat = "docx" | "html" | "txt" | "md" | "pdf" | "doc";

export const OPEN_ACCEPT = ".docx,.doc,.pdf,.txt,.html,.htm,.md,.markdown";

export const SAVE_TYPES: { ext: FileFormat; label: string; mime: string }[] = [
  { ext: "docx", label: "Word Belgesi (.docx)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  { ext: "html", label: "Web Sayfası (.html)", mime: "text/html" },
  { ext: "md", label: "Markdown (.md)", mime: "text/markdown" },
  { ext: "txt", label: "Düz Metin (.txt)", mime: "text/plain" },
];

export function formatOfName(name: string): FileFormat {
  const e = name.split(".").pop()?.toLowerCase() || "";
  if (e === "docx") return "docx";
  if (e === "doc") return "doc";
  if (e === "pdf") return "pdf";
  if (e === "md" || e === "markdown") return "md";
  if (e === "html" || e === "htm") return "html";
  return "txt";
}

export const stripExt = (n: string) => n.replace(/\.[^.\\/]+$/, "");
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

// ---------------- açma ----------------

export async function pickFiles(): Promise<OpenedFile[]> {
  if (isTauri()) {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readFile } = await import("@tauri-apps/plugin-fs");
      const sel = await open({ multiple: true, filters: [{ name: "Belgeler", extensions: ["docx", "doc", "pdf", "txt", "html", "htm", "md"] }] });
      if (!sel) return [];
      const paths = Array.isArray(sel) ? sel : [sel];
      const out: OpenedFile[] = [];
      for (const p of paths) {
        const bytes = await readFile(p as string);
        out.push({ name: baseName(p as string), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, path: p as string });
      }
      return out;
    } catch (e: any) {
      console.error(e);
      throw new Error("Dosya seçici/okuma hatası: " + (e?.message || e));
    }
  }
  const w = window as any;
  if (w.showOpenFilePicker) {
    try {
      const handles: any[] = await w.showOpenFilePicker({
        multiple: true,
        types: [{ description: "Belgeler", accept: { "application/*": [".docx", ".doc", ".pdf"], "text/*": [".txt", ".html", ".htm", ".md"] } }],
      });
      const out: OpenedFile[] = [];
      for (const h of handles) {
        const f: File = await h.getFile();
        out.push({ name: f.name, data: await f.arrayBuffer(), handle: h });
      }
      return out;
    } catch (e: any) {
      if (e?.name === "AbortError") return [];
      // izin/başka hata: giriş alanına düş
    }
  }
  const files = await pickViaInput();
  const out: OpenedFile[] = [];
  for (const f of files) out.push({ name: f.name, data: await f.arrayBuffer() });
  return out;
}

function pickViaInput(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = OPEN_ACCEPT;
    input.style.display = "none";
    document.body.appendChild(input);
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish(Array.from(input.files || [])));
    input.addEventListener("cancel", () => finish([]));
    input.click();
  });
}

export async function readDroppedFiles(files: FileList | File[]): Promise<OpenedFile[]> {
  const out: OpenedFile[] = [];
  for (const f of Array.from(files)) out.push({ name: f.name, data: await f.arrayBuffer() });
  return out;
}

export interface OpenedDoc {
  title: string;
  format: FileFormat;
  doc: JNode | string;
  page?: PageSettings;
  baseFont?: string;
  baseSize?: number;
  comments: ReviewComment[];
  warnings: string[];
  imported: boolean;
  aw?: AwData | null;
}

function decodeText(data: ArrayBuffer): string {
  const utf8 = new TextDecoder("utf-8").decode(data);
  if (!utf8.includes("�")) return utf8.replace(/^﻿/, "");
  try {
    return new TextDecoder("windows-1254").decode(data);
  } catch {
    return utf8;
  }
}

const para = (text: string): JNode => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });

export async function openedToDoc(file: OpenedFile): Promise<OpenedDoc> {
  const format = formatOfName(file.name);
  const title = file.name;
  const warnings: string[] = [];

  if (format === "docx") {
    const imp = await importDocx(file.data);
    const comments: ReviewComment[] = extractImportedComments(imp.doc).map((c) => ({
      id: "imp" + c.id,
      author: c.author,
      text: c.text,
      date: c.date,
      quote: c.quote,
      resolved: false,
      replies: [],
    }));
    // yorum işaretlerinin kimliklerini benzersizleştir
    const rewrite = (n: JNode) => {
      for (const m of n.marks || []) if (m.type === "comment") m.attrs = { commentId: "imp" + m.attrs?.commentId };
      (n.content || []).forEach(rewrite);
    };
    rewrite(imp.doc);
    delete (imp.doc as any).__comments;
    return { title, format, doc: imp.doc, page: imp.page, baseFont: imp.baseFont, baseSize: imp.baseSize, comments, warnings: imp.warnings, imported: true, aw: await readAwData(file.data) };
  }

  if (format === "txt") {
    const text = decodeText(file.data);
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    return { title, format, doc: { type: "doc", content: lines.map(para) }, comments: [], warnings, imported: false };
  }

  if (format === "html") {
    const html = decodeText(file.data);
    const dom = new DOMParser().parseFromString(html, "text/html");
    dom.querySelectorAll("script,style,link,meta,iframe,object,embed").forEach((n) => n.remove());
    dom.querySelectorAll("*").forEach((el) => {
      for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name) || (a.name === "href" && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    });
    return { title, format, doc: dom.body.innerHTML, comments: [], warnings, imported: false };
  }

  if (format === "md") {
    const md = decodeText(file.data);
    const html = marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
    return { title, format, doc: html, comments: [], warnings, imported: false };
  }

  if (format === "pdf") {
    const text = await pdfToText(file.data);
    const paras = joinBrokenLines(text);
    warnings.push("PDF yalnızca metin olarak içe aktarıldı; düzen ve görseller korunmaz. Tablolar düz metne dönüşebilir.");
    return { title: stripExt(title) + ".docx", format: "docx", doc: { type: "doc", content: paras.length ? paras.map(para) : [para("")] }, comments: [], warnings, imported: true };
  }

  // eski ikili .doc
  const text = extractLegacyDocText(file.data);
  warnings.push("Eski .doc biçiminden yalnızca metin çıkarıldı; biçimler korunmaz. Dosyayı .docx olarak kaydedip kontrol etmeniz önerilir.");
  const paras = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  return { title: stripExt(title) + ".docx", format: "docx", doc: { type: "doc", content: paras.length ? paras.map(para) : [para("")] }, comments: [], warnings, imported: true };
}

async function pdfToText(data: ArrayBuffer): Promise<string> {
  const pdfjs: any = await import("pdfjs-dist");
  try {
    const workerUrl: any = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url" as any)).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  } catch {
    /* worker yoksa ana iş parçacığında çalışır */
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let line = "";
    const lines: string[] = [];
    for (const item of content.items as any[]) {
      if (!("str" in item)) continue;
      const y = item.transform ? item.transform[5] : 0;
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line);
        line = "";
      }
      line += item.str + (item.hasEOL ? "" : "");
      lastY = y;
    }
    if (line) lines.push(line);
    pages.push(lines.join("\n"));
  }
  return pages.join("\n\n");
}

function extractLegacyDocText(data: ArrayBuffer): string {
  const u16 = new TextDecoder("utf-16le").decode(data);
  const l1 = new TextDecoder("windows-1254").decode(data);
  const runs = (s: string, min: number) => (s.match(new RegExp(`[\\p{L}\\p{N}\\p{P}\\p{Zs}\\t\\r\\n]{${min},}`, "gu")) || []).join("\n");
  const a = runs(u16, 25);
  const b = runs(l1, 25);
  return (a.length > b.length ? a : b).replace(/\r/g, "\n");
}

// ---------------- kaydetme ----------------

export async function rasterizeShape(a: ShapeAttrs, text: string): Promise<Raster | null> {
  const scale = 2;
  const svg = shapeToSvgString(a, text, scale);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error("Şekil çizilemedi"));
      im.src = url;
    });
    const c = document.createElement("canvas");
    c.width = Math.round(a.width * scale);
    c.height = Math.round(a.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/png"));
    if (!blob) return null;
    return { data: new Uint8Array(await blob.arrayBuffer()), width: a.width, height: a.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Belgeyle birlikte saklanan AkıllıWord verisi (belge değişkenleri + o belgedeki veritabanı anlık görüntüsü). */
export interface AwData { v: 1; vars?: any[]; db?: any }
const AW_PART = "docProps/akilliword.json";
const AW_REL = "http://akilliword.app/relationships/data";

export async function embedAwData(bytes: Uint8Array, data: AwData): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  zip.file(AW_PART, JSON.stringify(data));
  const ct = zip.file("[Content_Types].xml");
  if (ct) {
    let x = await ct.async("string");
    if (!x.includes('PartName="/' + AW_PART + '"')) x = x.replace("</Types>", `<Override PartName="/${AW_PART}" ContentType="application/json"/></Types>`);
    zip.file("[Content_Types].xml", x);
  }
  const rl = zip.file("_rels/.rels");
  if (rl) {
    let x = await rl.async("string");
    if (!x.includes(AW_REL)) x = x.replace("</Relationships>", `<Relationship Id="rIdAw1" Type="${AW_REL}" Target="${AW_PART}"/></Relationships>`);
    zip.file("_rels/.rels", x);
  }
  return await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export async function readAwData(data: ArrayBuffer | Uint8Array): Promise<AwData | null> {
  try {
    const zip = await JSZip.loadAsync(data);
    const f = zip.file(AW_PART);
    if (!f) return null;
    const j = JSON.parse(await f.async("string"));
    return j && j.v === 1 ? j : null;
  } catch { return null; }
}

export async function docxBytes(input: ExportInput, aw?: AwData | null): Promise<Uint8Array> {
  const doc = await buildDocx(input, { rasterizeShape });
  const blob = await Packer.toBlob(doc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return aw && (aw.db || aw.vars?.length) ? embedAwData(bytes, aw) : bytes;
}

export function htmlDocument(title: string, bodyHtml: string, page: PageSettings, font: string, size: number): string {
  const d = pageDims(page);
  const m = page.margins;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><title>${esc(stripExt(title))}</title>
<style>
@page { size: ${d.w}cm ${d.h}cm; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm; }
body { font-family: "${font}", serif; font-size: ${size}pt; line-height: 1.4; max-width: ${(d.w - m.left - m.right).toFixed(2)}cm; margin: 2em auto; }
table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
img { max-width: 100%; }
</style></head><body>
${bodyHtml}
</body></html>`;
}

export function jsonToMarkdown(doc: JNode): string {
  const inline = (nodes: JNode[] | undefined): string =>
    (nodes || [])
      .map((n) => {
        if (n.type === "hardBreak") return "  \n";
        if (n.type === "image") return n.attrs?.src && !String(n.attrs.src).startsWith("data:") ? `![${n.attrs?.alt || ""}](${n.attrs.src})` : "";
        if (n.type === "tableRef") return String(n.attrs?.text ?? "");
        if (n.type !== "text") return "";
        let t = n.text || "";
        const marks = n.marks || [];
        if (marks.some((m) => m.type === "code")) t = "`" + t + "`";
        if (marks.some((m) => m.type === "bold")) t = `**${t}**`;
        if (marks.some((m) => m.type === "italic")) t = `*${t}*`;
        if (marks.some((m) => m.type === "strike")) t = `~~${t}~~`;
        const link = marks.find((m) => m.type === "link");
        if (link) t = `[${t}](${link.attrs?.href || ""})`;
        return t;
      })
      .join("");
  const text = (n: JNode): string => (n.type === "text" ? n.text || "" : (n.content || []).map(text).join(""));
  const blocks = (nodes: JNode[] | undefined, indent = ""): string[] => {
    const out: string[] = [];
    for (const n of nodes || []) {
      switch (n.type) {
        case "heading":
          out.push("#".repeat(Math.min(6, n.attrs?.level || 1)) + " " + inline(n.content));
          break;
        case "paragraph":
          out.push(indent + inline(n.content));
          break;
        case "bulletList":
        case "orderedList": {
          const ordered = n.type === "orderedList";
          let i = Number(n.attrs?.start) || 1;
          for (const li of n.content || []) {
            const [first, ...rest] = li.content || [];
            out.push(`${indent}${ordered ? i++ + "." : "-"} ${first ? inline(first.content) : ""}`);
            const sub = blocks(rest, indent + "   ");
            out.push(...sub.map((s) => s));
          }
          out.push("");
          continue;
        }
        case "blockquote":
          out.push(...blocks(n.content).map((l) => (l ? "> " + l : ">")));
          break;
        case "codeBlock":
          out.push("```", text(n), "```");
          break;
        case "horizontalRule":
          out.push("---");
          break;
        case "pageBreak":
          out.push("<!-- sayfa sonu -->");
          break;
        case "table": {
          const rows = (n.content || []).map((r) => (r.content || []).map((c) => text(c).replace(/\|/g, "\\|").replace(/\n/g, " ")));
          if (rows.length) {
            const cols = Math.max(...rows.map((r) => r.length));
            const pad = (r: string[]) => "| " + Array.from({ length: cols }, (_, i) => r[i] ?? "").join(" | ") + " |";
            out.push(pad(rows[0]), "|" + " --- |".repeat(cols), ...rows.slice(1).map(pad));
          }
          break;
        }
        case "image":
          break;
        default:
          break;
      }
      out.push("");
    }
    return out;
  };
  return blocks(doc.content).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export interface SaveResult {
  name: string;
  handle?: any;
  path?: string;
  ext?: string;
}

const normExt = (n: string) => { const e = (n.split(".").pop() || "docx").toLowerCase(); return e === "htm" ? "html" : e === "markdown" ? "md" : e; };

/** make verilirse kayıt penceresinde tür seçilebilir (docx varsayılan); bayt'lar pencere kapandıktan sonra seçilen türe göre üretilir. */
export async function saveBytes(opts: { suggestedName: string; bytes?: Uint8Array; mime: string; handle?: any; path?: string; saveAs?: boolean; make?: (ext: string) => Promise<{ bytes: Uint8Array; mime: string }> }): Promise<SaveResult | null> {
  const ext = opts.suggestedName.split(".").pop() || "docx";
  const choose = !!opts.make;
  const types = SAVE_TYPES.map((t) => ({ description: t.label, accept: { [t.mime]: ["." + t.ext, ...(t.ext === "html" ? [".htm"] : [])] } }));
  let bytes = opts.bytes as Uint8Array;
  const finalize = async (name: string) => {
    const e2 = normExt(name);
    if (opts.make) { const r = await opts.make(e2); bytes = r.bytes; }
    return e2;
  };
  const buf = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  if (isTauri()) {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeFile } = await import("@tauri-apps/plugin-fs");
      let path = opts.path;
      if (!path || opts.saveAs) {
        const chosen = await save({ defaultPath: opts.suggestedName, filters: choose ? SAVE_TYPES.map((t) => ({ name: t.label, extensions: t.ext === "html" ? ["html", "htm"] : [t.ext] })) : [{ name: ext.toUpperCase(), extensions: [ext] }] });
        if (!chosen) return null;
        path = chosen as string;
      }
      const e2 = await finalize(path);
      await writeFile(path, bytes);
      return { name: baseName(path), path, ext: e2 };
    } catch (e: any) {
      throw new Error("Kaydedilemedi: " + (e?.message || e));
    }
  }

  const w = window as any;
  if (opts.handle && !opts.saveAs) {
    try {
      const perm = opts.handle.queryPermission ? await opts.handle.queryPermission({ mode: "readwrite" }) : "granted";
      if (perm !== "granted" && opts.handle.requestPermission) await opts.handle.requestPermission({ mode: "readwrite" });
      const wr = await opts.handle.createWritable();
      await wr.write(buf());
      await wr.close();
      return { name: opts.handle.name || opts.suggestedName, handle: opts.handle };
    } catch (e: any) {
      if (e?.name === "AbortError") return null;
      /* izin alınamadı: farklı kaydet akışına düş */
    }
  }
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: opts.suggestedName, types: choose ? types : [{ description: ext.toUpperCase(), accept: { [opts.mime]: ["." + ext] } }] });
      const e2 = await finalize(handle.name);
      const wr = await handle.createWritable();
      await wr.write(buf());
      await wr.close();
      return { name: handle.name, handle, ext: e2 };
    } catch (e: any) {
      if (e?.name === "AbortError") return null;
      throw e;
    }
  }
  if (opts.make) await finalize(opts.suggestedName);
  downloadBytes(opts.suggestedName, bytes, opts.mime);
  return { name: opts.suggestedName, ext: normExt(opts.suggestedName) };
}

export function downloadBytes(name: string, bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const textBytes = (s: string) => new TextEncoder().encode(s);
