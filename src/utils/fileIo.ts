import {
  Document as DocxDocument,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  Header,
  Footer,
  PageNumber,
  Table,
  TableRow,
  TableCell,
  WidthType,
} from "docx";
import { saveAs } from "file-saver";
import mammoth from "mammoth";
import { DocumentTab, SmartVariable } from "../types";

/**
 * Akıllı değişkenleri (ör. /adres) dışa aktarım öncesi gerçek değerleriyle düzleştirir.
 */
export function resolveVariablesInHtml(html: string, variables: SmartVariable[]): string {
  let out = html;
  for (const v of variables) {
    if (!v.key) continue;
    const escaped = v.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "g"), v.value);
  }
  return out;
}

/**
 * HTML içeriğinden Microsoft Word ile %100 uyumlu gerçek OOXML (.docx) üretir.
 */
export async function exportToDocx(tab: DocumentTab, variables: SmartVariable[]): Promise<void> {
  const cleanHtml = resolveVariablesInHtml(tab.content, variables);
  const parsed = new DOMParser().parseFromString(cleanHtml, "text/html");
  const children: (Paragraph | Table)[] = [];

  if (tab.pageSettings.letterheadTitle) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: tab.pageSettings.letterheadTitle, bold: true, size: 28 }),
        ],
      })
    );
    if (tab.pageSettings.letterheadSubtitle) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: tab.pageSettings.letterheadSubtitle, size: 20, color: "555555" })],
        })
      );
    }
  }

  const mapAlign = (styleAttr: string | null) => {
    if (!styleAttr) return undefined;
    if (styleAttr.includes("center")) return AlignmentType.CENTER;
    if (styleAttr.includes("right")) return AlignmentType.RIGHT;
    if (styleAttr.includes("justify")) return AlignmentType.JUSTIFIED;
    return AlignmentType.LEFT;
  };

  Array.from(parsed.body.children).forEach((node) => {
    const tag = node.tagName.toLowerCase();
    const align = mapAlign(node.getAttribute("style"));

    if (tag === "h1" || tag === "h2" || tag === "h3") {
      const level =
        tag === "h1" ? HeadingLevel.HEADING_1 : tag === "h2" ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(new Paragraph({ text: node.textContent || "", heading: level, alignment: align }));
    } else if (tag === "table") {
      const rows = Array.from(node.querySelectorAll("tr")).map(
        (tr) =>
          new TableRow({
            children: Array.from(tr.querySelectorAll("th, td")).map(
              (cell) =>
                new TableCell({
                  width: { size: 2500, type: WidthType.DXA },
                  children: [new Paragraph({ text: cell.textContent || "" })],
                })
            ),
          })
      );
      if (rows.length) children.push(new Table({ rows }));
    } else if (tag === "ul" || tag === "ol") {
      Array.from(node.querySelectorAll("li")).forEach((li) => {
        children.push(
          new Paragraph({
            text: li.textContent || "",
            bullet: tag === "ul" ? { level: 0 } : undefined,
            numbering: tag === "ol" ? { reference: "default-numbering", level: 0 } : undefined,
          })
        );
      });
    } else {
      const runs: TextRun[] = [];
      node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          runs.push(new TextRun({ text: child.textContent || "" }));
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const el = child as HTMLElement;
          const t = el.tagName.toLowerCase();
          runs.push(
            new TextRun({
              text: el.textContent || "",
              bold: t === "strong" || t === "b",
              italics: t === "em" || t === "i",
              underline: t === "u" ? {} : undefined,
            })
          );
        }
      });
      children.push(
        new Paragraph({
          alignment: align,
          children: runs.length ? runs : [new TextRun({ text: node.textContent || "" })],
        })
      );
    }
  });

  const doc = new DocxDocument({
    numbering: {
      config: [
        {
          reference: "default-numbering",
          levels: [{ level: 0, format: "decimal", text: "%1.", alignment: AlignmentType.LEFT }],
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: tab.pageSettings.excludeFirstPage,
          page: {
            pageNumbers: { start: tab.pageSettings.startPageNumber || 1 },
          },
        },
        headers: tab.pageSettings.headerText
          ? {
              default: new Header({
                children: [new Paragraph({ text: tab.pageSettings.headerText, alignment: AlignmentType.RIGHT })],
              }),
            }
          : undefined,
        footers:
          tab.pageSettings.footerText || tab.pageSettings.showPageNumbers
            ? {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun(tab.pageSettings.footerText ? `${tab.pageSettings.footerText}  |  Sayfa ` : "Sayfa "),
                        ...(tab.pageSettings.showPageNumbers ? [new TextRun({ children: [PageNumber.CURRENT] })] : []),
                      ],
                    }),
                  ],
                }),
              }
            : undefined,
        children: children.length ? children : [new Paragraph("")],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${tab.title.replace(/\.[^.]+$/, "")}.docx`);
}

export async function importFileToHtml(file: File): Promise<{ title: string; html: string }> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (ext === "docx") {
    const buf = await file.arrayBuffer();
    const res = await mammoth.convertToHtml({ arrayBuffer: buf });
    return { title: file.name, html: res.value || "<p></p>" };
  }
  const text = await file.text();
  if (ext === "html" || ext === "htm") {
    const doc = new DOMParser().parseFromString(text, "text/html");
    return { title: file.name, html: doc.body.innerHTML || "<p></p>" };
  }
  const html = text
    .split(/\r?\n/)
    .map((line) => `<p>${line.replace(/</g, "&lt;").replace(/>/g, "&gt;") || "<br>"}</p>`)
    .join("");
  return { title: file.name, html };
}

export function exportAsTextOrHtml(tab: DocumentTab, variables: SmartVariable[], type: "html" | "txt" | "md"): void {
  const resolved = resolveVariablesInHtml(tab.content, variables);
  const baseName = tab.title.replace(/\.[^.]+$/, "");
  if (type === "html") {
    const full = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${baseName}</title></head><body>${resolved}</body></html>`;
    saveAs(new Blob([full], { type: "text/html;charset=utf-8" }), `${baseName}.html`);
  } else {
    const doc = new DOMParser().parseFromString(resolved, "text/html");
    const plain = doc.body.innerText || doc.body.textContent || "";
    saveAs(new Blob([plain], { type: "text/plain;charset=utf-8" }), `${baseName}.${type}`);
  }
}
