import React, { useEffect, useRef, useState } from "react";
import {
  Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  List, ListOrdered, Table as TableIcon, Printer, Download, Upload, Plus, X,
  Columns, Rows, Sparkles, Mic, MicOff, BookOpen, Settings, Key, MessageSquare,
  Shapes, Sun, Moon, Eye, Contrast, Calculator
} from "lucide-react";
import {
  ApiKeyEntry, DocumentTab, DynamicAppConfig, PasteMode, SmartVariable, SplitMode, ThemeMode
} from "./types";
import { loadAppConfig, saveAppConfig } from "./config/appConfig";
import { EditorPane } from "./components/EditorPane";
import { UserManualModal } from "./components/UserManualModal";
import { exportAsTextOrHtml, exportToDocx, importFileToHtml } from "./utils/fileIo";
import { loadApiKeys, parseApiKeysTxt, runAiTextAction, saveApiKeys } from "./utils/aiService";
import { evaluateTableFormulas, extractTableColumns } from "./utils/tableFormulas";

const TABS_STORAGE = "akilliword_tabs_v1";
const VARS_STORAGE = "akilliword_vars_v1";

function createBlankTab(index: number): DocumentTab {
  return {
    id: `tab_${Date.now()}_${index}`,
    title: `Belge ${index}.docx`,
    content: "<h1>Yeni Belge</h1><p>Yazmaya başlayın veya sağ tıklayarak tanımlı biçimleri kullanın.</p>",
    updatedAt: Date.now(),
    trackChanges: false,
    comments: [],
    pageSettings: {
      headerText: "",
      footerText: "",
      showPageNumbers: true,
      excludeFirstPage: false,
      startPageNumber: 1,
      letterheadTitle: "",
      letterheadSubtitle: "",
    },
  };
}

