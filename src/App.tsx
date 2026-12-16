import { StyleGalleryBody } from "./components/StyleGallery";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiKeyEntry, DocTab, PageSettings, SmartVariable, SplitMode, TextStylePreset, DbTable } from "./types";
import { applyTheme, fetchRemoteConfig, FullConfig, loadConfig, mergeConfig, saveLocalConfig } from "./lib/config";
import { isTauri, kvDel, kvGet, kvSet, ls, secureGet, secureSet } from "./lib/storage";
import { docxBytes, formatOfName, htmlDocument, jsonToMarkdown, openedToDoc, pickFiles, readDroppedFiles, saveBytes, SAVE_TYPES, stripExt, textBytes } from "./lib/fileio";
import { startDictation } from "./lib/dictation";
import { callAi } from "./lib/ai";
import { dbToCsv, dbToJson, readDbFile, replaceInDoc } from "./lib/dbStore";
import { headerToKey } from "./lib/tableImport";
import { cmToPx, pageDims, PX_PER_CM, uid } from "./lib/units";
import { saveVersion } from "./lib/versions";
import { regionToPrint } from "./lib/printRegion";
import { isDirty, lowestFreeNo, newTab, openTitles } from "./state";
import type { Ctx } from "./components/ctx";
import EditorPane from "./components/EditorPane";
import Ribbon, { DbNav, renderItem } from "./components/Ribbon";
import Dialogs from "./components/Dialogs";
import FileMenu from "./components/FileMenu";
import { AiPanel, CommentDlg, Manual, ReviewPanel, Settings } from "./components/Panels";
import { Flyout, MenuItem, Modal, Popup, Sep, useToast } from "./components/ui";
import { acceptAll, rejectAll } from "./editor/review";
import CaseMenuBody from "./components/CaseMenu";
import TableMenu from "./components/TableMenu";
import { cycleCase, captureFormat, copiedFormat, pasteFormat, applyPainter, painter, applyPreset, charBeforeEndsSentence, ch, currentFont, currentSizePt, insertDictated, setFont, setSize, tableOps } from "./editor/commands";
import { currentTable, setAllCells } from "./editor/tables";
import { insertImageFile } from "./editor/paste";

const VERSION = "2.0.0";

// ---- kısayol eşleme ----
function matchShortcut(spec: string, e: KeyboardEvent): boolean {
  if (!spec || e.getModifierState?.("AltGraph")) return false;
  const parts = spec.split("-");
  const key = parts.pop()!.toLowerCase();
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const mod = mods.has("mod") || mods.has("ctrl") || mods.has("cmd");
  if (mod !== (e.ctrlKey || e.metaKey)) return false;
  if (mods.has("shift") !== e.shiftKey) return false;
  if (mods.has("alt") !== e.altKey) return false;
  if (/^\d$/.test(key)) return e.code === "Digit" + key || e.key === key;
  if (/^[a-z]$/.test(key)) return e.code === "Key" + key.toUpperCase() || e.key.toLowerCase() === key;
  return e.key.toLowerCase() === key;
}

const SHORTCUT_ACTIONS: Record<string, string> = {
  bold: "bold", italic: "italic", underline: "underline", strike: "strike", save: "save", saveAs: "saveAs:choose", open: "open", newDoc: "newDoc", print: "print", find: "find", pageBreak: "pageBreak",
  alignLeft: "alignLeft", alignCenter: "alignCenter", alignRight: "alignRight", alignJustify: "alignJustify", bulletList: "bulletList", orderedList: "orderedList", aiPanel: "aiPanel", dictation: "dictation", comment: "comment",
};

function escCss(s: string) {
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\A ") + '"';
}

async function printDoc(tab: DocTab) {
  const p = tab.page;
  const d = pageDims(p);
  const m = p.margins;
  const reg = (r: any, num: string | null, numCol: string) => {
    const col = (c: "left" | "center" | "right") => {
      const t = (r[c] || "").replace(/\{sayfa\}/gi, "\u0001").replace(/\{toplam\}/gi, "\u0002").replace(/\{tarih\}/gi, new Date().toLocaleDateString("tr-TR")).replace(/\{baslik\}/gi, stripExt(tab.title));
      return t;
    };
    return col;
  };
  const toContent = (text: string, extra: string | null) => {
    const segs: string[] = [];
    const parts = text.split(/(\u0001|\u0002)/);
    for (const s of parts) segs.push(s === "\u0001" ? "counter(page)" : s === "\u0002" ? "counter(pages)" : s ? escCss(s) : "");
    let out = segs.filter(Boolean).join(" ");
    if (extra) out = (out ? out + " " + escCss(" ") + " " : "") + extra;
    return out || '""';
  };
  const n = p.numbering;
  const numExpr = (() => {
    if (!n.show) return null;
    switch (n.format) {
      case "Sayfa 1": return `${escCss("Sayfa ")} counter(page)`;
      case "1 / N": return `counter(page) ${escCss(" / ")} counter(pages)`;
      case "- 1 -": return `${escCss("- ")} counter(page) ${escCss(" -")}`;
      case "Sayfa 1 / N": return `${escCss("Sayfa ")} counter(page) ${escCss(" / ")} counter(pages)`;
      default: return "counter(page)";
    }
  })();
  const box = (pos: string, content: string) => (content && content !== '""' ? `@${pos} { content: ${content}; font-size: ${p.footer.fontSize}pt; font-family: "${tab.baseFont}", serif; white-space: pre-wrap; }` : "");
  const h = reg(p.header, null, ""), f = reg(p.footer, null, "");
  const place = (hf: "header" | "footer", c: "left" | "center" | "right") => {
    const r = hf === "header" ? p.header : p.footer;
    const t = (hf === "header" ? h : f)(c);
    const isNum = numExpr && n.position === `${hf}-${c}`;
    return toContent(t, isNum ? numExpr : null);
  };
  // resimli / tablolu üst-alt bilgiler: görüntü olarak kenar kutusuna basılır
  const wPx = Math.round((d.w - m.left - m.right) * PX_PER_CM);
  const title = stripExt(tab.title);
  const pr = {
    header: await regionToPrint(p.header, wPx, tab.baseFont, title),
    first: p.differentFirstPage ? await regionToPrint(p.firstHeader, wPx, tab.baseFont, title) : null,
    footer: await regionToPrint(p.footer, wPx, tab.baseFont, title),
  };
  const cmH = (r: { heightPx: number } | null) => (r ? r.heightPx / PX_PER_CM : 0);
  const topM = (r: { heightPx: number } | null) => (r ? Math.max(m.top, p.headerDistance + cmH(r) + 0.2) : m.top);
  const botM = (r: { heightPx: number } | null) => (r ? Math.max(m.bottom, p.footerDistance + cmH(r) + 0.2) : m.bottom);
  const imgBox = (pos: "top" | "bottom", r: any, dist: number) => `@${pos}-center { content: url("${r.url}"); width: ${d.w - m.left - m.right}cm; vertical-align: ${pos === "top" ? "top" : "bottom"}; padding-${pos}: ${dist}cm; }`;
  const counterBox = (r: any) => (r?.counter ? `@bottom-${r.counter.align} { content: ${r.counter.expr}; font-size: ${p.footer.fontSize}pt; vertical-align: bottom; padding-bottom: ${p.footerDistance}cm; }` : "");
  const hdrImg = pr.header ? imgBox("top", pr.header, p.headerDistance) : "";
  const cs = ["left", "center", "right"] as const;
  const hdrText = cs.map((c) => (pr.header ? "" : box(`top-${c}`, place("header", c)))).join(" ");
  const ftrText = cs.map((c) => (pr.footer ? "" : box(`bottom-${c}`, place("footer", c)))).join(" ");
  const ftrImg = pr.footer ? imgBox("bottom", pr.footer, p.footerDistance) + counterBox(pr.footer) : "";
  const hdrAll = hdrImg + " " + hdrText, ftrAll = ftrImg + " " + ftrText;
  const noneT = cs.map((c) => `@top-${c} { content: none }`).join(" "), noneB = cs.map((c) => `@bottom-${c} { content: none }`).join(" ");
  // "hangi sayfalarda": ilk/tek/çift sayfa seçicileriyle kutular kapatılır veya yeniden açılır
  const pgRules = (pg: string | undefined, all: string, none: string, firstOk: boolean) => {
    if (pg === "notFirst" && firstOk) return `@page :first { ${none} }`;
    if (pg === "firstOnly" && firstOk) return `@page :first { ${all} }`;
    if (pg === "odd") return `@page :left { ${none} }`;
    if (pg === "even") return `@page :right { ${none} }`;
    return "";
  };
  const hPg = p.header.pages, fPg = p.footer.pages;
  const css = [
    `@page { size: ${d.w}cm ${d.h}cm; margin: ${topM(pr.header)}cm ${m.right}cm ${botM(pr.footer)}cm ${m.left}cm;`,
    hPg === "firstOnly" && !p.differentFirstPage ? "" : hdrAll,
    fPg === "firstOnly" ? "" : ftrAll,
    `}`,
    pgRules(hPg, hdrAll, noneT, !p.differentFirstPage),
    pgRules(fPg, ftrAll, noneB, true),
    p.differentFirstPage && pr.first ? `@page :first { margin-top: ${topM(pr.first)}cm; ${imgBox("top", pr.first, p.headerDistance)} }` : "",
    p.differentFirstPage && !pr.first ? `@page :first { ${(["left", "center", "right"] as const).map((c) => box(`top-${c}`, toContent(((p.firstHeader as any)[c] || "") + (c === "center" ? [p.firstHeader.title, p.firstHeader.subtitle].filter(Boolean).join("\n") : ""), null))).join(" ")} ${n.excludeFirst ? "@bottom-center { content: none } @bottom-left { content: none } @bottom-right { content: none }" : ""} }` : "",
  ].join("\n");
  const st = document.createElement("style");
  st.id = "aw-print-style";
  st.textContent = css;
  document.head.appendChild(st);
  const done = () => { st.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 60);
}

