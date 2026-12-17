export type ThemeMode = "light" | "dark" | "sepia" | "contrast";
export type SplitMode = "none" | "vertical" | "horizontal";
export type PasteMode = "adapt" | "plain" | "source";

/** TipTap/ProseMirror JSON düğümü (gevşek tip). */
export interface JNode {
  type?: string;
  attrs?: Record<string, any>;
  content?: JNode[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
}

/** Üst bilgi / alt bilgi / antet bölgesi. Metinlerde {sayfa} {toplam} {tarih} {baslik} kullanılabilir. */
export type RegionPages = "all" | "notFirst" | "firstOnly" | "odd" | "even";

export interface Region {
  left: string;
  center: string;
  right: string;
  image?: string; // data URL
  imageWidth: number; // px
  imageAlign: "left" | "center" | "right";
  title: string;
  subtitle: string;
  titleAlign: "left" | "center" | "right";
  fontSize: number; // pt
  color?: string;
  pages?: RegionPages; // bu üst/alt bilgi hangi sayfalarda görünür (varsayılan: hepsi)
  blocks?: JNode[]; // tam içerik (tablo/resim/hizalama dahil); varsa üstteki alanlara göre önceliklidir
}

export interface PageNumbering {
  show: boolean;
  position: "footer-center" | "footer-right" | "footer-left" | "header-right" | "header-center" | "header-left";
  format: "1" | "Sayfa 1" | "1 / N" | "- 1 -" | "Sayfa 1 / N";
  excludeFirst: boolean;
  excludeRanges: string; // "2-3, 7"
  startFromPage: number; // bu sayfa 1 numarasını alır, öncekilerde numara yok
}

export interface PageSettings {
  exactTop?: boolean; // üst boşluk tam bu değer (üst bilgi taşsa da gövde buradan başlar)
  exactBottom?: boolean;
  size: "A4" | "A3" | "A5" | "Letter" | "Legal";
  orientation: "portrait" | "landscape";
  margins: { top: number; bottom: number; left: number; right: number }; // cm
  headerDistance: number; // cm
  startPage?: number; // sayfa numarası başlangıcı (Word pgNumType start; kapak 0 olabilir)
  firstFooterEmpty?: boolean; // ilk sayfanın alt bilgisi bilerek boş (Word: farklı ilk sayfa + boş ilk alt bilgi)
  footerDistance: number; // cm
  differentFirstPage: boolean;
  header: Region;
  footer: Region;
  firstHeader: Region; // antet (ilk sayfa)
  numbering: PageNumbering;
  pageColor: string;
  border?: PageBorder; // sayfa kenarlığı (Word: Sayfa Kenarlıkları)
}

export interface PageBorder {
  style: "single" | "double" | "dashed" | "dotted" | "thick";
  widthPx: number;
  color: string;
  spacePt: number;
  offsetFrom: "page" | "text";
  display: "all" | "firstPage" | "notFirst";
}

export interface ReviewReply {
  id: string;
  author: string;
  text: string;
  date: string;
}

export interface ReviewComment {
  id: string;
  author: string;
  text: string;
  date: string;
  quote: string;
  resolved: boolean;
  replies: ReviewReply[];
}

export interface CondRule {
  id: string;
  op: "<" | "<=" | ">" | ">=" | "=" | "!=";
  value: number;
  color?: string;
  bg?: string;
  bold?: boolean;
}

export interface DocTab {
  id: string;
  title: string; // dosya adı (uzantılı)
  doc: JNode | string; // TipTap JSON (veya eski HTML)
  rev: number; // belge her değiştiğinde artar (bölünmüş görünüm eşitleme)
  savedRev: number;
  page: PageSettings;
  comments: ReviewComment[];
  rules: CondRule[];
  trackChanges: boolean;
  baseFont: string;
  baseSize: number; // pt
  createdAt: number;
  updatedAt: number;
  format: "docx" | "html" | "txt" | "md";
  imported: boolean; // başka bir programdan içe aktarıldı (üzerine yazarken uyarı için)
  confirmedOverwrite?: boolean;
  vars?: SmartVariable[]; // belgeye özel değişkenler
  db?: DbTable; // belgeye özel veritabanı (tablo + seçili kayıt)
}

/** Yüklenen tablo: ilk satır başlıklar (değişken adları), diğer satırlar kayıtlar (ör. işyeri unvanları). */
export interface DbTable {
  name: string;
  rows: string[][];
  rec: number; // seçili kayıt (rows[rec+1])
  scope: "global" | "doc";
  dirty?: boolean; // dosyaya kaydedilmemiş değişiklik
  file?: string; // son kaydedilen dosya adı
}

export interface SmartVariable {
  key: string; // "/adres", "@tel", "imza" ...
  text: string;
  json?: JNode[]; // biçimli içerik
  source?: string; // tablodan yüklendiyse kaynak adı
  scope?: "global" | "doc"; // global: tüm belgelerde; doc: yalnızca bu belgede
}

export interface TextStylePreset {
  id: string;
  name: string;
  block?: "paragraph" | "h1" | "h2" | "h3" | "bullet" | "ordered";
  listStyle?: string;
  fontFamily?: string;
  fontSize?: string; // "12pt"
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: "left" | "center" | "right" | "justify";
  lineHeight?: number;
  firstLine?: number; // cm
  headNum?: "legal" | "outline" | "simple"; // başlık stilinde numaralandırma
}

export interface ApiKeyEntry {
  id: string;
  provider: "gemini" | "openai" | "groq" | "anthropic" | "openrouter" | "custom";
  key: string;
  active: boolean;
  errorCount: number;
  endpoint?: string; // custom için
  model?: string;
}

export interface Shortcuts {
  [action: string]: string;
}

export interface AppConfig {
  version: string;
  defaultPasteMode: PasteMode;
  defaultFont: string;
  defaultSize: number;
  author: string;
  theme: ThemeMode;
  fonts: string[];
  sizes: number[];
  shortcuts: Shortcuts;
  stylePresets: TextStylePreset[];
  letterheads: { id: string; name: string; region: Region }[];
  aiModels: Record<string, string>;
  remoteConfigUrl: string;
  showRuler: boolean;
  autoSaveSeconds: number;
  dictationLang: string;
}

export interface OpenedFile {
  name: string;
  data: ArrayBuffer;
  handle?: any; // File System Access handle
  path?: string; // Tauri yolu
}