export function App() {
  const [tabs, setTabs] = useState<DocumentTab[]>(() => {
    try {
      const saved = localStorage.getItem(TABS_STORAGE);
      return saved ? JSON.parse(saved) : [createBlankTab(1)];
    } catch {
      return [createBlankTab(1)];
    }
  });
  const [activeTabId, setActiveTabId] = useState<string>(tabs[0]?.id || "");
  const [secondaryTabId, setSecondaryTabId] = useState<string>("");
  const [splitMode, setSplitMode] = useState<SplitMode>("none");
  const [ribbonTab, setRibbonTab] = useState<"home" | "insert" | "layout" | "review" | "ai" | "settings">("home");
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [pasteMode, setPasteMode] = useState<PasteMode>("adapt");
  const [config, setConfig] = useState<DynamicAppConfig>(() => loadAppConfig());
  const [variables, setVariables] = useState<SmartVariable[]>(() => {
    try {
      const v = localStorage.getItem(VARS_STORAGE);
      return v ? JSON.parse(v) : [{ key: "/adres", value: "Örnek Mah. Cumhuriyet Cad. No:1, İstanbul" }];
    } catch {
      return [];
    }
  });
  const [apiKeys, setApiKeys] = useState<ApiKeyEntry[]>(() => loadApiKeys());
  const [manualOpen, setManualOpen] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Hazır");
  const [showComments, setShowComments] = useState(false);
  const activeEditorRef = useRef<any>(null);
  const recognitionRef = useRef<any>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const secondaryTab = tabs.find((t) => t.id === secondaryTabId);

  useEffect(() => {
    localStorage.setItem(TABS_STORAGE, JSON.stringify(tabs));
  }, [tabs]);

  useEffect(() => {
    localStorage.setItem(VARS_STORAGE, JSON.stringify(variables));
  }, [variables]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const updateTab = (id: string, patch: Partial<DocumentTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t)));
  };

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { title, html } = await importFileToHtml(file);
      const newTab = createBlankTab(tabs.length + 1);
      newTab.title = title;
      newTab.content = html;
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      setStatusMsg(`${title} açıldı.`);
    } catch {
      setStatusMsg("Dosya okunamadı.");
    }
    e.target.value = "";
  };

  const handleAssignVariable = (selectedText: string) => {
    const key = prompt("Bu metin için kısa anahtar kelime girin (ör. /adres, @tel):");
    if (!key) return;
    setVariables((prev) => [...prev.filter((v) => v.key !== key), { key, value: selectedText }]);
    setStatusMsg(`'${key}' değişkeni tüm belgeler için kaydedildi.`);
  };

  const handleInsertVariable = (val: string) => {
    activeEditorRef.current?.chain().focus().insertContent(val).run();
  };

  const handleInsertShape = (shape: "rect" | "circle" | "arrow") => {
    const svgMap = {
      rect: '<p><span style="display:inline-block;padding:10px 18px;border:2px solid #2563eb;background:#eff6ff;border-radius:6px;">Metin Kutusu</span></p>',
      circle: '<p><span style="display:inline-flex;align-items:center;justify-content:center;width:80px;height:80px;border:2px solid #16a34a;background:#f0fdf4;border-radius:50%;">Daire</span></p>',
      arrow: '<p><strong>———▶</strong></p>',
    };
    activeEditorRef.current?.chain().focus().insertContent(svgMap[shape]).run();
  };

  const toggleDictation = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatusMsg("Bu cihazda tarayıcı ses tanıma desteklenmiyor.");
      return;
    }
    if (dictating && recognitionRef.current) {
      recognitionRef.current.stop();
      setDictating(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "tr-TR";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev: any) => {
      let transcript = ev.results[ev.results.length - 1][0].transcript;
      transcript = transcript
        .replace(/\bvirgül\b/gi, ",")
        .replace(/\bnokta\b/gi, ".")
        .replace(/\byeni satır\b/gi, "\n");
      activeEditorRef.current?.chain().focus().insertContent(transcript + " ").run();
    };
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    rec.start();
    setDictating(true);
    setStatusMsg("Dinleniyor (Türkçe)...");
  };

  const handleAiAction = async (instruction: string) => {
    const ed = activeEditorRef.current;
    if (!ed) return;
    const { from, to } = ed.state.selection;
    const selected = ed.state.doc.textBetween(from, to, " ").trim();
    const targetText = selected || ed.getText().slice(-600);
    setStatusMsg("Yapay zeka yanıtlıyor...");
    try {
      const reply = await runAiTextAction(
        `${instruction}\n\nMetin:\n${targetText}`,
        apiKeys,
        (updated) => {
          setApiKeys(updated);
          saveApiKeys(updated);
        }
      );
      ed.chain().focus().insertContent(reply).run();
      setStatusMsg("AI işlemi tamamlandı.");
    } catch (err: any) {
      setStatusMsg(err.message || "AI hatası.");
    }
  };

  const handleApiKeyTxtUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseApiKeysTxt(text);
    const merged = [...apiKeys, ...parsed];
    setApiKeys(merged);
    saveApiKeys(merged);
    setStatusMsg(`${parsed.length} API anahtarı içe aktarıldı.`);
    e.target.value = "";
  };

  const handleConfigImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const next = { ...config, ...JSON.parse(await file.text()) };
      setConfig(next);
      saveAppConfig(next);
      setStatusMsg("Dinamik yapılandırma derlemesiz güncellendi.");
    } catch {
      setStatusMsg("Geçersiz JSON yapılandırması.");
    }
  };

  const tableCols = extractTableColumns(activeTab.content);

  return (
    <div className="app-shell">
      {/* Top Document Tabs */}
      <header className="top-tabs-bar">
        <div className="tabs-list">
          {tabs.map((t) => (
            <div
              key={t.id}
              className={`doc-tab ${t.id === activeTab.id ? "active" : ""}`}
              onClick={() => setActiveTabId(t.id)}
            >
              <span>{t.title}</span>
              {tabs.length > 1 && (
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rest = tabs.filter((x) => x.id !== t.id);
                    setTabs(rest);
                    if (activeTabId === t.id) setActiveTabId(rest[0].id);
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ))}
          <button
            className="icon-btn"
            title="Yeni Belge"
            onClick={() => {
              const nt = createBlankTab(tabs.length + 1);
              setTabs((p) => [...p, nt]);
              setActiveTabId(nt.id);
            }}
          >
            <Plus size={16} />
          </button>
        </div>

        <div className="top-actions">
          <select
            className="compact-select"
            value={pasteMode}
            onChange={(e) => setPasteMode(e.target.value as PasteMode)}
            title="Yapıştırma Modu"
          >
            <option value="adapt">Yapıştır: Biçime Uyarla</option>
            <option value="plain">Yapıştır: Düz Metin</option>
            <option value="source">Yapıştır: Kaynak Biçim</option>
          </select>
          <button className="icon-btn" onClick={() => setTheme("light")} title="Açık Tema"><Sun size={15} /></button>
          <button className="icon-btn" onClick={() => setTheme("dark")} title="Koyu Tema"><Moon size={15} /></button>
          <button className="icon-btn" onClick={() => setTheme("sepia")} title="Sepya Okuma"><Eye size={15} /></button>
          <button className="icon-btn" onClick={() => setTheme("contrast")} title="Yüksek Kontrast"><Contrast size={15} /></button>
          <button className="icon-btn" onClick={() => setManualOpen(true)} title="Kullanım Kılavuzu"><BookOpen size={16} /></button>
        </div>
      </header>

      {/* Ribbon Navigation */}
      <nav className="ribbon-nav">
        {[
          ["home", "Giriş"],
          ["insert", "Ekle & Tablo"],
          ["layout", "Sayfa & Antet"],
          ["review", "İnceleme & Böl"],
          ["ai", "Yapay Zeka"],
          ["settings", "Ayarlar & OTA"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={`ribbon-tab-btn ${ribbonTab === id ? "active" : ""}`}
            onClick={() => setRibbonTab(id as any)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Ribbon Toolbar */}
      <div className="ribbon-toolbar">
        {ribbonTab === "home" && (
          <>
            <label className="tool-btn">
              <Upload size={15} /> Aç
              <input type="file" accept=".docx,.html,.txt,.md" hidden onChange={handleOpenFile} />
            </label>
            <button className="tool-btn" onClick={() => exportToDocx(activeTab, variables)}>
              <Download size={15} /> .DOCX Kaydet
            </button>
            <button className="tool-btn" onClick={() => exportAsTextOrHtml(activeTab, variables, "html")}>HTML</button>
            <button className="tool-btn" onClick={() => exportAsTextOrHtml(activeTab, variables, "txt")}>TXT</button>
            <button className="tool-btn" onClick={() => window.print()}><Printer size={15} /> Yazdır / PDF</button>
            <span className="sep" />
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().toggleBold().run()}><Bold size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().toggleItalic().run()}><Italic size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().toggleUnderline().run()}><Underline size={15} /></button>
            <span className="sep" />
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().setTextAlign("left").run()}><AlignLeft size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().setTextAlign("center").run()}><AlignCenter size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().setTextAlign("right").run()}><AlignRight size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().setTextAlign("justify").run()}><AlignJustify size={15} /></button>
            <span className="sep" />
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().toggleBulletList().run()}><List size={15} /></button>
            <button className="icon-btn" onClick={() => activeEditorRef.current?.chain().focus().toggleOrderedList().run()}><ListOrdered size={15} /></button>
            <button className={`tool-btn ${dictating ? "danger" : ""}`} onClick={toggleDictation}>
              {dictating ? <MicOff size={15} /> : <Mic size={15} />} Dikte
            </button>
          </>
        )}

        {ribbonTab === "insert" && (
          <>
            <button
              className="tool-btn"
              onClick={() => activeEditorRef.current?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            >
              <TableIcon size={15} /> 3x3 Tablo Ekle
            </button>
            <button
              className="tool-btn"
              onClick={() => {
                const el = document.querySelector(".a4-paper") as HTMLElement | null;
                if (el) {
                  const count = evaluateTableFormulas(el);
                  setStatusMsg(`${count} tablo formülü hesaplandı.`);
                }
              }}
            >
              <Calculator size={15} /> Formülleri Hesapla
            </button>
            <button className="tool-btn" onClick={() => handleInsertShape("rect")}><Shapes size={15} /> Metin Kutusu</button>
            <button className="tool-btn" onClick={() => handleInsertShape("circle")}>Daire</button>
            <button className="tool-btn" onClick={() => handleInsertShape("arrow")}>Ok</button>
            <span className="sep" />
            <select
              className="compact-select"
              onChange={(e) => { if (e.target.value) handleInsertVariable(e.target.value); e.target.value = ""; }}
            >
              <option value="">Kişisel Değişken Ekle...</option>
              {variables.map((v) => (
                <option key={v.key} value={v.value}>{v.key} → {v.value.slice(0, 24)}</option>
              ))}
            </select>
            {Object.keys(tableCols).length > 0 && (
              <select
                className="compact-select"
                onChange={(e) => { if (e.target.value) handleInsertVariable(e.target.value); e.target.value = ""; }}
              >
                <option value="">Tablo Sütunu Çağır...</option>
                {Object.entries(tableCols).map(([k, vals]) => (
                  <option key={k} value={vals.join(", ")}>#{k} ({vals.length} öğe)</option>
                ))}
              </select>
            )}
          </>
        )}

        {ribbonTab === "layout" && (
          <div className="inline-form">
            <input
              placeholder="Üst Bilgi"
              value={activeTab.pageSettings.headerText}
              onChange={(e) => updateTab(activeTab.id, { pageSettings: { ...activeTab.pageSettings, headerText: e.target.value } })}
            />
            <input
              placeholder="Alt Bilgi"
              value={activeTab.pageSettings.footerText}
              onChange={(e) => updateTab(activeTab.id, { pageSettings: { ...activeTab.pageSettings, footerText: e.target.value } })}
            />
            <input
              placeholder="Antet Başlığı"
              value={activeTab.pageSettings.letterheadTitle}
              onChange={(e) => updateTab(activeTab.id, { pageSettings: { ...activeTab.pageSettings, letterheadTitle: e.target.value } })}
            />
            <label className="chk-label">
              <input
                type="checkbox"
                checked={activeTab.pageSettings.excludeFirstPage}
                onChange={(e) => updateTab(activeTab.id, { pageSettings: { ...activeTab.pageSettings, excludeFirstPage: e.target.checked } })}
              />
              İlk Sayfa Hariç
            </label>
            <label className="chk-label">
              Başlangıç No:
              <input
                type="number"
                style={{ width: 52 }}
                value={activeTab.pageSettings.startPageNumber}
                onChange={(e) => updateTab(activeTab.id, { pageSettings: { ...activeTab.pageSettings, startPageNumber: Number(e.target.value) || 1 } })}
              />
            </label>
          </div>
        )}

        {ribbonTab === "review" && (
          <>
            <button
              className="tool-btn"
              onClick={() => {
                setSplitMode((m) => (m === "vertical" ? "none" : "vertical"));
                if (!secondaryTabId && tabs.length > 1) setSecondaryTabId(tabs.find((t) => t.id !== activeTab.id)?.id || "");
              }}
            >
              <Columns size={15} /> Yan Yana Böl
            </button>
            <button
              className="tool-btn"
              onClick={() => {
                setSplitMode((m) => (m === "horizontal" ? "none" : "horizontal"));
                if (!secondaryTabId && tabs.length > 1) setSecondaryTabId(tabs.find((t) => t.id !== activeTab.id)?.id || "");
              }}
            >
              <Rows size={15} /> Alt Alta Böl
            </button>
            <button className="tool-btn" onClick={() => setShowComments((s) => !s)}>
              <MessageSquare size={15} /> Yorumlar ({activeTab.comments.length})
            </button>
          </>
        )}

        {ribbonTab === "ai" && (
          <>
            <label className="tool-btn">
              <Key size={15} /> .TXT Anahtar Yükle ({apiKeys.filter((k) => k.active).length} Aktif)
              <input type="file" accept=".txt" hidden onChange={handleApiKeyTxtUpload} />
            </label>
            <button className="tool-btn" onClick={() => handleAiAction("Bu metni profesyonel Türkçe ile yeniden yaz:")}><Sparkles size={15} /> Yeniden Yaz</button>
            <button className="tool-btn" onClick={() => handleAiAction("Bu metnin imla ve noktalama hatalarını düzelt:")}>İmla Düzelt</button>
            <button className="tool-btn" onClick={() => handleAiAction("Bu metni kısa ve net özetle:")}>Özetle</button>
            <button className="tool-btn" onClick={() => handleAiAction("Bu metnin devamını mantıklı şekilde getir:")}>Devamını Getir</button>
          </>
        )}

        {ribbonTab === "settings" && (
          <>
            <button
              className="tool-btn"
              onClick={() => {
                const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "akilliword-config.json";
                a.click();
              }}
            >
              <Settings size={15} /> Ayar JSON İndir
            </button>
            <label className="tool-btn">
              <Upload size={15} /> Ayar JSON Yükle (Derlemesiz Güncelle)
              <input type="file" accept=".json" hidden onChange={handleConfigImport} />
            </label>
          </>
        )}
      </div>

      {/* Main Workspace */}
      <main className={`workspace split-${splitMode}`}>
        <EditorPane
          tab={activeTab}
          pasteMode={pasteMode}
          stylePresets={config.stylePresets}
          onChange={(html) => updateTab(activeTab.id, { content: html })}
          onEditorReady={(ed) => { activeEditorRef.current = ed; }}
          onAssignVariable={handleAssignVariable}
          onAddComment={(quote) => {
            const text = prompt(`"${quote.slice(0, 30)}..." için yorum:`);
            if (!text) return;
            updateTab(activeTab.id, {
              comments: [
                ...activeTab.comments,
                { id: String(Date.now()), quote, text, createdAt: new Date().toLocaleTimeString("tr-TR"), resolved: false },
              ],
            });
            setShowComments(true);
          }}
        />

        {splitMode !== "none" && (
          <div className="split-secondary">
            <div className="split-bar">
              <span>İkinci Görünüm:</span>
              <select value={secondaryTabId || activeTab.id} onChange={(e) => setSecondaryTabId(e.target.value)}>
                {tabs.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </div>
            <EditorPane
              tab={secondaryTab || activeTab}
              pasteMode={pasteMode}
              stylePresets={config.stylePresets}
              onChange={(html) => updateTab((secondaryTab || activeTab).id, { content: html })}
              onAssignVariable={handleAssignVariable}
              onAddComment={() => {}}
            />
          </div>
        )}

        {showComments && (
          <aside className="comments-drawer">
            <div className="drawer-head">
              <strong>İnceleme Yorumları</strong>
              <button className="icon-btn" onClick={() => setShowComments(false)}><X size={15} /></button>
            </div>
            {activeTab.comments.length === 0 && <p className="muted">Henüz yorum yok. Metin seçip sağ tıklayarak ekleyebilirsiniz.</p>}
            {activeTab.comments.map((c) => (
              <div key={c.id} className="comment-card">
                <div className="comment-quote">“{c.quote}”</div>
                <div>{c.text}</div>
                <small>{c.createdAt}</small>
              </div>
            ))}
          </aside>
        )}
      </main>

      <footer className="status-bar">
        <span>{statusMsg}</span>
        <span>Aktif Tema: {theme.toUpperCase()} | Değişkenler: {variables.length}</span>
      </footer>

      <UserManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
    </div>
  );
}

export default App;
