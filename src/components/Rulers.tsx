import React, { useRef } from "react";
import { PX_PER_CM } from "../lib/units";
import { currentTable, gridEdges, applyColWidths } from "../editor/tables";

export interface TableGeom {
  tablePos: number;
  /** sütun kenarları: sayfa (sheet) koordinatında x (px) */
  cols: number[];
  /** satır alt kenarları: sayfa içi y (px) */
  rows: { y: number; h: number; pos: number }[];
}

/** İmlecin bulunduğu tablonun sütun/satır sınırlarını sayfa koordinatında verir (cetveller için). */
export function tableGeom(ed: any, scale: number, area: HTMLElement | null, curPage: number, stride: number): TableGeom | null {
  try {
    if (!ed || ed.isDestroyed || !area) return null;
    const info = currentTable(ed.state);
    if (!info) return null;
    const tdom = ed.view.nodeDOM(info.pos) as HTMLElement | null;
    const table = (tdom?.matches?.("table") ? tdom : tdom?.querySelector?.("table")) as HTMLElement | null;
    if (!table) return null;
    const ar = area.getBoundingClientRect();
    const tr = table.getBoundingClientRect();
    const edges = gridEdges(ed.view, scale, info);
    if (!edges) return null;
    const x0 = (tr.left - ar.left) / scale;
    const rows: TableGeom["rows"] = [];
    const trs = Array.from(table.querySelectorAll(":scope > tbody > tr, :scope > tr")) as HTMLElement[];
    let i = 0;
    info.node.forEach((_row: any, off: number) => {
      const el = trs[i++];
      if (!el) return;
      const r = el.getBoundingClientRect();
      rows.push({ y: (r.bottom - ar.top) / scale - curPage * stride, h: r.height / scale, pos: info.start + off });
    });
    return { tablePos: info.pos, cols: edges.map((e) => x0 + e), rows };
  } catch { return null; }
}

/** Dikey cetvel: üst/alt kenar boşluğu, üstbilgi mesafesi ve (tabloda) satır sınırları. */
export function VRuler({ ed, scale, scrollTop, pageTop, H, mT, mB, headerDist, geom, onMargin, onHeaderDist }: {
  ed: any; scale: number; scrollTop: number; pageTop: number; H: number; mT: number; mB: number; headerDist: number;
  geom: TableGeom | null; onMargin: (side: "top" | "bottom", dyPx: number) => void; onHeaderDist: (dyPx: number) => void;
}) {
  const ticks: React.ReactNode[] = [];
  const cmH = H / PX_PER_CM;
  for (let i = 0; i <= cmH * 2; i++) {
    const cm = i / 2; const major = i % 2 === 0;
    ticks.push(<span key={i} className={"vtick" + (major ? " m" : "")} style={{ top: cm * PX_PER_CM }} />);
    if (major && cm > 0 && cm < cmH) ticks.push(<span key={"n" + i} className="vnum" style={{ top: cm * PX_PER_CM }}>{cm}</span>);
  }
  const drag = (fn: (dy: number) => void) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    let last = e.clientY;
    const move = (ev: PointerEvent) => { fn(ev.clientY - last); last = ev.clientY; };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  const rowDrag = (r: { pos: number; h: number }) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const sy = e.clientY, h0 = r.h;
    const move = (ev: PointerEvent) => {
      const node = ed.state.doc.nodeAt(r.pos);
      if (!node) return;
      const h = Math.max(8, Math.round(h0 + (ev.clientY - sy) / scale));
      ed.view.dispatch(ed.state.tr.setNodeMarkup(r.pos, undefined, { ...node.attrs, height: h }));
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  return (
    <div className="aw-vruler" title="Dikey cetvel: üst/alt boşluk, üstbilgi mesafesi ve tablo satırları">
      <div className="vinner" style={{ height: H, transform: `translateY(${pageTop * scale - scrollTop}px) scale(${scale})` }}>
        <div className="vzone" style={{ top: 0, height: mT }} />
        <div className="vzone" style={{ bottom: 0, height: mB }} />
        {ticks}
        <span className="vmh" title="Üst boşluk sınırı (sürükleyin)" style={{ top: mT }} onPointerDown={drag((dy) => onMargin("top", dy))} />
        <span className="vmh" title="Alt boşluk sınırı (sürükleyin)" style={{ top: H - mB }} onPointerDown={drag((dy) => onMargin("bottom", dy))} />
        <span className="vhd" title="Üstbilgi mesafesi (sürükleyin)" style={{ top: headerDist }} onPointerDown={drag(onHeaderDist)} />
        {geom?.rows.filter((r) => r.y > 0 && r.y < H).map((r, i) => <span key={i} className="vrow" title="Satır yüksekliği (sürükleyin)" style={{ top: r.y }} onPointerDown={rowDrag(r)} />)}
      </div>
    </div>
  );
}

/** Yatay cetvel üzerindeki tablo sütun sınırı işaretçileri. */
export function ColMarks({ ed, scale, geom }: { ed: any; scale: number; geom: TableGeom | null }) {
  const start = useRef<number[]>([]);
  if (!geom) return null;
  const down = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const info = currentTable(ed.state); if (!info) return;
    const edges = gridEdges(ed.view, scale, info); if (!edges) return;
    start.current = edges.slice(1).map((v, k) => v - edges[k]);
    const sx = e.clientX;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale;
      const w = start.current.slice();
      const left = i - 1; // i. sınır = (i-1). sütunun sağı
      if (left < 0) return;
      const nd = Math.max(16, w[left] + dx); const real = nd - w[left];
      w[left] = nd;
      if (w[i] !== undefined) w[i] = Math.max(16, w[i] - real);
      applyColWidths(ed, w.map((v) => Math.round(v)), geom.tablePos);
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  return <>{geom.cols.map((x, i) => (i > 0 ? <span key={i} className="tcm" title="Tablo sütun sınırı (sürükleyin)" style={{ left: x }} onPointerDown={down(i)} /> : null))}</>;
}
