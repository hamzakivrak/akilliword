import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PALETTE } from "../state";

/** Küçük arayüz yapı taşları: açılır menü, diyalog, renk seçici, alanlar. */

export function Popup({ x, y, onClose, children, className = "" }: { x: number; y: number; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - 6) left = Math.max(6, window.innerWidth - r.width - 6);
    if (top + r.height > window.innerHeight - 6) top = Math.max(6, window.innerHeight - r.height - 6);
    setPos({ left, top });
  }, [x, y]);
  useEffect(() => {
    const down = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => {
      document.addEventListener("pointerdown", down, true);
      document.addEventListener("keydown", key);
    }, 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return (
    <div ref={ref} className={"aw-pop " + className} style={pos} onMouseDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}

/** Düğmenin altında açılan menü. `render(close)` içeriği verir. */
export function Dropdown({ button, render, title, className = "aw-btn", disabled }: { button: React.ReactNode; render: (close: () => void) => React.ReactNode; title?: string; className?: string; disabled?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = () => setAt(null);
  return (
    <>
      <button
        type="button"
        className={className + (at ? " on" : "")}
        title={title}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setAt(at ? null : { x: r.left, y: r.bottom + 2 });
        }}
      >
        {button}
      </button>
      {at && (
        <Popup x={at.x} y={at.y} onClose={close}>
          {render(close)}
        </Popup>
      )}
    </>
  );
}

export function MenuItem({ label, onClick, k, icon, danger, on, disabled }: { label: React.ReactNode; onClick: () => void; k?: string; icon?: React.ReactNode; danger?: boolean; on?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className={"aw-mi" + (danger ? " danger" : "") + (on ? " hl" : "")} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {icon !== undefined && <span className="smp">{icon}</span>}
      <span>{label}</span>
      {k && <span className="k">{k}</span>}
    </button>
  );
}
export const Sep = () => <div className="aw-sep" />;

export function ColorGrid({ onPick, allowNone, noneLabel = "Otomatik / yok" }: { onPick: (c: string | null) => void; allowNone?: boolean; noneLabel?: string }) {
  const [custom, setCustom] = useState("#1f4e9c");
  return (
    <div>
      {allowNone && <MenuItem label={noneLabel} onClick={() => onPick(null)} />}
      <div className="aw-palette">
        {PALETTE.map((c) => (
          <button key={c} type="button" style={{ background: c }} title={c} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)} />
        ))}
      </div>
      <div className="aw-row" style={{ padding: "2px 8px 6px" }}>
        <input type="color" value={custom} onChange={(e) => setCustom(e.target.value)} style={{ width: 34, height: 26, padding: 0, border: 0 }} />
        <button type="button" className="aw-secondary" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(custom)}>
          Bu rengi uygula
        </button>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer, size = "" }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; size?: "" | "wide" | "narrow" }) {
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [mode, setMode] = useState<"" | "min" | "max">("");
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button") || mode === "max") return;
    drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setOff({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y });
  };
  const up = () => { drag.current = null; };
  const maxStyle: React.CSSProperties = mode === "max" ? { width: "calc(100vw - 24px)", height: "calc(100vh - 24px)", maxHeight: "none", transform: "none" } : { transform: `translate(${off.x}px, ${off.y}px)` };
  return (
    <div className="aw-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"aw-modal " + size + (mode === "min" ? " min" : "")} role="dialog" aria-label={title} style={maxStyle}>
        <div className="aw-mhead" style={{ cursor: mode === "max" ? "default" : "move", touchAction: "none" }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => setMode(mode === "max" ? "" : "max")} title="Taşımak için başlıktan sürükleyin; çift tıklayınca büyütür/küçültür">
          <span>{title}</span>
          <span style={{ display: "flex", gap: 4 }}>
            <button className="aw-btn" onClick={() => setMode(mode === "min" ? "" : "min")} aria-label="Küçült" title={mode === "min" ? "Geri yükle" : "Küçült"}>{mode === "min" ? "▢" : "—"}</button>
            <button className="aw-btn" onClick={() => setMode(mode === "max" ? "" : "max")} aria-label="Büyüt" title={mode === "max" ? "Geri yükle" : "Ekranı kapla"}>{mode === "max" ? "❐" : "☐"}</button>
            <button className="aw-btn" onClick={onClose} aria-label="Kapat">✕</button>
          </span>
        </div>
        {mode !== "min" && <div className="aw-mbody">{children}</div>}
        {mode !== "min" && footer && <div className="aw-mfoot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, inline }: { label: string; children: React.ReactNode; inline?: boolean }) {
  return (
    <label className={inline ? "inline" : ""}>
      {inline ? null : <span>{label}</span>}
      {children}
      {inline ? <span>{label}</span> : null}
    </label>
  );
}

export function NumberIn({ value, onChange, min, max, step = 1 }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return <input className="aw-in" type="number" value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <span className="aw-seg">
      {options.map((o) => (
        <button key={o.v} type="button" className={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </span>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<any>(0);
  const show = (m: string, ms = 3200) => {
    setMsg(m);
    clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(null), ms);
  };
  return { msg, show };
}

/** Basit SVG simge — harici simge kütüphanesine gerek kalmasın. */
export function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Yana açılan alt menü (bağlam menüsü): satırın sağında sabit konumlu bir panel açar. */
export function Flyout({ label, open, onOpen, children }: { label: React.ReactNode; open: boolean; onOpen: () => void; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    if (!open || !row.current) { setPos(null); return; }
    const r = row.current.getBoundingClientRect();
    const f = fly.current?.getBoundingClientRect();
    const w = f?.width || 260, h = f?.height || 200;
    let left = r.right + 2;
    if (left + w > window.innerWidth - 4) left = Math.max(4, r.left - w - 2);
    const top = Math.max(4, Math.min(r.top, window.innerHeight - h - 4));
    setPos({ left, top });
  }, [open, children]);
  return (
    <div ref={row} onMouseEnter={onOpen}>
      <button type="button" className={"aw-mi" + (open ? " hl" : "")} onMouseDown={(e) => e.preventDefault()} onClick={onOpen}>
        <span>{label}</span><span className="k">▸</span>
      </button>
      {open && (
        <div ref={fly} className="aw-pop aw-fly" style={{ position: "fixed", left: pos?.left ?? -9999, top: pos?.top ?? 0, zIndex: 1001 }} onMouseDown={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
    </div>
  );
}
