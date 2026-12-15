import { applyPlan, AgentPlan, buildAgentPrompt, describeOp, parsePlan } from "../lib/agent";
import { cmToPx, pageDims } from "../lib/units";
import React, { useMemo, useState } from "react";
const ls = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lset = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* yok say */ } };
import type { Ctx } from "./ctx";
import type { ApiKeyEntry, ReviewComment, ThemeMode } from "../types";
import { Field, Modal, NumberIn } from "./ui";
import { AI_TASKS, AiTask, buildPrompt, callAi, parseKeyFile } from "../lib/ai";
import { insertAiText, selectedText } from "../editor/commands";
import { acceptChange, listChanges, rejectChange } from "../editor/review";
import { DEFAULT_CONFIG, fetchRemoteConfig, resetLocalConfig } from "../lib/config";
import { uid } from "../lib/units";

// ---------------- İnceleme paneli ----------------
export function ReviewPanel({ x, comments, setComments }: { x: Ctx; comments: ReviewComment[]; setComments: (c: ReviewComment[]) => void }) {
  const e = x.ed;
  const changes = e ? listChanges(e.state.doc) : [];
  const [reply, setReply] = useState<Record<string, string>>({});
  const upd = (id: string, p: Partial<ReviewComment>) => setComments(comments.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const goto = (id: string) => {
    if (!e) return;
    let from = -1, to = -1;
    e.state.doc.descendants((n: any, pos: number) => {
      if (n.isText && n.marks.some((m: any) => m.type.name === "comment" && m.attrs.commentId === id)) {
        if (from < 0) from = pos;
        to = pos + n.nodeSize;
      }
    });
    if (from >= 0) e.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
  };
  const del = (id: string) => {
    if (e) {
      const t = e.state.tr;
      e.state.doc.descendants((n: any, pos: number) => {
        const m = n.isText && n.marks.find((k: any) => k.type.name === "comment" && k.attrs.commentId === id);
        if (m) t.removeMark(pos, pos + n.nodeSize, m);
      });
      e.view.dispatch(t);
    }
    setComments(comments.filter((c) => c.id !== id));
  };
  return (
    <>
      <div className="aw-h">Yorumlar ({comments.length})</div>
      {comments.map((c) => (
        <div key={c.id} className={"aw-card" + (c.resolved ? " res" : "")}>
          <div className="meta">{c.author} · {new Date(c.date).toLocaleString("tr-TR")}</div>
          {c.quote && <q onClick={() => goto(c.id)} style={{ cursor: "pointer" }}>{c.quote.slice(0, 100)}</q>}
          <div>{c.text}</div>
          {c.replies.map((r) => <div key={r.id} style={{ marginLeft: 10, marginTop: 4, borderLeft: "2px solid var(--border)", paddingLeft: 6 }}><div className="meta">{r.author}</div>{r.text}</div>)}
          <div className="aw-row" style={{ marginTop: 6 }}>
            <input className="aw-in" style={{ flex: 1 }} placeholder="Yanıtla…" value={reply[c.id] || ""} onChange={(ev) => setReply({ ...reply, [c.id]: ev.target.value })} onKeyDown={(ev) => { if (ev.key === "Enter" && reply[c.id]?.trim()) { upd(c.id, { replies: [...c.replies, { id: uid("rp"), author: x.cfg.author, text: reply[c.id].trim(), date: new Date().toISOString() }] }); setReply({ ...reply, [c.id]: "" }); } }} />
            <button className="aw-secondary" onClick={() => upd(c.id, { resolved: !c.resolved })}>{c.resolved ? "Aç" : "Çözüldü"}</button>
            <button className="aw-secondary" onClick={() => del(c.id)}>Sil</button>
          </div>
        </div>
      ))}
      <div className="aw-h">İzlenen değişiklikler ({changes.length})</div>
      {changes.map((c) => (
        <div key={c.id + c.from} className="aw-card">
          <div className="meta">{c.author} · {c.kind === "insertion" ? "Ekleme" : "Silme"}</div>
          <div className={c.kind === "insertion" ? "aw-ins" : "aw-del"}>{c.text.slice(0, 120)}</div>
          <div className="aw-row" style={{ marginTop: 4 }}>
            <button className="aw-secondary" onClick={() => acceptChange(e, c)}>Kabul</button>
            <button className="aw-secondary" onClick={() => rejectChange(e, c)}>Reddet</button>
            <button className="aw-secondary" onClick={() => e.chain().focus().setTextSelection({ from: c.from, to: c.to }).run()}>Git</button>
          </div>
        </div>
      ))}
      {!changes.length && <div className="aw-note">Değişiklik izleme açıkken yapılan ekleme/silmeler burada listelenir.</div>}
    </>
  );
}

export function CommentDlg({ x, comments, setComments, close }: { x: Ctx; comments: ReviewComment[]; setComments: (c: ReviewComment[]) => void; close: () => void }) {
  const [t, setT] = useState("");
  const e = x.ed;
  const quote = selectedText(e);
  const ok = () => {
    if (!t.trim()) return;
    const id = uid("cm");
    if (e.state.selection.empty) { x.toast("Önce yorum yapılacak metni seçin."); close(); return; }
    e.chain().focus().setMark("comment", { commentId: id }).run();
    setComments([...comments, { id, author: x.cfg.author, text: t.trim(), date: new Date().toISOString(), quote, resolved: false, replies: [] }]);
    x.setSide("review");
    close();
  };
  return (
    <Modal title="Yorum ekle" size="narrow" onClose={close} footer={<><button className="aw-secondary" onClick={close}>İptal</button><button className="aw-primary" onClick={ok}>Ekle</button></>}>
      {quote ? <div className="aw-note">“{quote.slice(0, 120)}”</div> : <div className="aw-note">Yorum için önce metin seçin.</div>}
      <textarea className="aw-ta" autoFocus value={t} onChange={(ev) => setT(ev.target.value)} />
    </Modal>
  );
}

// ---------------- Yapay zeka paneli ----------------
function AgentBox({ x, keys, setKeys }: { x: Ctx; keys: ApiKeyEntry[]; setKeys: (k: ApiKeyEntry[]) => void }) {
  const e = x.ed;
  const [cmd, setCmd] = useState("");
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const presets = [...x.cfg.stylePresets, ...x.userStyles];
  const plan_ = async () => {
    if (!e || !cmd.trim()) return;
    setBusy(true); setErr(""); setPlan(null); setDone("");
    try {
      const res = await callAi(keys, x.cfg.aiModels, buildAgentPrompt(e, cmd, presets), { onKeyState: (id, patch) => setKeys(keys.map((k) => (k.id === id ? { ...k, ...patch } : k))) });
      setPlan(parsePlan(res));
    } catch (er: any) { setErr(er?.message || String(er)); }
    setBusy(false);
  };
  const apply = () => {
    if (!e || !plan) return;
    const pg = x.tab!.page;
    const d = pageDims(pg);
    const r = applyPlan(e, plan.ops, presets, Math.round(cmToPx(d.w - pg.margins.left - pg.margins.right)));
    setDone(`${r.applied} işlem uygulandı.` + (r.notes.length ? " Notlar: " + r.notes.join(" · ") : "") + " (Ctrl+Z ile tek adımda geri alınır)");
    setPlan(null);
  };
  return (
    <>
      <div className="aw-note">Komut verin; ör. <i>"Seçili metni Konu başlığı stiline çevir"</i>, <i>"iki yana yaslanmamış paragrafları yasla"</i>, <i>"seçili metni tabloya dönüştür, yalnız satır çizgileri 0,5 px olsun"</i>, <i>"imlecin altına A. B. C. maddeli liste ekle"</i>. Önce plan gösterilir, onaylarsanız uygulanır.</div>
      <textarea className="aw-ta" style={{ minHeight: 80 }} placeholder="Komutunuz…" value={cmd} onChange={(ev) => setCmd(ev.target.value)} />
      <div><button className="aw-primary" disabled={busy || !cmd.trim() || !e} onClick={plan_}>{busy ? "Planlanıyor…" : "Planla"}</button></div>
      {err && <div className="aw-note" style={{ color: "var(--danger)" }}>{err}</div>}
      {!keys.some((k) => k.active) && <div className="aw-note">API anahtarı yok: Dosya → Ayarlar → Yapay Zeka.</div>}
      {plan && (
        <>
          <div className="aw-h">Plan</div>
          <div className="aw-note">{plan.summary}</div>
          <div className="aw-list">{plan.ops.map((o, i) => <div key={i}><span>{i + 1}. {describeOp(o)}</span></div>)}</div>
          <div className="aw-row"><button className="aw-primary" onClick={apply}>Uygula</button><button className="aw-secondary" onClick={() => setPlan(null)}>Vazgeç</button></div>
        </>
      )}
      {done && <div className="aw-note">{done}</div>}
    </>
  );
}

export function AiPanel({ x, keys, setKeys }: { x: Ctx; keys: ApiKeyEntry[]; setKeys: (k: ApiKeyEntry[]) => void }) {
  const [mode, setMode] = useState<"text" | "cmd">("text");
  return (
    <>
      <div className="aw-row"><button className={mode === "text" ? "aw-primary" : "aw-secondary"} onClick={() => setMode("text")}>Metin işlemleri</button><button className={mode === "cmd" ? "aw-primary" : "aw-secondary"} onClick={() => setMode("cmd")}>Komut (ajan)</button></div>
      {mode === "cmd" ? <AgentBox x={x} keys={keys} setKeys={setKeys} /> : <AiTextBox x={x} keys={keys} setKeys={setKeys} />}
    </>
  );
}

function AiTextBox({ x, keys, setKeys }: { x: Ctx; keys: ApiKeyEntry[]; setKeys: (k: ApiKeyEntry[]) => void }) {
  const [task, setTask] = useState<AiTask>("rewrite");
  const [instr, setInstr] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const e = x.ed;
  const run = async (t: AiTask) => {
    if (!e) return;
    let text = selectedText(e);
    let ctxText = "";
    if (!text) {
      const $f = e.state.selection.$from;
      text = $f.parent.textContent;
      ctxText = e.state.doc.textBetween(Math.max(0, $f.start() - 1500), $f.pos, "\n");
    }
    if (!text.trim() && t !== "suggest") { setErr("Önce bir metin seçin veya imleci bir paragrafa koyun."); return; }
    setBusy(true); setErr(""); setOut("");
    try {
      const prompt = buildPrompt(t, text, instr, ctxText);
      const res = await callAi(keys, x.cfg.aiModels, prompt, { onKeyState: (id, patch) => setKeys(keys.map((k) => (k.id === id ? { ...k, ...patch } : k))) });
      setOut(res);
    } catch (er: any) { setErr(er?.message || String(er)); }
    setBusy(false);
  };
  return (
    <>
      <div className="aw-note">Metni seçin; hazır bir işlem ya da kendi talimatınızı seçin. Seçim yoksa imlecin bulunduğu paragraf kullanılır.</div>
      <div className="aw-row">{AI_TASKS.map((t) => <button key={t.id} className={"aw-secondary"} disabled={busy} onClick={() => { setTask(t.id); run(t.id); }}>{t.label}</button>)}</div>
      <div className="aw-h">Özel talimat</div>
      <textarea className="aw-ta" style={{ minHeight: 64 }} placeholder="ör. Bunu bilirkişi raporu diline uygun, tarafsız ve kısa yaz" value={instr} onChange={(ev) => setInstr(ev.target.value)} />
      <div><button className="aw-primary" disabled={busy || !instr.trim()} onClick={() => run("custom")}>{busy ? "Çalışıyor…" : "Talimatı uygula"}</button></div>
      {err && <div className="aw-note" style={{ color: "var(--danger)" }}>{err}</div>}
      {!keys.some((k) => k.active) && <div className="aw-note">API anahtarı yok: Dosya → Ayarlar → Yapay Zeka.</div>}
      {out && (
        <>
          <div className="aw-h">Sonuç</div>
          <textarea className="aw-ta" style={{ minHeight: 140 }} value={out} onChange={(ev) => setOut(ev.target.value)} />
          <div className="aw-row">
            <button className="aw-primary" onClick={() => { insertAiText(e, out, "replace"); setOut(""); }}>Seçimin yerine koy</button>
            <button className="aw-secondary" onClick={() => { insertAiText(e, out, "after"); setOut(""); }}>Altına ekle</button>
            <button className="aw-secondary" onClick={() => navigator.clipboard?.writeText(out)}>Kopyala</button>
          </div>
        </>
      )}
    </>
  );
}

// ---------------- Ayarlar ----------------
export function Settings({ x, keys, setKeys, close }: { x: Ctx; keys: ApiKeyEntry[]; setKeys: (k: ApiKeyEntry[]) => void; close: () => void }) {
  const [tab, setTab] = useState("genel");
  const c = x.cfg;
  const [url, setUrl] = useState(c.remoteConfigUrl);
  const [msg, setMsg] = useState("");
  const [nk, setNk] = useState("");
  const [font, setFont] = useState("");
  const importKeys = async (f?: File | null) => {
    if (!f) return;
    const list = parseKeyFile(await f.text());
    const have = new Set(keys.map((k) => k.key));
    const add = list.filter((k) => !have.has(k.key));
    setKeys([...keys, ...add]);
    setMsg(`${add.length} anahtar eklendi (${list.length - add.length} zaten vardı).`);
  };
  return (
    <Modal title="Ayarlar" size="wide" onClose={close} footer={<button className="aw-primary" onClick={close}>Kapat</button>}>
      <div className="aw-seg" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
        {[["genel", "Genel"], ["ai", "Yapay zeka"], ["dikte", "Dikte"], ["kisayol", "Kısayollar"], ["yazi", "Yazı tipleri"], ["uzak", "Uzak yapılandırma"]].map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === "genel" && (
        <>
          <div className="aw-row">
            <Field label="Yazar adı (yorum/değişiklik)"><input className="aw-in" value={c.author} onChange={(e) => x.setCfg({ author: e.target.value })} /></Field>
            <Field label="Tema"><select className="aw-in" value={c.theme} onChange={(e) => x.setCfg({ theme: e.target.value as ThemeMode })}><option value="light">Açık</option><option value="dark">Koyu</option><option value="sepia">Sepya</option><option value="contrast">Yüksek karşıtlık</option></select></Field>
          </div>
          <div className="aw-row">
            <Field label="Yeni belge yazı tipi"><select className="aw-in" value={c.defaultFont} onChange={(e) => x.setCfg({ defaultFont: e.target.value })}>{c.fonts.map((f) => <option key={f}>{f}</option>)}</select></Field>
            <Field label="Boyut (pt)"><NumberIn value={c.defaultSize} min={6} max={40} step={0.5} onChange={(v) => x.setCfg({ defaultSize: v })} /></Field>
            <Field label="Otomatik kayıt (sn)"><NumberIn value={c.autoSaveSeconds} min={5} max={600} onChange={(v) => x.setCfg({ autoSaveSeconds: v })} /></Field>
          </div>
          <Field label="Varsayılan yapıştırma"><select className="aw-in" value={c.defaultPasteMode} onChange={(e) => x.setCfg({ defaultPasteMode: e.target.value as any })}><option value="adapt">Uyarla (PDF'ten kopyalanan bölünmüş satırları birleştir)</option><option value="plain">Düz metin</option><option value="source">Kaynak biçimi</option></select></Field>
          <Field label="Cetveli göster" inline><input type="checkbox" checked={c.showRuler} onChange={(e) => x.setCfg({ showRuler: e.target.checked })} /></Field>
          <button className="aw-secondary" style={{ alignSelf: "flex-start" }} onClick={() => { resetLocalConfig(); location.reload(); }}>Tüm ayarları varsayılana döndür</button>
        </>
      )}
      {tab === "ai" && (
        <>
          <div className="aw-note">Anahtarlar bu cihazda şifrelenerek saklanır. Kota dolunca otomatik olarak sıradaki anahtara geçilir. Bir .txt dosyasında satır satır anahtar içe aktarabilirsiniz (Gemini AIza…, Groq gsk_…, OpenAI sk-…, OpenRouter sk-or-…, Anthropic sk-ant-…; özel uç nokta: <code>custom=https://adres,anahtar,model</code>).</div>
          <div className="aw-row"><input className="aw-in" style={{ flex: 1 }} placeholder="API anahtarı yapıştır" value={nk} onChange={(e) => setNk(e.target.value)} /><button className="aw-primary" onClick={() => { const l = parseKeyFile(nk); if (l.length) { setKeys([...keys, ...l]); setNk(""); } }}>Ekle</button><label className="aw-secondary" style={{ cursor: "pointer" }}>.txt içe aktar<input type="file" accept=".txt,text/plain" hidden onChange={(e) => importKeys(e.target.files?.[0])} /></label></div>
          {msg && <div className="aw-note">{msg}</div>}
          <div className="aw-list">{keys.map((k) => (
            <div key={k.id}><input type="checkbox" checked={k.active} onChange={(e) => setKeys(keys.map((y) => (y.id === k.id ? { ...y, active: e.target.checked, errorCount: 0 } : y)))} /><b style={{ minWidth: 80 }}>{k.provider}</b><span style={{ flex: 1 }}>{k.key.slice(0, 6)}…{k.key.slice(-4)}</span>{k.errorCount > 0 && <small>hata: {k.errorCount}</small>}<button className="aw-secondary" onClick={() => setKeys(keys.filter((y) => y.id !== k.id))}>Sil</button></div>
          ))}{!keys.length && <div className="aw-note" style={{ padding: 8 }}>Anahtar yok.</div>}</div>
          <div className="aw-h">Modeller</div>
          <div className="aw-row">{Object.keys(DEFAULT_CONFIG.aiModels).map((p) => <Field key={p} label={p}><input className="aw-in" value={c.aiModels[p] || ""} onChange={(e) => x.setCfg({ aiModels: { ...c.aiModels, [p]: e.target.value } })} /></Field>)}</div>
        </>
      )}
      {tab === "dikte" && (
        <>
          <Field label="Dil"><select className="aw-in" value={c.dictationLang} onChange={(e) => x.setCfg({ dictationLang: e.target.value })}><option value="tr-TR">Türkçe</option><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option></select></Field>
          <Field label="Motor"><select className="aw-in" value={(c as any).dictationEngine || "web"} onChange={(e) => x.setCfg({ dictationEngine: e.target.value } as any)}><option value="web">Tarayıcı konuşma tanıma (Chrome/Edge/Android)</option><option value="gemini">Gemini ses → metin (Windows uygulaması dahil her yerde çalışır; Gemini anahtarı gerekir)</option></select></Field>
          <label className="aw-chk"><input type="checkbox" defaultChecked={ls("aw.autoCap") !== "0"} onChange={(e) => lset("aw.autoCap", e.target.checked ? "1" : "0")} /> Nokta/soru/ünlemden sonra ve Enter ile yeni paragraf başında ilk harfi otomatik büyüt (Geri tuşu hemen geri alır)</label>
          <label className="aw-chk"><input type="checkbox" defaultChecked={ls("aw.dictAi") === "1"} onChange={(e) => lset("aw.dictAi", e.target.checked ? "1" : "0")} /> Dikteyi yapay zekayla düzelt (dilbilgisi + noktalama; anahtar yoksa ham metin yazılır)</label>
          <div className="aw-note">Noktalama komutları: “nokta”, “virgül”, “soru işareti”, “yeni satır”, “yeni paragraf”, “iki nokta”, “noktalı virgül”, “ünlem”. Windows masaüstü uygulamasında tarayıcı tanıma çalışmazsa Gemini motorunu seçin.</div>
        </>
      )}
      {tab === "kisayol" && (
        <>
          <div className="aw-note">Biçim: Mod = Ctrl (Mac'te Cmd), Shift, Alt. Örn. <code>Mod-Shift-s</code>. Değişiklik anında uygulanır.</div>
          <div className="aw-list">{Object.entries(c.shortcuts).map(([k, v]) => <div key={k}><span style={{ flex: 1 }}>{k}</span><input className="aw-in" style={{ width: 160 }} value={v} onChange={(e) => x.setCfg({ shortcuts: { ...c.shortcuts, [k]: e.target.value } })} /></div>)}</div>
        </>
      )}
      {tab === "yazi" && (
        <>
          <div className="aw-note">Listeye yazı tipi adı ekleyin (bilgisayarda kurulu olmalı). Gerçek Word dosyalarındaki yazı tipleri de olduğu gibi korunur.</div>
          <div className="aw-row"><input className="aw-in" placeholder="Yazı tipi adı" value={font} onChange={(e) => setFont(e.target.value)} /><button className="aw-primary" onClick={() => { if (font.trim() && !c.fonts.includes(font.trim())) x.setCfg({ fonts: [...c.fonts, font.trim()] }); setFont(""); }}>Ekle</button></div>
          <div className="aw-list">{c.fonts.map((f) => <div key={f}><span style={{ flex: 1, fontFamily: f }}>{f} — Örnek Metin 123</span><button className="aw-secondary" onClick={() => x.setCfg({ fonts: c.fonts.filter((y) => y !== f) })}>Sil</button></div>)}</div>
        </>
      )}
      {tab === "uzak" && (
        <>
          <div className="aw-note">Menü yerleşimi, kısayollar, stiller, yazı tipleri ve YZ modelleri bir JSON dosyasından güncellenebilir; uygulamayı yeniden derlemek gerekmez. Örn. depodaki <code>config/akilliword.json</code> dosyasının ham (raw) adresi. Yalnızca veri alanları kabul edilir, kod çalıştırılmaz.</div>
          <input className="aw-in" placeholder="https://raw.githubusercontent.com/…/akilliword.json" value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className="aw-row"><button className="aw-primary" onClick={async () => { x.setCfg({ remoteConfigUrl: url }); const r = await fetchRemoteConfig(url); setMsg(r.message); if (r.ok && r.changed) setTimeout(() => location.reload(), 800); }}>Şimdi getir</button></div>
          {msg && <div className="aw-note">{msg}</div>}
        </>
      )}
    </Modal>
  );
}

// ---------------- Kılavuz ----------------
const MANUAL: { t: string; b: string }[] = [
  { t: "Başlarken", b: "Dosya menüsünden yeni belge açın veya .docx, .doc, .pdf, .txt, .html, .md dosyalarını açın. Word dosyaları gerçek sayfa düzeniyle (kenar boşlukları, üst/alt bilgi, tablolar, resimler) açılır; kaç sayfa ise o kadar sayfa görürsünüz." },
  { t: "Sayfa akışı", b: "Metin sayfa sınırına geldiğinde otomatik olarak sonraki sayfaya geçer; hiçbir metin sayfa dışına taşmaz. Zorunlu sayfa sonu için Ctrl+Enter." },
  { t: "Üst bilgi, alt bilgi, antet", b: "Sayfanın üstündeki/altındaki alana tıklayın. Logo/resim yükleyip genişliğini ayarlayabilir, başlık ve sol/orta/sağ metin girebilirsiniz. 'İlk sayfada farklı antet' ile ilk sayfaya ayrı antet verilir. {sayfa}, {toplam}, {tarih} yer tutucuları kullanılabilir." },
  { t: "Sayfa numaraları", b: "Ekle/Düzen → Sayfa no: ilk sayfayı hariç tut, belirli aralıkları (2-3, 7) gizle, numaralandırmayı istediğiniz sayfadan başlat, biçim seç (Sayfa 1, 1 / N…)." },
  { t: "Yazı tipi ve stiller", b: "Giriş sekmesinde yazı tipi, boyut, renk, vurgu var. Stiller galerisinden başlık/madde stilleri uygulanır; biçimlendirdiğiniz bir paragrafı 'Seçimden yeni stil oluştur' ile kendi stiliniz olarak kaydedin." },
  { t: "Sağ tık menüsü", b: "Seçili metne sağ tıklayın: kopyala/yapıştır, kalın/italik, yazı tipi ve boyut, hizalama, stiller, tablo işlemleri, değişken, yorum ve yapay zeka." },
  { t: "Listeler ve numaralandırma", b: "Numara menüsünden 1. 2. 3., a) b) c), I. II., 1.1 1.1.1 gibi biçimleri seçin. 'Önceki listeden devam et', '1'den yeniden başlat' ve 'Başlangıç değeri belirle' komutları vardır." },
  { t: "Tablolar", b: "Ekle → Tablo: ızgaradan seçin veya satır/sütun sayısını yazın (varsayılan 3×3). Tablonun sol üst köşesindeki ⊞ tutamacı tablo özelliklerini açar. Sütun kenarlarını sürükleyerek genişletin. Birden çok hücreyi fareyle seçip birleştirebilirsiniz. Pencereye sığdır / içeriğe sığdır komutları vardır." },
  { t: "Formüller", b: "Hücreye sağ tık → Formül ekle: =TOPLA(ÜST), =ORTALAMA(SOL), =A1*B1. Formüller kayıtlıdır; üstteki sayılar değişince otomatik hesaplanır. Boş bir hücrede Enter ile de formül başlatılabilir." },
  { t: "Değişkenler (@@)", b: "Ekle → Değişken: anahtar ve metin tanımlayın. Belgede @@anahtar yazıp boşluk/Enter/Tab'a basın veya @@ yazıp listeden seçin. Bir metni seçip @@+ ile değişken olarak kaydedebilirsiniz. Tablo hücrelerine anahtar kelime atayıp metinde canlı atıf verebilirsiniz." },
  { t: "Şekiller ve resimler", b: "Ekle → Şekiller galerisinden daire, dikdörtgen, ok, çizgi vb. seçin; şeklin içine yazı yazabilirsiniz. Resim ve şeklin köşe tutamacını sürükleyerek boyutlandırın." },
  { t: "Yapıştırma", b: "PDF'ten kopyalanan bölünmüş satırlar 'Uyarla' modunda birleştirilir. Yapıştırdıktan sonra çıkan küçük çubukla Düz metin / Kaynak biçimi arasında geçin. Excel'den yapıştırılan veri tablo olur." },
  { t: "İnceleme", b: "Değişiklik izlemeyi açın; eklemeler yeşil, silmeler kırmızı görünür. İnceleme bölmesinde kabul/reddet; yorum ekleyip yanıtlayın, çözüldü işaretleyin." },
  { t: "Yapay zeka", b: "Metni seçin → ✨ YZ: yeniden yaz, özetle, düzelt, resmi ton… veya kendi talimatınızı yazın. Sonucu seçimin yerine koyun ya da altına ekleyin. Anahtarları Ayarlar → Yapay zeka bölümünden ekleyin." },
  { t: "Dikte", b: "İnceleme → Dikte. Noktalama için 'nokta', 'virgül', 'yeni satır' deyin. Masaüstü uygulamasında tarayıcı konuşma tanıma çalışmazsa Ayarlar → Dikte → Gemini motorunu seçin." },
  { t: "Kaydetme", b: "Ctrl+S Word (.docx) olarak kaydeder; Farklı Kaydet ile docx, pdf (yazdır), html, txt, md seçilir. Kapatırken kaydedilmemiş değişiklik varsa sorulur. Beklenmedik kapanmalarda belgeler otomatik kurtarılır." },
  { t: "Kısayollar", b: "Ctrl+S kaydet, Ctrl+O aç, Ctrl+P yazdır, Ctrl+F bul, Ctrl+B/I/U biçim, Ctrl+Enter sayfa sonu. Ayarlar → Kısayollar'dan değiştirilebilir." },
];
export function Manual({ close }: { close: () => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => MANUAL.filter((m) => !q || (m.t + " " + m.b).toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr"))), [q]);
  return (
    <Modal title="Kullanım kılavuzu" size="wide" onClose={close}>
      <input className="aw-in" placeholder="Kılavuzda ara…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {list.map((m) => <div key={m.t}><div className="aw-h">{m.t}</div><div className="aw-note" style={{ fontSize: 13 }}>{m.b}</div></div>)}
      {!list.length && <div className="aw-note">Sonuç yok.</div>}
    </Modal>
  );
}
