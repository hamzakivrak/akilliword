import React, { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import FontFamily from "@tiptap/extension-font-family";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { DocumentTab, PasteMode, TextStylePreset } from "../types";
import { processPasteContent, tsvToHtmlTable } from "../utils/smartPaste";
import { evaluateTableFormulas } from "../utils/tableFormulas";

interface Props {
  tab: DocumentTab;
  pasteMode: PasteMode;
  stylePresets: TextStylePreset[];
  onChange: (html: string) => void;
  onEditorReady?: (editor: ReturnType<typeof useEditor>) => void;
  onAssignVariable: (selectedText: string) => void;
  onAddComment: (quote: string) => void;
}

export const EditorPane: React.FC<Props> = ({
  tab,
  pasteMode,
  stylePresets,
  onChange,
  onEditorReady,
  onAssignVariable,
  onAddComment,
}) => {
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      TextStyle,
      Color,
      FontFamily,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Image,
      Link.configure({ openOnClick: false }),
    ],
    content: tab.content,
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
    editorProps: {
      handlePaste: (_view, event) => {
        const plain = event.clipboardData?.getData("text/plain") || "";
        const html = event.clipboardData?.getData("text/html") || "";
        // Excel'den gelen TSV kontrolü
        if (plain.includes("\t") && plain.includes("\n") && !html.includes("<table")) {
          const tableHtml = tsvToHtmlTable(plain);
          if (tableHtml && editor) {
            event.preventDefault();
            editor.chain().focus().insertContent(tableHtml).run();
            return true;
          }
        }
        const processed = processPasteContent(plain, html, pasteMode);
        if (processed.html && editor) {
          event.preventDefault();
          editor.chain().focus().insertContent(processed.html).run();
          return true;
        }
        return false;
      },
    },
  });

  useEffect(() => {
    if (editor && onEditorReady) onEditorReady(editor);
  }, [editor]);

  useEffect(() => {
    if (editor && editor.getHTML() !== tab.content) {
      editor.commands.setContent(tab.content, false);
    }
  }, [tab.id]);

  const applyPreset = (preset: TextStylePreset) => {
    if (!editor) return;
    let chain = editor.chain().focus();
    if (preset.fontFamily) chain = chain.setFontFamily(preset.fontFamily);
    if (preset.align) chain = chain.setTextAlign(preset.align);
    if (preset.color) chain = chain.setColor(preset.color);
    if (preset.bold !== undefined) chain = preset.bold ? chain.setBold() : chain.unsetBold();
    if (preset.italic !== undefined) chain = preset.italic ? chain.setItalic() : chain.unsetItalic();
    chain.run();
    setCtxMenu(null);
  };

  const getSelectedText = () => {
    if (!editor) return "";
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to, " ").trim();
  };

  return (
    <div
      className="editor-scroll-area"
      onClick={() => setCtxMenu(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        setCtxMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 280) });
      }}
    >
      <div className="a4-paper" ref={paperRef}>
        {(tab.pageSettings.headerText || tab.pageSettings.letterheadTitle || tab.pageSettings.logoDataUrl) && (
          <div className="page-header-preview">
            {tab.pageSettings.logoDataUrl && (
              <img src={tab.pageSettings.logoDataUrl} alt="Amblem" className="letterhead-logo" />
            )}
            <div>
              {tab.pageSettings.letterheadTitle && <div className="lh-title">{tab.pageSettings.letterheadTitle}</div>}
              {tab.pageSettings.letterheadSubtitle && <div className="lh-sub">{tab.pageSettings.letterheadSubtitle}</div>}
            </div>
            {tab.pageSettings.headerText && <div className="hdr-right">{tab.pageSettings.headerText}</div>}
          </div>
        )}

        <EditorContent editor={editor} className="tiptap-body" />

        {(tab.pageSettings.footerText || tab.pageSettings.showPageNumbers) && (
          <div className="page-footer-preview">
            <span>{tab.pageSettings.footerText}</span>
            {tab.pageSettings.showPageNumbers && (
              <span>
                Sayfa {tab.pageSettings.startPageNumber}{" "}
                {tab.pageSettings.excludeFirstPage ? "(İlk sayfa hariç)" : ""}
              </span>
            )}
          </div>
        )}
      </div>

      {ctxMenu && editor && (
        <div className="context-menu" style={{ top: ctxMenu.y, left: ctxMenu.x }} onClick={(e) => e.stopPropagation()}>
          <div className="ctx-label">Hızlı İşlemler</div>
          <button onClick={() => { document.execCommand("copy"); setCtxMenu(null); }}>Kopyala</button>
          <button onClick={() => {
            const txt = getSelectedText();
            if (txt) onAssignVariable(txt);
            setCtxMenu(null);
          }}>Seçimi Değişkene Ata</button>
          <button onClick={() => {
            const txt = getSelectedText();
            if (txt) onAddComment(txt);
            setCtxMenu(null);
          }}>Yorum Ekle (İnceleme)</button>
          <button onClick={() => {
            if (paperRef.current) evaluateTableFormulas(paperRef.current);
            setCtxMenu(null);
          }}>Tablo Formüllerini Hesapla</button>
          <div className="ctx-divider" />
          <div className="ctx-label">Tanımlı Yazı Biçimleri</div>
          {stylePresets.map((p) => (
            <button key={p.id} onClick={() => applyPreset(p)}>{p.name}</button>
          ))}
        </div>
      )}
    </div>
  );
};
