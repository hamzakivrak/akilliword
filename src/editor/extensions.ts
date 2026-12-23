import StarterKit from "@tiptap/starter-kit";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import FontFamily from "@tiptap/extension-font-family";
import Highlight from "@tiptap/extension-highlight";
import Underline from "@tiptap/extension-underline";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import { CommentMark, DeletionMark, FontSize, TextCase, InsertionMark, ListTools, PageBreak, ParagraphAttrs, TableRef } from "./basic";
import { AwImage, Shape } from "./media";
import { AwTable, AwTableCell, AwTableHeader, AwTableRow, TableLogic, TablePosition } from "./tables";
import { LinkedColumns } from "./tableResize";
import { TrackChanges } from "./review";
import { Variables } from "./variables";
import { PasteTools } from "./paste";
import { Pagination } from "./pagination";
import { WordNumbering } from "./numbering";
import { LineStrut } from "./strut";
import { Footnote, Toc } from "./notes";

export function buildExtensions() {
  return [
    StarterKit.configure({
      history: { depth: 300, newGroupDelay: 600 },
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      bulletList: { keepMarks: true, keepAttributes: false },
      orderedList: { keepMarks: true, keepAttributes: false },
    }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    TextCase,
    Highlight.configure({ multicolor: true }),
    Underline,
    Subscript,
    Superscript,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow" } }),
    AwImage,
    Shape,
    PageBreak,
    ParagraphAttrs,
    LineStrut,
    WordNumbering,
    ListTools,
    CommentMark,
    InsertionMark,
    DeletionMark,
    TableRef,
    Footnote,
    Toc,
    AwTable,
    AwTableRow,
    AwTableHeader,
    AwTableCell,
    TableLogic,
    LinkedColumns,
    TablePosition,
    TrackChanges,
    Variables,
    PasteTools,
    Pagination,
  ];
}
