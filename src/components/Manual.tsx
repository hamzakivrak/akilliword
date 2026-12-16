import { useMemo, useState } from "react";
import { Modal } from "./ui";
import { MANUAL_CHAPTERS } from "../lib/manualContent";

const norm = (s: string) => s.toLocaleLowerCase("tr");

export function Manual({ close }: { close: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string>(MANUAL_CHAPTERS[0].id);
  const chapters = useMemo(() => {
    const k = norm(q.trim());
    if (!k) return MANUAL_CHAPTERS;
    return MANUAL_CHAPTERS.map((c) => ({ ...c, items: c.items.filter((i) => norm([i.t, i.p, ...(i.steps || []), i.tip, i.warn].filter(Boolean).join(" ")).includes(k)) })).filter((c) => c.items.length);
  }, [q]);
  const shown = q.trim() ? chapters : chapters.filter((c) => c.id === open);
  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
    const body = MANUAL_CHAPTERS.map((c) => `<h2>${c.icon} ${esc(c.title)}</h2>${c.intro ? `<p><i>${esc(c.intro)}</i></p>` : ""}` + c.items.map((i) => `<h3>${esc(i.t)}</h3>${i.p ? `<p>${esc(i.p)}</p>` : ""}${i.steps ? `<ol>${i.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}${i.tip ? `<p class=tip>💡 ${esc(i.tip)}</p>` : ""}${i.warn ? `<p class=warn>⚠ ${esc(i.warn)}</p>` : ""}${(i.links || []).map((l) => `<p><a href="${l.url}">${esc(l.label)}</a> — ${l.url}</p>`).join("")}`).join("")).join("");
    w.document.write(`<!doctype html><meta charset=utf-8><title>AkıllıWord Kullanım Kılavuzu</title><style>body{font:14px/1.5 Segoe UI,Arial,sans-serif;max-width:800px;margin:24px auto;padding:0 16px}h1{color:#1f4e9c}h2{border-bottom:2px solid #1f4e9c;margin-top:28px;color:#1f4e9c;page-break-after:avoid}h3{margin-bottom:2px}.tip{background:#eef6ff;padding:6px 10px;border-left:3px solid #1f4e9c}.warn{background:#fff4e5;padding:6px 10px;border-left:3px solid #c77700}</style><h1>AkıllıWord Kullanım Kılavuzu</h1>${body}`);
    w.document.close(); setTimeout(() => w.print(), 300);
  };
  return (
    <Modal title="Kullanım kılavuzu" size="wide" onClose={close}>
      <div className="aw-man">
        <div className="top">
          <input className="aw-in" placeholder="Kılavuzda ara… (ör. tablo, API, kenarlık)" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <button className="aw-btn" onClick={print} title="Tüm kılavuzu yazdır / PDF">🖨 Yazdır</button>
        </div>
        <div className="body">
          {!q.trim() && (
            <nav className="toc">
              {MANUAL_CHAPTERS.map((c) => <button key={c.id} className={open === c.id ? "on" : ""} onClick={() => setOpen(c.id)}><span>{c.icon}</span>{c.title.replace(/^\d+\.\s*/, "")}</button>)}
            </nav>
          )}
          <div className="content">
            {shown.map((c) => (
              <section key={c.id}>
                <h2>{c.icon} {c.title}</h2>
                {c.intro && <p className="intro">{c.intro}</p>}
                {c.items.map((i) => (
                  <div className="item" key={i.t}>
                    <h3>{i.t}</h3>
                    {i.p && <p>{i.p}</p>}
                    {i.steps && <ol>{i.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>}
                    {i.tip && <div className="tip">💡 {i.tip}</div>}
                    {i.warn && <div className="warn">⚠ {i.warn}</div>}
                    {i.links?.map((l) => <a key={l.url} className="lnk" href={l.url} target="_blank" rel="noopener noreferrer">🔗 {l.label}</a>)}
                  </div>
                ))}
              </section>
            ))}
            {!shown.length && <div className="aw-note">Sonuç yok.</div>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
