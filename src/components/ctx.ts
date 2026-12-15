import type { DbTable, DocTab, PageSettings, SplitMode, TextStylePreset } from "../types";
import type { FullConfig } from "../lib/config";

export interface Ctx {
  cfg: FullConfig;
  setCfg: (p: Partial<FullConfig>) => void;
  ed: any | null;
  undo?: () => void;
  redo?: () => void;
  tab: DocTab | null;
  updateTab: (patch: Partial<DocTab>) => void;
  updatePage: (patch: Partial<PageSettings>) => void;
  dlg: (name: string, props?: any) => void;
  toast: (m: string) => void;
  act: (id: string) => void;
  side: string | null;
  setSide: (s: string | null) => void;
  split: SplitMode;
  setSplit: (m: SplitMode) => void;
  dictating: boolean;
  userStyles: TextStylePreset[];
  setUserStyles: (s: TextStylePreset[]) => void;
  tableMenu: (x: number, y: number) => void;
  db: DbTable | null;
  applyDb: (d: DbTable | null, o?: { dirty?: boolean; sync?: boolean }) => void;
  dbPick: () => void;
  dbSave: (fmt: "json" | "csv") => void;
}