export default function App() {
  const [cfg, setCfgState] = useState<FullConfig>(() => loadConfig());
  const [tabs, setTabs] = useState<DocTab[]>(() => [newTab(loadConfig())]);
  const [activeId, setActiveId] = useState(() => "");
  const [split, setSplitState] = useState<SplitMode>("none");
  const [splitId, setSplitId] = useState("");
  const [focusPane, setFocusPane] = useState(0);
  const [editors, setEditors] = useState<Record<number, any>>({});
  const [, setTick] = useState(0);
  const [dlg, setDlg] = useState<{ name: string; props?: any } | null>(null);
  const [side, setSide] = useState<string | null>(null);
  const [fileOpen, setFileOpen] = useState(false);
  const [vars, setVarsState] = useState<SmartVariable[]>(() => ls.get("aw.vars", []));
  const [userStyles, setUserStylesState] = useState<TextStylePreset[]>(() => ls.get("aw.styles", []));
  const [keys, setKeysState] = useState<ApiKeyEntry[]>([]);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [tblMenu, setTblMenu] = useState<{ x: number; y: number } | null>(null);
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 760);
  const [dictStatus, setDictStatus] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "tab" | "app"; tabId?: string } | null>(null);
  const [recovery, setRecovery] = useState<any | null>(null);
  const toastApi = useToast();
  const toast = toastApi.show;
  const handles = useRef<Record<string, { handle?: any; path?: string }>>({});
  const paneTab = useRef<Record<number, string>>({});
  const stopDict = useRef<null | (() => void)>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const keysLoaded = useRef(false);

  // ilk sekme kimliği
  useEffect(() => { setActiveId((a) => a || tabs[0].id); /* eslint-disable-next-line */ }, []);

  const tabById = (id: string) => tabs.find((t) => t.id === id) || null;
  const paneIds = [activeId, split !== "none" ? splitId : ""];
  const curId = focusPane === 1 && split !== "none" && splitId ? splitId : activeId;
  const tab = tabById(curId);
  const ed = editors[focusPane === 1 && split !== "none" ? 1 : 0] || null;

  // ---- ayarlar ----
  const setCfg = useCallback((p: Partial<FullConfig>) => {
    setCfgState((c) => {
      const n = mergeConfig(c, p as any);
      for (const k of Object.keys(p) as (keyof FullConfig)[]) (n as any)[k] = (p as any)[k];
      saveLocalConfig(n);
      if (p.theme) applyTheme(n.theme);
      return n;
    });
  }, []);
  useEffect(() => { applyTheme(cfg.theme); /* eslint-disable-next-line */ }, []);
  useEffect(() => { if (cfg.remoteConfigUrl) fetchRemoteConfig(cfg.remoteConfigUrl).then((r) => r.ok && r.changed && toast("Yapılandırma güncellendi — yeniden başlatınca uygulanır.")); /* eslint-disable-next-line */ }, []);

  const setVars = (v: SmartVariable[]) => { setVarsState(v); ls.set("aw.vars", v); };
  const [dbGlobal, setDbGlobalState] = useState<DbTable | null>(() => { try { return ls.get("aw.db", null); } catch { return null; } });
  const effDb: DbTable | null = tab?.db || dbGlobal;
  const setDb = (d: DbTable | null) => {
    try { if (d && d.scope === "global") { setDbGlobalState(d); ls.set("aw.db", d); if (tab?.db) updateTabById(tab.id, { db: undefined }, true); } else if (!d) { setDbGlobalState(null); ls.set("aw.db", null); if (tab) updateTabById(tab.id, { db: undefined }, true); } else if (tab) { updateTabById(tab.id, { db: d }, true); } } catch { /* depolama dolu */ }
  };
  // etkin değişkenler: belgeye özel olanlar, aynı anahtarlı genel olanın önüne geçer
  const docVars = tab?.vars || [];
  const effVars: SmartVariable[] = [
    ...docVars.map((v) => ({ ...v, scope: "doc" as const })),
    ...vars.filter((g) => !docVars.some((d) => d.key === g.key)).map((v) => ({ ...v, scope: "global" as const })),
  ];
  const setAllVars = (list: SmartVariable[]) => {
    const doc = list.filter((v) => v.scope === "doc");
    const glob = list.filter((v) => v.scope !== "doc").map(({ scope, ...r }) => r);
    const keep = vars.filter((g) => doc.some((d) => d.key === g.key) && !glob.some((x) => x.key === g.key));
    setVars([...glob, ...keep]);
    if (tab) updateTabById(tab.id, { vars: doc }, true);
  };
  /** Seçili kaydı değişkenlere uygular; sync: belgedeki eski değerler yenisiyle değiştirilir. */
  const applyDb = (d: DbTable | null, o: { dirty?: boolean; sync?: boolean } = {}) => {
    const rest = effVars.filter((v) => !(v.source || "").startsWith("db:"));
    if (!d) { setDb(null); setAllVars(rest); return; }
    const head = d.rows[0] || [], row = d.rows[d.rec + 1] || [];
    const fresh: SmartVariable[] = [];
    head.forEach((h, i) => { if (h && h.trim()) fresh.push({ key: headerToKey(h), text: (row[i] ?? "").trim(), source: "db:" + d.name, scope: d.scope }); });
    const keys = new Set(fresh.map((v) => v.key));
    if (o.sync !== false && ed) {
      const n = replaceInDoc(ed, fresh.map((v) => ({ o: effVars.find((y) => y.key === v.key)?.text, n: v.text })));
      if (n) toast(n + " yerde bilgi güncellendi");
    }
    setAllVars([...rest.filter((v) => !keys.has(v.key)), ...fresh]);
    setDb({ ...d, dirty: o.dirty ? true : d.dirty });
  };
  const dbFileRef = useRef<HTMLInputElement>(null);
  const dbPick = () => dbFileRef.current?.click();
  const dbLoadFile = async (f: File) => {
    try {
      const d = await readDbFile(f, "doc"); // varsayılan: yalnız bu belge
      applyDb({ ...d, dirty: false, file: f.name.toLowerCase().endsWith(".json") ? f.name : undefined });
      toast(`Veritabanı yüklendi: ${d.rows.length - 1} kayıt, ${d.rows[0].length} sütun`);
    } catch (er: any) { toast("Veritabanı okunamadı: " + (er?.message || er), 6000); }
  };
  const dbSave = async (fmt: "json" | "csv"): Promise<boolean> => {
    const d = effDb;
    if (!d) { toast("Önce bir veritabanı yükleyin."); return false; }
    try {
      const base = (d.name || "veritabani").replace(/\.[^.]+$/, "");
      const text = fmt === "json" ? dbToJson(d) : dbToCsv(d);
      const r = await saveBytes({ suggestedName: base + "." + fmt, bytes: textBytes(text), mime: fmt === "json" ? "application/json" : "text/csv", saveAs: true });
      if (!r) return false;
      setDb({ ...d, dirty: false, file: r.name });
      toast("Veritabanı kaydedildi: " + r.name);
      return true;
    } catch (er: any) { toast("Kaydedilemedi: " + (er?.message || er), 6000); return false; }
  };
  const dbDirty = () => !!(dbGlobal?.dirty || tabsRef.current.some((t) => t.db?.dirty));
  const setUserStyles = (s: TextStylePreset[]) => { setUserStylesState(s); ls.set("aw.styles", s); };
  useEffect(() => { secureGet("aw.keys").then((s) => { try { if (s) setKeysState(JSON.parse(s)); } catch { /* bozuk */ } keysLoaded.current = true; }); }, []);
  const setKeys = (k: ApiKeyEntry[]) => { setKeysState(k); if (keysLoaded.current) secureSet("aw.keys", JSON.stringify(k)).then((ok) => !ok && toast("Anahtarlar şifrelenemedi; bu oturumda saklanmadı.")); };

  // ---- sekme işlemleri ----
  const updateTabById = useCallback((id: string, patch: Partial<DocTab>, dirty = false) => {
    setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch, ...(dirty ? { rev: Math.max(t.rev, t.savedRev) + 1 } : {}), updatedAt: Date.now() } : t)));
  }, []);
  const updateTab = (patch: Partial<DocTab>) => tab && updateTabById(tab.id, patch, !("title" in patch) || Object.keys(patch).length > 1);
  const updatePage = (patch: Partial<PageSettings>) => tab && updateTabById(tab.id, { page: { ...tab.page, ...patch } }, true);
  const onDirty = useCallback((id: string) => setTabs((ts) => ts.map((t) => (t.id === id && t.rev === t.savedRev ? { ...t, rev: t.rev + 1 } : t))), []);
  const lastDocAt = useRef(0);
  const regHist = useRef<Record<string, { past: { at: number; prev: any }[]; future: { prev: any }[] }>>({});
  const REG_KEYS = ["header", "footer", "firstHeader", "differentFirstPage"];
  const onDoc = useCallback((id: string, json: any) => { lastDocAt.current = Date.now(); setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, doc: json } : t))); }, []);
  const pageWithHistory = (id: string, patch: Partial<PageSettings>) => {
    const tt = tabById(id); if (!tt) return;
    if (REG_KEYS.some((k) => k in patch)) {
      const h = (regHist.current[id] ||= { past: [], future: [] });
      const prev: any = {}; for (const k of REG_KEYS) if (k in patch) prev[k] = (tt.page as any)[k];
      h.past.push({ at: Date.now(), prev }); if (h.past.length > 100) h.past.shift(); h.future = [];
    }
    updateTabById(id, { page: { ...tt.page, ...patch } }, true);
  };
  useEffect(() => {
    const e: any = ed;
    if (!e?.on) return;
    const f = ({ transaction }: any) => { if (transaction.docChanged && transaction.getMeta("addToHistory") !== false) lastDocAt.current = Date.now(); };
    e.on("transaction", f);
    return () => { e.off("transaction", f); };
  }, [ed]);
  const undoAny = (redo = false) => {
    if (!tab) return;
    const h = regHist.current[tab.id];
    const e: any = ed;
    const swap = (prev: any) => { const cur: any = {}; for (const k of Object.keys(prev)) cur[k] = (tab.page as any)[k]; updateTabById(tab.id, { page: { ...tab.page, ...prev } }, true); return cur; };
    if (!redo) {
      const top = h?.past[h.past.length - 1];
      if (top && (top.at > lastDocAt.current || !e?.can().undo())) { h.past.pop(); const cur = swap(top.prev); h.future.push({ prev: cur }); return; }
      e?.chain().focus().undo().run();
    } else {
      const top = h?.future[h.future.length - 1];
      if (top && !e?.can().redo()) { h.future.pop(); const cur = swap(top.prev); h.past.push({ at: Date.now(), prev: cur }); lastDocAt.current = 0; return; }
      e?.chain().focus().redo().run();
    }
  };

  const addTab = (t: DocTab, replacePristine = true) => {
    setTabs((ts) => {
      const only = ts.length === 1 && replacePristine && !isDirty(ts[0]) && ts[0].rev === 0 && !handles.current[ts[0].id] && JSON.stringify(ts[0].doc).length < 80;
      return only ? [t] : [...ts, t];
    });
    setActiveId(t.id);
    setFocusPane(0);
  };

  const closeTabNow = (id: string) => {
    setTabs((ts) => {
      const rest = ts.filter((t) => t.id !== id);
      return rest.length ? rest : [newTab(cfg)];
    });
    delete handles.current[id];
  };
  useEffect(() => {
    if (!tabs.length) return;
    if (!tabs.some((t) => t.id === activeId)) setActiveId(tabs[0].id);
    if (split !== "none" && !tabs.some((t) => t.id === splitId)) {
      const other = tabs.find((t) => t.id !== (tabs.some((x) => x.id === activeId) ? activeId : tabs[0].id));
      if (other) setSplitId(other.id); else setSplitState("none");
    }
  }, [tabs, activeId, splitId, split]);

  const requestClose = (id: string) => {
    if (tabs.length <= 1) { toast("Tek belge açık olduğu için kapatılamaz. Yeni belge açabilir ya da bu belgeyi kaydedip uygulamayı kapatabilirsiniz.", 5000); return; }
    const t = tabById(id);
    if (t && isDirty(t)) { setActiveId(id); setConfirm({ kind: "tab", tabId: id }); return; }
    if (t?.db?.dirty) {
      setActiveId(id);
      if (window.confirm("Bu belgeye özel veritabanında kaydedilmemiş değişiklikler var. Veritabanı JSON olarak kaydedilsin mi?\n\nTamam: kaydet ve kapat · İptal: kaydetmeden kapat")) { void dbSave("json").then((ok) => ok && closeTabNow(id)); return; }
    }
    closeTabNow(id);
  };

  const setSplit = (m: SplitMode) => {
    setSplitState(m);
    if (m !== "none") {
      let other = tabs.find((t) => t.id !== activeId);
      if (!other) { other = newTab(cfg); const o = other; setTabs((ts) => [...ts, o]); }
      setSplitId(other.id);
    } else setFocusPane(0);
  };

  // ---- dosya açma ----
  const openFiles = async (files: { name: string; data: ArrayBuffer; handle?: any; path?: string }[]) => {
    for (const f of files) {
      try {
        toast(f.name + " açılıyor…", 8000);
        const d = await openedToDoc(f as any);
        const t = newTab(cfg, {
          title: d.title, doc: d.doc, format: d.format === "doc" || d.format === "pdf" ? "docx" : (d.format as any), comments: d.comments, imported: d.imported,
          ...(d.page ? { page: d.page } : {}), ...(d.baseFont ? { baseFont: d.baseFont } : {}), ...(d.baseSize ? { baseSize: d.baseSize } : {}),
          ...(d.aw?.vars?.length ? { vars: d.aw.vars } : {}), ...(d.aw?.db ? { db: { ...d.aw.db, scope: "doc", dirty: false } } : {}),
        });
        if (f.handle || f.path) handles.current[t.id] = { handle: f.handle, path: f.path };
        addTab(t);
        toast(d.warnings.length ? d.warnings.join(" · ") : f.name + " açıldı", d.warnings.length ? 7000 : 2500);
      } catch (e: any) {
        toast("Açılamadı: " + (e?.message || e), 7000);
      }
    }
  };
  // "Birlikte aç" / çift tıklama (exe) ve PWA dosya işleyici ile gelen dosyalar
  useEffect(() => {
    (async () => {
      try {
        if (isTauri()) {
          const { invoke } = await import("@tauri-apps/api/core");
          const paths = (await invoke("launch_files")) as string[];
          const files: { name: string; data: ArrayBuffer; path?: string }[] = [];
          for (const path of paths) {
            const data = (await invoke("read_file_bytes", { path })) as ArrayBuffer;
            files.push({ name: path.split(/[\\/]/).pop() || path, data, path });
          }
          if (files.length) await openFiles(files);
        }
        const lq = (window as any).launchQueue;
        if (lq?.setConsumer) {
          lq.setConsumer(async (params: any) => {
            const files: any[] = [];
            for (const h of params.files || []) { const f = await h.getFile(); files.push({ name: f.name, data: await f.arrayBuffer(), handle: h }); }
            if (files.length) await openFiles(files);
          });
        }
      } catch (e: any) { toast("Dosya açılamadı: " + (e?.message || e), 6000); }
    })();
    // eslint-disable-next-line
  }, []);
  useEffect(() => {
    const h = (ev: any) => {
      const v = ev.detail;
      const t = newTab(cfg, { title: v.title, doc: v.doc, format: "docx", comments: [], imported: false, page: v.page, baseFont: v.baseFont, baseSize: v.baseSize });
      addTab(t);
      toast("Sürüm yeni sekmede açıldı");
    };
    const tp = () => setDlg({ name: "tocProps" });
    window.addEventListener("aw-toc-props", tp);
    window.addEventListener("aw-open-version", h);
    return () => { window.removeEventListener("aw-open-version", h); window.removeEventListener("aw-toc-props", tp); };
    // eslint-disable-next-line
  });
  const doOpen = async () => { try { await openFiles(await pickFiles()); } catch (e: any) { toast("Açılamadı: " + (e?.message || e)); } };

  // ---- kaydetme ----
  const getDoc = (t: DocTab) => {
    for (const p of [0, 1]) if (paneTab.current[p] === t.id && editors[p]) return editors[p].getJSON();
    return t.doc;
  };
  const getEditorFor = (t: DocTab) => [0, 1].map((p) => (paneTab.current[p] === t.id ? editors[p] : null)).find(Boolean) || null;

  const saveTab = async (t: DocTab, asFmt?: string): Promise<boolean> => {
    try {
      const doc: any = getDoc(t);
      const choose = asFmt === "choose";
      const e = getEditorFor(t);
      const build = async (fmt: string): Promise<{ bytes: Uint8Array; mime: string }> => {
        const mime = SAVE_TYPES.find((s) => s.ext === fmt)?.mime || "application/octet-stream";
        let bytes: Uint8Array;
        if (fmt === "docx") {
          bytes = await docxBytes({ title: stripExt(t.title), doc, page: t.page, comments: t.comments, rules: t.rules, baseFont: t.baseFont, baseSize: t.baseSize, author: cfg.author, toc: ([0, 1].map((p) => (paneTab.current[p] === t.id ? editors[p] : null)).find(Boolean) as any)?.storage?.toc?.entries }, { v: 1, vars: (t.vars || []).filter((v) => v.scope !== "global"), db: t.db || dbGlobal ? (() => { const d = t.db || dbGlobal!; return { ...d, scope: "doc", dirty: false, file: undefined }; })() : undefined });
        } else if (fmt === "html") {
          bytes = textBytes(htmlDocument(stripExt(t.title), e ? e.getHTML() : "", t.page, t.baseFont, t.baseSize));
        } else if (fmt === "md") bytes = textBytes(jsonToMarkdown(doc));
        else bytes = textBytes(e ? e.getText({ blockSeparator: "\n\n" }) : "");
        return { bytes, mime };
      };
      const fmt0 = (choose ? "docx" : asFmt || t.format) as string;
      const saveAs = !!asFmt;
      const h = handles.current[t.id] || {};
      const same = !choose && fmt0 === t.format;
      if (!saveAs && t.imported && !t.confirmedOverwrite && h.handle && !window.confirm("Bu dosya başka bir programda oluşturulmuş. Üzerine yazılırsa bazı biçimlendirmeler sadeleşebilir. Devam edilsin mi?")) return false;
      const base = stripExt(t.title) + "." + fmt0;
      const first = choose ? undefined : await build(fmt0);
      const r = await saveBytes({ suggestedName: base, bytes: first?.bytes, mime: first?.mime || SAVE_TYPES[0].mime, make: choose ? (x) => build(x) : undefined, handle: same && !saveAs ? h.handle : undefined, path: same && !saveAs ? h.path : undefined, saveAs });
      if (!r) return false;
      const fmt = choose ? (r.ext || "docx") : fmt0;
      handles.current[t.id] = { handle: r.handle, path: r.path };
      updateTabById(t.id, { title: r.name, format: fmt as any, savedRev: t.rev, imported: false, confirmedOverwrite: true });
      saveVersion({ ...t, title: r.name }, doc, "Kayıt", true);
      toast("Kaydedildi: " + r.name);
      return true;
    } catch (er: any) {
      toast("Kaydedilemedi: " + (er?.message || er), 7000);
      return false;
    }
  };

  // ---- tablo işlemleri ----
  const tableOpsFor = (e: any) => {
    const w = tab ? cmToPx(pageDims(tab.page).w - tab.page.margins.left - tab.page.margins.right) : 600;
    return tableOps(e, { formula: () => setDlg({ name: "formula" }), keyword: () => setDlg({ name: "keyword" }), rules: () => setDlg({ name: "rules" }), border: () => setDlg({ name: "border" }), color: () => setDlg({ name: "cellColor" }), textWidthPx: w, props: () => setDlg({ name: "tableProps" }) });
  };

  // ---- dikte ----
  const toggleDictation = () => {
    if (stopDict.current) { stopDict.current(); stopDict.current = null; setDictStatus(""); return; }
    if (!ed) return;
    const target = ed;
    stopDict.current = startDictation(
      { lang: cfg.dictationLang, engine: ((cfg as any).dictationEngine || "web") as any, keys, models: cfg.aiModels, prevEndsSentence: () => charBeforeEndsSentence(target) },
      {
        onText: (t) => {
          let useAi = false;
          try { useAi = localStorage.getItem("aw.dictAi") === "1" && keys.some((k: any) => k.active && k.key); } catch { /* yok say */ }
          if (!useAi || t.trim().length < 4) return insertDictated(target, t);
          const prevEnds = charBeforeEndsSentence(target);
          void callAi(keys, cfg.aiModels, "Aşağıdaki sesli dikte metnini yalnızca Türkçe dilbilgisi, yazım ve noktalama açısından düzelt. Anlamı değiştirme, ekleme yapma, açıklama yazma; sadece düzeltilmiş metni döndür." + (prevEnds ? " Metin yeni bir cümle başlıyor." : " Metin önceki cümlenin devamı olabilir; gerekmedikçe büyük harfle başlatma.") + "\n\nMetin: " + t)
            .then((r) => insertDictated(target, r || t), () => insertDictated(target, t));
        },
        onInterim: (t) => setDictStatus("Dinleniyor… " + t),
        onState: (s) => setDictStatus(s === "idle" ? "" : s === "processing" ? "Metne çevriliyor…" : "Dinleniyor… konuşun"),
        onError: (m) => { toast(m, 6000); stopDict.current?.(); stopDict.current = null; setDictStatus(""); },
      }
    );
  };

  // ---- eylemler ----
  const act = (id: string) => {
    const e = ed;
    const t = tab;
    if (id.startsWith("saveAs:")) return t && saveTab(t, id.slice(7));
    if (id.startsWith("t:")) { if (!e) return; const op = tableOpsFor(e).find((o) => o.id === id.slice(2)); return op?.run(); }
    switch (id) {
      case "newDoc": return addTab(newTab(cfg), false);
      case "open": return doOpen();
      case "save": return t && saveTab(t);
      case "print": return t && (e?.commands.blur(), printDoc(t));
      case "find": return e && setDlg({ name: "find" });
      case "pageBreak": return e?.chain().focus().insertPageBreak().run();
      case "bold": return e && ch(e).toggleBold().run();
      case "italic": return e && ch(e).toggleItalic().run();
      case "underline": return e && ch(e).toggleUnderline().run();
      case "strike": return e && ch(e).toggleStrike().run();
      case "alignLeft": return e && ch(e).setTextAlign("left").run();
      case "alignCenter": return e && ch(e).setTextAlign("center").run();
      case "alignRight": return e && ch(e).setTextAlign("right").run();
      case "alignJustify": return e && ch(e).setTextAlign("justify").run();
      case "bulletList": return e && e.commands.setListStyle("disc", "bullet");
      case "orderedList": return e && e.commands.setListStyle("decimal", "ordered");
      case "aiPanel": return setSide(side === "ai" ? null : "ai");
      case "dictation": return toggleDictation();
      case "comment": return e && setDlg({ name: "comment" });
      case "acceptAll": return e && acceptAll(e);
      case "rejectAll": return e && rejectAll(e);
      case "insertImage": return fileInput.current?.click();
      case "recovery": return loadRecovery();
      case "properties": return e && setDlg({ name: "properties" });
      case "pageSetup": return setDlg({ name: "pageSetup" });
      case "numbering": return e && setDlg({ name: "numbering" });
      case "settings": return setDlg({ name: "settings" });
      case "manual": return setDlg({ name: "manual" });
      case "about": return setDlg({ name: "about" });
    }
  };

  const ctx: Ctx = {
    cfg, setCfg, ed, tab, updateTab, updatePage, dlg: (name, props) => setDlg({ name, props }), toast, act, side, setSide, split, setSplit,
    dictating: !!dictStatus, userStyles, setUserStyles, tableMenu: (x, y) => setTblMenu({ x, y }),
    undo: () => undoAny(false), redo: () => undoAny(true), db: effDb, applyDb, dbPick, dbSave: (f) => void dbSave(f),
  };

  // ---- biçim yapıştır: kopyalarken biçimi hatırla; Ctrl+Alt+V ile uygula ----
  useEffect(() => {
    const cp = () => { if (ed && ed.isFocused) { const f = captureFormat(ed); if (f) copiedFormat.fmt = f; } };
    const key = (ev: KeyboardEvent) => { if (ev.shiftKey && ev.key === "F3" && ed && ed.isFocused) { ev.preventDefault(); cycleCase(ed); return; } if ((ev.ctrlKey || ev.metaKey) && ev.altKey && ev.key.toLowerCase() === "v" && ed && ed.isFocused) { ev.preventDefault(); if (!pasteFormat(ed)) toast("Önce biçimi alınacak metni kopyalayın (Ctrl+C)"); } };
    document.addEventListener("copy", cp, true); document.addEventListener("cut", cp, true); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("copy", cp, true); document.removeEventListener("cut", cp, true); document.removeEventListener("keydown", key); };
  }, [ed]);

  // ---- biçim boyacısı: metin seçilince uygula, Esc ile vazgeç ----
  useEffect(() => {
    const up = () => { setTimeout(() => { if (painter.preset && ed && ed.isFocused) { if (applyPainter(ed)) toast("Biçim uygulandı"); } }, 0); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape" && painter.preset) { painter.preset = null; document.body.classList.remove("aw-painting"); } };
    document.addEventListener("mouseup", up); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mouseup", up); document.removeEventListener("keydown", key); };
  }, [ed]);

  // ---- global kısayollar ----
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "a" && ed) {
        const t = ev.target as HTMLElement | null;
        const inField = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable === true && !t.closest(".ProseMirror"));
        if (!inField) {
          ev.preventDefault();
          ev.stopPropagation();
          ed.chain().focus().selectAll().run();
          return;
        }
      }
      for (const [k, spec] of Object.entries(cfg.shortcuts)) {
        const a = SHORTCUT_ACTIONS[k];
        if (a && matchShortcut(spec as string, ev)) {
          if (["bold", "italic", "underline", "strike", "alignLeft", "alignCenter", "alignRight", "alignJustify", "bulletList", "orderedList", "pageBreak", "comment", "find"].includes(a) && !ed) continue;
          ev.preventDefault();
          ev.stopPropagation();
          act(a);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // ---- otomatik kayıt / kurtarma ----
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  openTitles.get = () => tabsRef.current.map((t) => t.title);
  const edRef = useRef(editors);
  edRef.current = editors;
  const snapshot = async () => {
    const dirty = tabsRef.current.filter(isDirty).map((t) => {
      let doc: any = t.doc;
      for (const p of [0, 1]) if (paneTab.current[p] === t.id && edRef.current[p]) doc = edRef.current[p].getJSON();
      return { ...t, doc };
    });
    if (dirty.length) await kvSet("recovery", { at: Date.now(), tabs: dirty });
    else await kvDel("recovery");
  };
  useEffect(() => { const i = setInterval(snapshot, Math.max(5, cfg.autoSaveSeconds) * 1000); return () => clearInterval(i); }, [cfg.autoSaveSeconds]);
  useEffect(() => { (async () => { const r = await kvGet<any>("recovery"); if (r?.tabs?.length) setRecovery(r); })(); }, []);
  const loadRecovery = async () => {
    const r = recovery || (await kvGet<any>("recovery"));
    if (!r?.tabs?.length) return toast("Kurtarılacak oturum yok.");
    const taken: string[] = [];
    for (const t of r.tabs) {
      let title = t.title;
      if (/^Belge\s?\d+\./i.test(title || "")) { // adsız belge: Kurtarma1, Kurtarma2… (açık sekmelere göre ilk boş numara)
        title = `Kurtarma${lowestFreeNo("Kurtarma", taken)}${(title.match(/\.[^.]+$/) || [".docx"])[0]}`;
        taken.push(title);
      }
      addTab({ ...t, title, id: uid("tab"), rev: 1, savedRev: 0 }, false);
    }
    setRecovery(null);
    toast(`${r.tabs.length} belge kurtarıldı.`);
  };

  // ---- kapatma koruması ----
  useEffect(() => {
    const bu = (e: BeforeUnloadEvent) => { if (tabsRef.current.some(isDirty) || dbDirtyRef.current()) { snapshot(); e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", bu);
    let un: any;
    if (isTauri()) {
      // Çarpıya basılınca Rust tarafı "aw-close-request" olayı gönderir; kaydedilmemiş belge yoksa doğrudan kapanır
      Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]).then(async ([ev, core]) => {
        un = await ev.listen("aw-close-request", () => { if (tabsRef.current.some(isDirty) || dbDirtyRef.current()) openExitRef.current(); else void quitRef.current(); });
        await core.invoke("frontend_ready");
      }).catch(() => {});
    }
    return () => { window.removeEventListener("beforeunload", bu); un?.(); };
  }, []);
  const dbDirtyRef = useRef(dbDirty);
  dbDirtyRef.current = dbDirty;
  const [exitSave, setExitSave] = useState<Record<string, boolean>>({});
  const openExit = () => { setExitSave(Object.fromEntries(tabsRef.current.filter(isDirty).map((t) => [t.id, true]))); setConfirm({ kind: "app" }); };
  const openExitRef = useRef(openExit); openExitRef.current = openExit;
  const quitRef = useRef<() => Promise<void>>(async () => {});
  const quitApp = async () => { try { const { getCurrentWindow } = await import("@tauri-apps/api/window"); await kvDel("recovery"); await getCurrentWindow().destroy(); } catch { window.close(); } };
  quitRef.current = quitApp;

  // ---- sürükle bırak ----
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      const fs = Array.from(e.dataTransfer?.files || []);
      const docs = fs.filter((f) => /\.(docx|doc|pdf|txt|html?|md)$/i.test(f.name));
      if (!docs.length) return;
      e.preventDefault();
      openFiles(await readDroppedFiles(docs));
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  });

  useEffect(() => { document.title = (tab ? (isDirty(tab) ? "• " : "") + tab.title + " — " : "") + "AkıllıWord"; }, [tab?.title, tab && isDirty(tab)]);

  // ---- bağlam menüsü içeriği ----
  const [ctxSub, setCtxSub] = useState("");
  const renderCtx = () => {
    const e = ed;
    if (!e) return null;
    const close = () => { setCtxMenu(null); setCtxSub(""); };
    const row = (ids: string[]) => <div className="aw-row" style={{ gap: 2, padding: "2px 4px" }}>{ids.map((i) => <React.Fragment key={i}>{renderItem(i, ctx)}</React.Fragment>)}</div>;
    const sections: Record<string, React.ReactNode> = {
      clipboard: (
        <>
          <MenuItem label="Kes" k="Ctrl+X" onClick={() => { document.execCommand("cut"); close(); }} />
          <MenuItem label="Kopyala" k="Ctrl+C" onClick={() => { document.execCommand("copy"); close(); }} />
          <MenuItem label="Yapıştır (düz metin)" k="Ctrl+V" onClick={async () => { close(); try { const t = await navigator.clipboard.readText(); e.chain().focus().insertContent(t.split(/\r?\n/).flatMap((l: string, i: number) => (i ? [{ type: "hardBreak" }, ...(l ? [{ type: "text", text: l }] : [])] : l ? [{ type: "text", text: l }] : []))).run(); } catch { toast("Yapıştırmak için Ctrl+V kullanın."); } }} />
          <MenuItem label="Biçim yapıştır" k="Ctrl+Alt+V" onClick={() => { close(); if (!pasteFormat(e)) toast("Önce biçimi alınacak metni kopyalayın (Ctrl+C)"); }} />
          <Sep />
        </>
      ),
      format: (
        <>
          {row(["bold", "italic", "underline", "strike", "text-color", "highlight"])}
          <div className="aw-row" style={{ padding: "2px 6px" }}>
            <select className="aw-sel font" value={currentFont(e)} onChange={(ev) => { setFont(e, ev.target.value); close(); }}><option value="">Yazı tipi</option>{cfg.fonts.map((f) => <option key={f}>{f}</option>)}</select>
            <select className="aw-sel size" value={currentSizePt(e)} onChange={(ev) => { setSize(e, ev.target.value); close(); }}><option value="">Boyut</option>{cfg.sizes.map((s) => <option key={s}>{s}</option>)}</select>
          </div>
          <Flyout label="Büyük/küçük harf (Aa)" open={ctxSub === "case"} onOpen={() => setCtxSub("case")}>
            <CaseMenuBody e={e} onDone={close} />
          </Flyout>
          <Sep />
        </>
      ),
      paragraph: (<>{row(["align-left", "align-center", "align-right", "align-justify", "bullet-menu", "number-menu"])}<Sep /></>),
      styles: (
        <>
          <Flyout label="Stiller" open={ctxSub === "styles"} onOpen={() => setCtxSub("styles")}>
            <StyleGalleryBody e={e} presets={[...cfg.stylePresets, ...userStyles]} userIds={new Set(userStyles.map((u) => u.id))} onDone={close} onSave={() => { close(); setDlg({ name: "saveStyle" }); }} />
          </Flyout>
          <Sep />
        </>
      ),
      table: currentTable(e.state) ? (
        <>
          <Flyout label="Tablo" open={ctxSub === "table"} onOpen={() => setCtxSub("table")}>
            <div style={{ maxHeight: "70vh", overflowY: "auto" }}><TableMenu ops={tableOpsFor(e)} onDone={close} onProps={() => setDlg({ name: "tableProps" })} /></div>
          </Flyout>
          <Sep />
        </>
      ) : null,
      variable: (<><MenuItem label="Seçimi değişken olarak kaydet…" onClick={() => { close(); setDlg({ name: "variables", props: { fromSelection: true } }); }} /><MenuItem label="Değişkenler…" onClick={() => { close(); setDlg({ name: "variables" }); }} /><Sep /></>),
      toc: (() => { let has = false; e.state.doc.descendants((n: any) => { if (n.type.name === "toc") has = true; return !has; }); return has ? <MenuItem label="İçindekiler biçimi…" onClick={() => { close(); setDlg({ name: "tocProps" }); }} /> : null; })(),
      comment: <MenuItem label="Yorum ekle" onClick={() => { close(); setDlg({ name: "comment" }); }} />,
      ai: <MenuItem label="✨ Yapay zeka ile…" onClick={() => { close(); setSide("ai"); }} />,
    };
    // üstteki şeridin sekmeleri (Giriş, Ekle, Düzen…) açılır listeler olarak
    const ribbonSubs = (
      <>
        <Sep />
        {cfg.ribbon.map((rt) => (
          <Flyout key={rt.id} label={rt.label} open={ctxSub === "rb:" + rt.id} onOpen={() => setCtxSub("rb:" + rt.id)}>
            <div style={{ maxWidth: 400, maxHeight: "70vh", overflowY: "auto", padding: "2px 6px 6px" }}>
              {rt.groups.map((g) => (
                <div key={g.label}>
                  <div className="aw-mh">{g.label}</div>
                  <div className="aw-row" style={{ gap: 2, flexWrap: "wrap" }}>{g.items.map((i) => <React.Fragment key={i}>{renderItem(i, ctx)}</React.Fragment>)}</div>
                </div>
              ))}
            </div>
          </Flyout>
        ))}
      </>
    );
    return <>{cfg.contextMenu.map((k) => <React.Fragment key={k}>{sections[k]}</React.Fragment>)}{ribbonSubs}</>;
  };

  const dlgClose = () => setDlg(null);
  const paneEls = [0, 1].map((p) => {
    if (p === 1 && split === "none") return null;
    const t = tabById(paneIds[p]);
    if (!t) return null;
    paneTab.current[p] = t.id;
    return (
      <EditorPane
        key={t.id + ":" + p}
        paneId={p}
        tab={t}
        cfg={cfg}
        focused={focusPane === p}
        variables={effVars}
        dictating={focusPane === p ? dictStatus : ""}
        onFocus={() => setFocusPane(p)}
        onReady={(e) => setEditors((m) => (m[p] === e ? m : { ...m, [p]: e }))}
        onDoc={onDoc}
        onDirty={onDirty}
        onTick={() => setTick((n) => n + 1)}
        onContext={(x, y) => { setFocusPane(p); setCtxSub(""); setCtxMenu({ x, y }); }}
        onListProps={() => setDlg({ name: "listProps" })}
        onRegion={(kind) => setDlg({ name: "regionEdit", props: { kind } })}
        onTableMenu={(x, y) => setTblMenu({ x, y })}
        onTableMenuClose={() => setTblMenu(null)}
        onPage={pageWithHistory}
        onCommentClick={() => setSide("review")}
        renderFloat={(e) => cfg.floatingBar.map((i) => <React.Fragment key={i}>{renderItem(i, { ...ctx, ed: e })}</React.Fragment>)}
      />
    );
  });

  return (
    <div className="aw-app">
      <div className="aw-top">
        <button className="aw-filebtn" onClick={() => setFileOpen(true)}>Dosya</button>
        <div className="aw-brand">AkıllıWord</div>
        <div className="aw-tabs">
          {tabs.map((t) => (
            <button key={t.id} className={"aw-tab" + (t.id === curId ? " active" : "")} onClick={() => (focusPane === 1 && split !== "none" ? setSplitId(t.id) : setActiveId(t.id))} onAuxClick={(e) => { if (e.button === 1) requestClose(t.id); }} onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, id: t.id }); }} title={t.title}>
              {isDirty(t) && <span className="dot" />}
              <span className="t">{t.title}</span>
              <span className="x" onClick={(e) => { e.stopPropagation(); requestClose(t.id); }}>✕</span>
            </button>
          ))}
          <button className="aw-tab" onClick={() => act("newDoc")} title="Yeni belge">＋</button>
        </div>
        <DbNav x={ctx} compact />
        <div className="aw-topbtns">
          <button title="Sesli dikte (Ctrl+Alt+D) — konuşarak yazın" className={dictStatus ? "aw-mic on" : "aw-mic"} onClick={() => act("dictation")}>🎤</button>
          <button title="Kaydet (Ctrl+S)" onClick={() => act("save")}>💾</button>
          <button title="Yazdır (Ctrl+P)" onClick={() => act("print")}>🖨</button>
          <button title="Ayarlar" onClick={() => act("settings")}>⚙</button>
          <button title="Kılavuz" onClick={() => act("manual")}>?</button>
        </div>
      </div>
      <input ref={dbFileRef} type="file" accept=".xlsx,.csv,.tsv,.txt,.json,.hk" style={{ display: "none" }} onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void dbLoadFile(f); ev.target.value = ""; }} />
      <Ribbon x={ctx} collapsed={collapsed} setCollapsed={setCollapsed} />
      <div className="aw-work">
        <div className={"aw-panes " + (split === "none" ? "" : "split " + split)}>{paneEls}</div>
        {side && (
          <div className="aw-side">
            <div className="hd"><span>{side === "ai" ? "✨ Yapay zeka" : "İnceleme"}</span><button className="aw-btn" onClick={() => setSide(null)}>✕</button></div>
            <div className="bd">
              {side === "ai" && <AiPanel x={ctx} keys={keys} setKeys={setKeys} />}
              {side === "review" && tab && <ReviewPanel x={ctx} comments={tab.comments} setComments={(c) => updateTab({ comments: c })} />}
            </div>
          </div>
        )}
      </div>

      <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f && ed) insertImageFile(ed, f); e.target.value = ""; }} />

      {fileOpen && <FileMenu x={ctx} close={() => setFileOpen(false)} />}
      {tabMenu && (() => {
        const tt = tabById(tabMenu.id);
        if (!tt) return null;
        const close = () => setTabMenu(null);
        const on = (f: () => void) => () => { close(); setActiveId(tt.id); setTimeout(f, 0); };
        return (
          <Popup x={tabMenu.x} y={tabMenu.y} onClose={close}>
            <MenuItem label="Aç…" k="Ctrl+O" onClick={() => { close(); act("open"); }} />
            <MenuItem label="Yeni belge" onClick={() => { close(); act("newDoc"); }} />
            <Sep />
            <MenuItem label="Kaydet" k="Ctrl+S" onClick={on(() => saveTab(tt))} />
            <MenuItem label="Farklı kaydet…" k="Ctrl+Shift+S" onClick={on(() => saveTab(tt, "choose"))} />
            <Sep />
            <MenuItem label="Yazdır / PDF" onClick={on(() => printDoc(tt))} />
            <Sep />
            <MenuItem label="Sekmeyi kapat" danger onClick={() => { close(); requestClose(tt.id); }} />
          </Popup>
        );
      })()}
      {ctxMenu && ed && <Popup x={ctxMenu.x} y={ctxMenu.y} onClose={() => setCtxMenu(null)}>{renderCtx()}</Popup>}
      {tblMenu && ed && <Popup x={tblMenu.x} y={tblMenu.y} onClose={() => setTblMenu(null)}><TableMenu ops={tableOpsFor(ed)} onDone={() => setTblMenu(null)} onProps={() => setDlg({ name: "tableProps" })} /></Popup>}

      {dlg && dlg.name === "settings" && <Settings x={ctx} keys={keys} setKeys={setKeys} close={dlgClose} />}
      {dlg && dlg.name === "manual" && <Manual close={dlgClose} />}
      {dlg && dlg.name === "comment" && ed && tab && <CommentDlg x={ctx} comments={tab.comments} setComments={(c) => updateTab({ comments: c })} close={dlgClose} />}
      {dlg && dlg.name === "about" && <Modal title="AkıllıWord hakkında" size="narrow" onClose={dlgClose}><div className="aw-note">Sürüm {VERSION}. Gerçek .docx okuyup yazan, sayfa düzenli, yapılandırma dosyasıyla özelleştirilebilir kelime işlemci.</div></Modal>}
      {dlg && !["settings", "manual", "comment", "about"].includes(dlg.name) && tab && <Dialogs x={ctx} name={dlg.name} props={dlg.props} close={dlgClose} vars={effVars} setVars={setAllVars} db={effDb} setDb={setDb} keys={keys} setKeys={setKeys} />}

      {confirm && (
        <Modal title="Kaydedilmemiş değişiklikler" size="narrow" onClose={() => setConfirm(null)} footer={
          <>
            <button className="aw-secondary" onClick={() => setConfirm(null)}>İptal</button>
            <button className="aw-dangerbtn" onClick={() => { const c = confirm; setConfirm(null); if (c.kind === "tab") closeTabNow(c.tabId!); else quitApp(); }}>{confirm.kind === "app" ? "Hiçbirini kaydetme" : "Kaydetme"}</button>
            <button className="aw-primary" onClick={async () => {
              const c = confirm;
              if (c.kind === "tab") { const t = tabById(c.tabId!); if (t && (await saveTab(t))) { setConfirm(null); closeTabNow(t.id); } }
              else { for (const t of tabsRef.current.filter(isDirty)) if (exitSave[t.id] !== false && !(await saveTab(t))) return; if (dbDirty() && !(await dbSave("json"))) return; setConfirm(null); quitApp(); }
            }}>{confirm.kind === "app" ? "Tamam" : "Kaydet"}</button>
          </>
        }>
          <div>{confirm.kind === "tab" ? `“${tabById(confirm.tabId!)?.title}” belgesindeki değişiklikler kaydedilsin mi?` : (
            <>
              <div>Kaydedilmemiş belgeler var. Her biri için seçin:</div>
              <div className="aw-exitlist">
                {tabsRef.current.filter(isDirty).map((t) => (
                  <label key={t.id}>
                    <span className="nm" title={t.title}>📄 {t.title}</span>
                    <select value={exitSave[t.id] === false ? "no" : "yes"} onChange={(e) => setExitSave({ ...exitSave, [t.id]: e.target.value === "yes" })}>
                      <option value="yes">Kaydet</option>
                      <option value="no">Kaydetme</option>
                    </select>
                  </label>
                ))}
              </div>
              <div className="aw-note">Tamam: seçilenler kaydedilir, sonra program kapanır. İptal: kapatmaktan vazgeçer.</div>
            </>
          )}{dbDirty() && <div className="aw-note" style={{ marginTop: 8 }}>Veritabanında kaydedilmemiş değişiklikler var — “Kaydet” veritabanını da JSON olarak kaydeder.</div>}</div>
        </Modal>
      )}
      {recovery && (
        <Modal title="Belgeler kurtarılabilir" size="narrow" onClose={() => setRecovery(null)} footer={<><button className="aw-secondary" onClick={() => { kvDel("recovery"); setRecovery(null); }}>Sil</button><button className="aw-primary" onClick={loadRecovery}>Kurtar</button></>}>
          <div>Önceki oturumda kaydedilmemiş {recovery.tabs.length} belge bulundu ({new Date(recovery.at).toLocaleString("tr-TR")}).</div>
          <div className="aw-note">{recovery.tabs.map((t: DocTab) => t.title).join(", ")}</div>
        </Modal>
      )}
      {toastApi.msg && <div className="aw-toast">{toastApi.msg}</div>}
    </div>
  );
}
