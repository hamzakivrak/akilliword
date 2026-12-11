export type ThemeMode = "light" | "dark" | "sepia" | "contrast";
export type SplitMode = "none" | "vertical" | "horizontal";
export type PasteMode = "adapt" | "plain" | "source";

export interface PageSettings {
  headerText: string;
  footerText: string;
  showPageNumbers: boolean;
  excludeFirstPage: boolean;
  startPageNumber: number;
  letterheadTitle: string;
  letterheadSubtitle: string;
  logoDataUrl?: string;
}

export interface ReviewComment {
  id: string;
  quote: string;
  text: string;
  createdAt: string;
  resolved: boolean;
}

export interface DocumentTab {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
  pageSettings: PageSettings;
  comments: ReviewComment[];
  trackChanges: boolean;
}

export interface SmartVariable {
  key: string;
  value: string;
}

export interface ApiKeyEntry {
  id: string;
  provider: "gemini" | "openai" | "groq" | "anthropic";
  key: string;
  active: boolean;
  errorCount: number;
}

export interface TextStylePreset {
  id: string;
  name: string;
  fontFamily?: string;
  fontSize?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right" | "justify";
}

export interface DynamicAppConfig {
  version: string;
  defaultPasteMode: PasteMode;
  defaultFont: string;
  shortcuts: {
    assignVariable: string;
    aiAssist: string;
    dictate: string;
  };
  stylePresets: TextStylePreset[];
  remoteConfigUrl: string;
}
