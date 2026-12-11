import { DynamicAppConfig } from "../types";

export const DEFAULT_APP_CONFIG: DynamicAppConfig = {
  version: "1.0.0",
  defaultPasteMode: "adapt",
  defaultFont: "Georgia, serif",
  shortcuts: {
    assignVariable: "Alt+K",
    aiAssist: "Alt+Space",
    dictate: "Alt+M",
  },
  remoteConfigUrl: "",
  stylePresets: [
    { id: "normal", name: "Normal Metin", fontFamily: "Georgia, serif", align: "justify", bold: false, italic: false },
    { id: "formal", name: "Resmi Dilekçe", fontFamily: "Times New Roman, serif", align: "justify", bold: false },
    { id: "heading", name: "Bölüm Başlığı", fontFamily: "Inter, sans-serif", align: "left", bold: true },
    { id: "quote", name: "Alıntı / Vurgu", fontFamily: "Georgia, serif", align: "left", italic: true, color: "#4b5563" },
    { id: "note", name: "Önemli Not", fontFamily: "Inter, sans-serif", align: "left", bold: true, color: "#b91c1c" },
  ],
};

const STORAGE_KEY = "akilliword_dynamic_config_v1";

export function loadAppConfig(): DynamicAppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APP_CONFIG;
    return { ...DEFAULT_APP_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_APP_CONFIG;
  }
}

export function saveAppConfig(cfg: DynamicAppConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}
