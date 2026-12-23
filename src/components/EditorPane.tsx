import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import InlineRegion from "./InlineRegion";
import TableQuickBar from "./TableQuickBar";
import { regionBlocksHtml } from "../editor/regionHtml";
import type { DocTab, PageSettings, Region, SmartVariable } from "../types";
import type { FullConfig } from "../lib/config";
import { buildExtensions } from "../editor/extensions";
import { chooseFromPopup, PopupState } from "../editor/variables";
import { repaste } from "../editor/paste";
import { autoFitTable, currentTable } from "../editor/tables";
import { regionOnPage } from "../lib/regionPages";
import * as I from "./icons";
import { naturalLH } from "../lib/fontMetrics";
import { cmToPx, expandTokens, pageDims, pageLabelFor, PX_PER_CM } from "../lib/units";
import { countWords } from "../state";
import { installTouch } from "../editor/touch";
import { VRuler, ColMarks, tableGeom } from "./Rulers";

export interface PaneProps {
  tab: DocTab;
  cfg: FullConfig;
  paneId: number;
  focused: boolean;
  variables: SmartVariable[];
  dictating: string; // "" | durum metni
  onFocus: () => void;
  onReady: (ed: any | null) => void;
  onDoc: (tabId: string, json: any) => void;
  onDirty: (tabId: string) => void;
  onTick: () => void;
  onContext: (x: number, y: number) => void;
  onListProps?: () => void;
  onRegion: (kind: "header" | "footer" | "first") => void;
  onTableMenu: (x: number, y: number) => void;
  onTableMenuClose?: () => void;
  onPage: (tabId: string, patch: Partial<PageSettings>) => void;
  onCommentClick: (id: string) => void;
  renderFloat: (ed: any) => React.ReactNode;
}

const GAP = 24;

// sekmeler arası geçişte yakınlaştırma düzeyi korunur
const zoomMem: Record<string, number | "fit"> = {};

function RegionView({ region, pageNo, total, title, numLabel, numCol, innerRef, onClick, kind }: { region: Region; pageNo: number; total: number; title: string; numLabel: string | null; numCol: "left" | "center" | "right" | null; innerRef?: (el: HTMLDivElement | null) => void; onClick: () => void; kind: string }) {
  const t = (s: string) => expandTokens(s || "", pageNo, total, title);
  const col = (c: "left" | "center" | "right") => {
    const base = t(region[c]);
    if (numLabel && numCol === c) return base ? base + "\n" + numLabel : numLabel;
    return base;
  };
  const style: React.CSSProperties = { fontSize: region.fontSize + "pt", ["--bs" as any]: region.fontSize + "pt", color: region.color || undefined };
  const bodyHtml = region.blocks && region.blocks.length ? regionBlocksHtml(region.blocks, pageNo, total, title) : null;
  const jc = region.imageAlign === "center" ? "center" : region.imageAlign === "right" ? "flex-end" : "flex-start";
  return (
    <div ref={innerRef} className="aw-region" style={style} onDoubleClick={onClick} title={kind === "first" ? "Antet — düzenlemek için çift tıklayın" : kind === "header" ? "Üst bilgi — düzenlemek için çift tıklayın" : "Alt bilgi — düzenlemek için çift tıklayın"}>
      <span className="hint">{kind === "first" ? "Antet" : kind === "header" ? "Üst bilgi" : "Alt bilgi"} ✎ çift tıkla</span>
      {bodyHtml !== null ? (
        <>
          <div className="ProseMirror aw-region-pm" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
          {numLabel && <div style={{ textAlign: numCol || "center" }}>{numLabel}</div>}
        </>
      ) : (<>
      {region.image && (
        <div className="rimg" style={{ justifyContent: jc }}>
          <img src={region.image} style={{ width: region.imageWidth }} alt="" />
        </div>
      )}
      {(region.title || region.subtitle) && (
        <div style={{ textAlign: region.titleAlign }}>
          {region.title && <div style={{ fontWeight: 700, fontSize: "1.25em" }}>{t(region.title)}</div>}
          {region.subtitle && <div>{t(region.subtitle)}</div>}
        </div>
      )}
      <div className="cols">
        <div>{col("left")}</div>
        <div>{col("center")}</div>
        <div>{col("right")}</div>
      </div>
      </>)}
    </div>
  );
}

function MarginHandle({ y, label, onDrag }: { y: number; label: string; onDrag: (dyPx: number) => void }) {
  return (
    <div title={label} className="aw-mhandle" style={{ top: y - 4 }}
      onPointerDown={(e) => {
        e.preventDefault(); e.stopPropagation();
        const el = e.currentTarget as HTMLElement;
        el.setPointerCapture(e.pointerId);
        let last = e.clientY;
        const move = (ev: PointerEvent) => { onDrag(ev.clientY - last); last = ev.clientY; };
        const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
      }}><span>{label}</span></div>
  );
}

function Ruler({ tab, ed, scale, left, scrollLeft, onPage, wpx, geom }: { tab: DocTab; ed: any; scale: number; left: number; scrollLeft: number; onPage: PaneProps["onPage"]; wpx: number; geom: any }) {
  const p = tab.page;
  const d = pageDims(p);
  const ticks: React.ReactNode[] = [];
  const cmW = d.w;
  for (let i = 0; i <= cmW * 2; i++) {
    const cm = i / 2;
    const major = i % 2 === 0;
    ticks.push(<span key={i} className={"tick" + (major ? " m" : "")} style={{ left: cm * PX_PER_CM }} />);
    if (major && cm > 0 && cm < cmW) ticks.push(<span key={"n" + i} className="num" style={{ left: cm * PX_PER_CM }}>{cm}</span>);
  }
  const startDrag = (side: "left" | "right") => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX;
    const m0 = p.margins[side];
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale / PX_PER_CM;
      let m = side === "left" ? m0 + dx : m0 - dx;
      m = Math.round(Math.max(0.5, Math.min(cmW / 2 - 0.5, m)) * 20) / 20;
      onPage(tab.id, { margins: { ...p.margins, [side]: m } });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  // seçili paragrafın girinti işaretçileri (üstteki: ilk satır, alttaki: sol girinti)
  let par: any = null;
  let cellOff = 0;
  try {
    if (ed && !ed.isDestroyed && (ed.isActive("paragraph") || ed.isActive("heading")) && !ed.isActive("listItem")) {
      par = ed.isActive("heading") ? ed.getAttributes("heading") : ed.getAttributes("paragraph");
      if (ed.isActive("tableCell") || ed.isActive("tableHeader")) {
        // hücre içi paragraf: işaretçiler hücre metin başlangıcına göre kaydırılır
        const dn: any = ed.view.domAtPos(ed.state.selection.from).node;
        const el: HTMLElement | null = (dn?.nodeType === 3 ? dn.parentElement : dn)?.closest?.("p,h1,h2,h3,h4,h5,h6") || null;
        if (el) {
          const pm = ed.view.dom as HTMLElement;
          const pad = parseFloat(getComputedStyle(pm).paddingLeft) || 0;
          const base = (el.getBoundingClientRect().left - pm.getBoundingClientRect().left - pad) / scale / PX_PER_CM - (Number(par.indent) || 0);
          cellOff = Math.round(base * 100) / 100;
        }
      }
    }
  } catch { par = null; }
  const ind = Number(par?.indent) || 0, fl = Number(par?.firstLine) || 0;
  const dragInd = (which: "first" | "left") => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, i0 = ind, f0 = fl;
    const snap = (v: number) => Math.round(v * 20) / 20;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale / PX_PER_CM;
      if (which === "first") (ed.commands as any).setFirstLine(snap(Math.max(-i0, f0 + dx)));
      else (ed.commands as any).setIndent(snap(Math.max(0, i0 + dx)));
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return (
    <div className="aw-ruler" title="Kenar boşluklarını sürükleyerek ayarlayın">
      <div className="inner" style={{ width: wpx, transform: `translateX(${left - scrollLeft}px) scale(${scale})` }}>
        <div className="zone" style={{ left: 0, width: p.margins.left * PX_PER_CM }} />
        <div className="zone" style={{ right: 0, width: p.margins.right * PX_PER_CM }} />
        {ticks}
        <ColMarks ed={ed} scale={scale} geom={geom} />
        <span className="mh" style={{ left: p.margins.left * PX_PER_CM }} onPointerDown={startDrag("left")} />
        <span className="mh" style={{ left: wpx - p.margins.right * PX_PER_CM }} onPointerDown={startDrag("right")} />
        {par && <span className="ind fl" title="İlk satır girintisi (sürükleyin)" style={{ left: (p.margins.left + cellOff + ind + fl) * PX_PER_CM }} onPointerDown={dragInd("first")} />}
        {par && <span className="ind" title="Paragraf sol girintisi (sürükleyin)" style={{ left: (p.margins.left + cellOff + ind) * PX_PER_CM }} onPointerDown={dragInd("left")} />}
      </div>
    </div>
  );
}

export default function EditorPane(props: PaneProps) {
  const { tab, cfg } = props;
  const page = tab.page;
  const scrollRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | "fit">(() => zoomMem[props.tab.id] ?? "fit");
  useEffect(() => { zoomMem[props.tab.id] = zoom; }, [zoom, props.tab.id]);
  const [box, setBox] = useState({ w: 800, sl: 0, st: 0 });
  const [pages, setPages] = useState(1);
  const [hdrH, setHdrH] = useState({ top: 0, first: 0, bottom: 0 });
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const [popup, setPopup] = useState<PopupState | null>(null);
  const [float, setFloat] = useState<{ x: number; y: number } | null>(null);
  const [corner, setCorner] = useState<{ left: number; top: number } | null>(null);
  const [pasted, setPasted] = useState<any>(null);
  const regionEls = useRef<Record<string, HTMLDivElement | null>>({});
  const docTimer = useRef<any>(0);
  const propsRef = useRef(props);
  propsRef.current = props;
  const tickRaf = useRef(0);
  const mountedAt = useRef(Date.now());

  const dims = pageDims(page);
  const W = Math.round(cmToPx(dims.w));
  const H = Math.round(cmToPx(dims.h));
  const mL = cmToPx(page.margins.left);
  const mR = cmToPx(page.margins.right);
  const mT = page.exactTop ? cmToPx(page.margins.top) : Math.max(cmToPx(page.margins.top), hdrH.top > 0 ? cmToPx(page.headerDistance) + hdrH.top : 0);
  const mB = page.exactBottom ? cmToPx(page.margins.bottom) : Math.max(cmToPx(page.margins.bottom), hdrH.bottom > 0 ? cmToPx(page.footerDistance) + hdrH.bottom : 0);
  // ilk sayfa farklıysa kendi üst/alt bilgisinin yüksekliğine göre başlar/biter (Word gibi)
  const mT1 = page.exactTop || !page.differentFirstPage ? mT : Math.max(cmToPx(page.margins.top), hdrH.first > 0 ? cmToPx(page.headerDistance) + hdrH.first : 0);
  const mB1 = page.exactBottom || !(page.differentFirstPage && page.firstFooterEmpty) ? mB : cmToPx(page.margins.bottom);
  const contentH = Math.max(100, H - mT - mB);
  const stride = H + GAP;
  const scale = zoom === "fit" ? Math.max(0.3, Math.min(1.25, (box.w - 24) / W)) : zoom;

  const scaleRef = useRef(1);
  scaleRef.current = scale;
  // iki parmakla yaklaştırma/uzaklaştırma (dokunmatik) ve izleme dörtgeni/Ctrl+tekerlek
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const clamp = (z: number) => Math.round(Math.max(0.25, Math.min(4, z)) * 100) / 100;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      setZoom(clamp(scaleRef.current * Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.01))));
    };
    let d0 = 0, z0 = 1;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (ev: TouchEvent) => { if (ev.touches.length === 2) { d0 = dist(ev.touches); z0 = scaleRef.current; } };
    const tm = (ev: TouchEvent) => {
      if (ev.touches.length !== 2 || !d0) return;
      ev.preventDefault();
      setZoom(clamp(z0 * (dist(ev.touches) / d0)));
    };
    const te = (ev: TouchEvent) => { if (ev.touches.length < 2) d0 = 0; };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchmove", tm, { passive: false });
    el.addEventListener("touchend", te);
    return () => { el.removeEventListener("wheel", onWheel); el.removeEventListener("touchstart", ts); el.removeEventListener("touchmove", tm); el.removeEventListener("touchend", te); };
  }, []);

  const editor = useEditor(
    {
      extensions: buildExtensions(),
      content: tab.doc as any,
      editorProps: {
        attributes: { spellcheck: "true", lang: "tr", autocapitalize: "sentences" },
        handleClick: (view, _pos, ev) => {
          // liste numarasına / işaretine tıklama: liste ayarları
          const liEl = (ev.target as HTMLElement)?.closest?.("li") as HTMLElement | null;
          if (liEl && (ev as MouseEvent).detail >= 1 && (ev as MouseEvent).clientX < liEl.getBoundingClientRect().left - 2 && (ev as MouseEvent).clientX > liEl.getBoundingClientRect().left - 60) {
            try {
              const p = view.posAtDOM(liEl, 0) + 1;
              view.dispatch(view.state.tr.setSelection((view.state.selection.constructor as any).near(view.state.doc.resolve(p))));
              propsRef.current.onListProps?.();
              return true;
            } catch { /* yok say */ }
          }
          const el = (ev.target as HTMLElement)?.closest?.(".aw-comment") as HTMLElement | null;
          if (el?.dataset.commentId) propsRef.current.onCommentClick(el.dataset.commentId);
          return false;
        },
        handleDOMEvents: {
          contextmenu: (view, ev: any) => {
            ev.preventDefault();
            const hit = view.posAtCoords({ left: ev.clientX, top: ev.clientY });
            const sel = view.state.selection;
            if (hit && (hit.pos < sel.from || hit.pos > sel.to) && sel.constructor.name !== "CellSelection") {
              try {
                const TS = sel.constructor as any;
                view.dispatch(view.state.tr.setSelection(TS.near(view.state.doc.resolve(hit.pos))));
              } catch {
                /* yok say */
              }
            }
            propsRef.current.onContext(ev.clientX, ev.clientY);
            return true;
          },
          focus: () => {
            propsRef.current.onFocus();
            return false;
          },
        },
      },
      onUpdate: ({ editor: e }) => {
        if (Date.now() - mountedAt.current > 900) propsRef.current.onDirty(propsRef.current.tab.id);
        clearTimeout(docTimer.current);
        docTimer.current = setTimeout(() => {
          propsRef.current.onDoc(propsRef.current.tab.id, e.getJSON());
          const text = e.state.doc.textBetween(0, e.state.doc.content.size, " ", " ");
          setStats({ words: countWords(text), chars: text.length });
        }, 350);
      },
      onTransaction: () => {
        if (!tickRaf.current) {
          tickRaf.current = requestAnimationFrame(() => {
            tickRaf.current = 0;
            propsRef.current.onTick();
            updateOverlays();
          });
        }
      },
    },
    []
  );

  useEffect(() => { if (!editor) return; return installTouch(editor.view); }, [editor]);

  // ---- editörü dışarı ver / kapanışta belgeyi sakla
  useEffect(() => {
    if (!editor) return;
    props.onReady(editor);
    const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, " ", " ");
    setStats({ words: countWords(text), chars: text.length });
    return () => {
      clearTimeout(docTimer.current);
      try {
        propsRef.current.onDoc(propsRef.current.tab.id, editor.getJSON());
      } catch {
        /* yok say */
      }
      props.onReady(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const refreshPages = useCallback(() => {
    const e: any = editor;
    if (e && !e.isDestroyed) e.storage.pagination.refresh();
  }, [editor]);

  // ---- depolama (storage) senkronu
  useEffect(() => {
    const e: any = editor;
    if (!e) return;
    e.storage.pagination.layout = { contentH, marginTop: mT, marginBottom: mB, gap: GAP, scale, firstTop: mT1, firstBottom: mB1 };
    e.storage.pagination.textWidth = Math.floor(W - mL - mR);
    e.storage.pagination.onPages = (n: number) => setPages(n);
    refreshPages();
  }, [editor, contentH, mT, mB, mT1, mB1, scale, W, refreshPages]);

  useEffect(() => {
    const e: any = editor;
    if (!e) return;
    e.storage.tableLogic.rules = tab.rules;
    e.storage.variables.variables = props.variables;
    e.storage.variables.onPopup = (p: PopupState) => setPopup(p.open ? p : null);
    e.storage.trackChanges.enabled = tab.trackChanges;
    e.storage.trackChanges.author = cfg.author;
    e.storage.pasteTools.mode = cfg.defaultPasteMode;
    e.storage.pasteTools.onPasted = (p: any) => {
      setPasted(p);
      setTimeout(() => setPasted((cur: any) => (cur === p ? null : cur)), 7000);
    };
    e.view.dispatch(e.state.tr.setMeta("aw-formula", true).setMeta("addToHistory", false));
  }, [editor, tab.rules, props.variables, tab.trackChanges, cfg.author, cfg.defaultPasteMode]);

  // ---- ölçüler: kaydırma alanı genişliği
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox((b) => ({ ...b, w: el.clientWidth })));
    ro.observe(el);
    setBox((b) => ({ ...b, w: el.clientWidth }));
    return () => ro.disconnect();
  }, [cfg.showRuler]);

  // ---- üst/alt bilgi yüksekliği (kenar boşluğu otomatik büyür)
  useLayoutEffect(() => {
    const h = (k: string) => regionEls.current[k]?.offsetHeight || 0;
    // Word gibi: 2. sayfa ve sonrası kendi (varsayılan) üst bilgisine göre; ilk sayfa farklıysa fazlalık yalnız 1. sayfaya eklenir
    const first = h("h0");
    const top = page.differentFirstPage && pages > 1 ? h("h1") : Math.max(first, h("h1"));
    const bot = Math.max(h("f0"), h("f1"));
    setHdrH((c) => (Math.abs(c.top - top) > 1 || Math.abs(c.first - first) > 1 || Math.abs(c.bottom - bot) > 1 ? { top, first, bottom: bot } : c));
  });

  // ---- yüzen çubuk + tablo köşesi + belge fontu
  function updateOverlays() {
    const e: any = editor;
    if (!e || e.isDestroyed || !areaRef.current) return;
    const sel = e.state.selection;
    const isCell = sel.constructor.name === "CellSelection";
    if (!sel.empty && !isCell && sel.constructor.name === "TextSelection" && e.isFocused) {
      try {
        const c = e.view.coordsAtPos(sel.from);
        setFloat({ x: Math.max(8, Math.min(window.innerWidth - 300, c.left)), y: Math.max(8, c.top - 46) });
      } catch {
        setFloat(null);
      }
    } else setFloat(null);
    const info = currentTable(e.state);
    if (info) {
      const dom: HTMLElement | null = e.view.nodeDOM(info.pos);
      const r = dom?.getBoundingClientRect?.();
      const a = areaRef.current.getBoundingClientRect();
      if (r) setCorner({ left: (r.left - a.left) / scale - 22, top: (r.top - a.top) / scale });
      else setCorner(null);
    } else setCorner(null);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const on = () => setBox((b) => ({ ...b, sl: el.scrollLeft, st: el.scrollTop }));
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);

  const total = pages;
  // imlecin bulunduğu sayfa (dikey cetvel o sayfayı gösterir) ve tablo geometrisi
  let curPage = 0;
  try {
    if (editor && !editor.isDestroyed && areaRef.current) {
      const c = editor.view.coordsAtPos(editor.state.selection.from);
      const ar = areaRef.current.getBoundingClientRect();
      curPage = Math.max(0, Math.min(pages - 1, Math.floor((c.top - ar.top) / scale / stride)));
    }
  } catch { curPage = 0; }
  const geom = cfg.showRuler ? tableGeom(editor, scale, areaRef.current, curPage, stride) : null;
  const hdAcc = useRef(0);
  const titleNoExt = tab.title.replace(/\.[^.]+$/, "");
  const stageW = W * scale;
  const stageH = (pages * stride - GAP) * scale;
  const stageLeft = Math.max(0, (box.w - stageW) / 2);
  const pos = page.numbering.position;
  const numCol: "left" | "center" | "right" = pos.endsWith("left") ? "left" : pos.endsWith("right") ? "right" : "center";
  const numInHeader = pos.startsWith("header");

  const [editing, setEditing] = useState<{ kind: "header" | "first" | "footer"; sheet: number } | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const marginAcc = useRef(0);
  /** Üst/alt boşluk sınırını sürükleme: piksel farkı cm'ye çevrilip kenar boşluğuna eklenir. */
  const marginDrag = (side: "top" | "bottom", dyPx: number) => {
    const pg = pageRef.current;
    marginAcc.current += dyPx / scale;
    // başlangıç: ekranda görünen (etkin) sınır; sürükleyince artık "tam" (exact) kabul edilir
    const eff = side === "top" ? mT / PX_PER_CM : mB / PX_PER_CM;
    const cur = (side === "top" ? pg.exactTop : pg.exactBottom) ? pg.margins[side] : eff;
    const next = Math.round(Math.max(0.3, Math.min(12, cur + marginAcc.current / PX_PER_CM)) * 20) / 20;
    if (next !== cur) { marginAcc.current = 0; props.onPage(tab.id, { margins: { ...pg.margins, [side]: next }, ...(side === "top" ? { exactTop: true } : { exactBottom: true }) }); }
  };
  const sheets = useMemo(() => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < pages; i++) {
      const n = i + 1;
      const first = n === 1 && page.differentFirstPage;
      const hdr = first ? page.firstHeader : page.header;
      const dn = n + (page.startPage ?? 1) - 1;
      const label = pageLabelFor(dn, total, page);
      const hk = i < 2 ? "h" + i : "hx";
      const fk = i < 2 ? "f" + i : "fx";
      out.push(
        <div key={i} className="aw-sheet" style={{ top: i * stride, width: W, height: H, background: page.pageColor }}>
          {page.border && (page.border.display === "all" || (page.border.display === "firstPage" && n === 1) || (page.border.display === "notFirst" && n > 1)) && (() => {
            const b = page.border!;
            const sp = (b.spacePt * 96) / 72;
            const st = b.style === "thick" ? "solid" : b.style;
            const inset = b.offsetFrom === "text" ? { top: mT - sp - b.widthPx, bottom: mB - sp - b.widthPx, left: mL - sp - b.widthPx, right: mR - sp - b.widthPx } : { top: sp, bottom: sp, left: sp, right: sp };
            return <div style={{ position: "absolute", ...inset, border: `${Math.max(b.widthPx, st === "double" ? 3 : 1)}px ${st} ${b.color}`, pointerEvents: "none" }} />;
          })()}
          {editing && editing.sheet === i && editing.kind !== "footer" && <MarginHandle y={mT} label="Üst boşluk sınırı — sürükleyin" onDrag={(dy) => marginDrag("top", dy)} />}
          {editing && editing.sheet === i && editing.kind === "footer" && <MarginHandle y={H - mB} label="Alt boşluk sınırı — sürükleyin" onDrag={(dy) => marginDrag("bottom", -dy)} />}
          <div className="aw-region-wrap" style={{ position: "absolute", left: mL, right: mR, top: cmToPx(page.headerDistance) }}>
            {editing && editing.sheet === i && editing.kind === (first ? "first" : "header") ? (
              <InlineRegion scale={scale} region={hdr} kind={editing.kind} showFirstToggle diffFirst={page.differentFirstPage} innerRef={(el) => (regionEls.current[hk] = el)}
                onSave={(r, d) => { props.onPage(tab.id, { [first ? "firstHeader" : "header"]: r, differentFirstPage: d } as any); setEditing(null); }}
                onCancel={() => setEditing(null)} onDialog={() => { setEditing(null); props.onRegion(first ? "first" : "header"); }} />
            ) : !first && !regionOnPage(hdr, n) ? null : (
            <RegionView kind={first ? "first" : "header"} region={hdr} pageNo={dn} total={total} title={titleNoExt} numLabel={numInHeader ? label : null} numCol={numCol} innerRef={(el) => (regionEls.current[hk] = el)} onClick={() => setEditing({ kind: first ? "first" : "header", sheet: i })} />
            )}
          </div>
          <div className="aw-region-wrap foot" style={{ position: "absolute", left: mL, right: mR, bottom: cmToPx(page.footerDistance) }}>
            {editing && editing.sheet === i && editing.kind === "footer" ? (
              <InlineRegion scale={scale} region={page.footer} kind="footer" showFirstToggle={false} diffFirst={page.differentFirstPage} innerRef={(el) => (regionEls.current[fk] = el)}
                onSave={(r) => { props.onPage(tab.id, { footer: r } as any); setEditing(null); }}
                onCancel={() => setEditing(null)} onDialog={() => { setEditing(null); props.onRegion("footer"); }} />
            ) : !regionOnPage(page.footer, n) || (n === 1 && page.differentFirstPage && page.firstFooterEmpty) ? null : (
            <RegionView kind="footer" region={page.footer} pageNo={dn} total={total} title={titleNoExt} numLabel={numInHeader ? null : label} numCol={numCol} innerRef={(el) => (regionEls.current[fk] = el)} onClick={() => setEditing({ kind: "footer", sheet: i })} />
            )}
          </div>
        </div>
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, page, W, H, mL, mR, titleNoExt, total, editing]);

  const fontStyle = {
    "--pt": mT1 + "px",
    "--pb": mB + "px",
    "--pl": mL + "px",
    "--pr": mR + "px",
    "--pw": W + "px",
    "--ph": pages * stride - GAP + "px",
    "--bf": `"${tab.baseFont}", serif`,
    "--lhf": String(naturalLH(tab.baseFont)),
    "--bs": tab.baseSize + "pt",
  } as React.CSSProperties;

  return (
    <div className={"aw-pane" + (props.focused ? " focus" : "")} onMouseDownCapture={props.onFocus} onTouchStartCapture={props.onFocus}>
      {cfg.showRuler && <Ruler tab={tab} ed={editor} scale={scale} left={stageLeft + (window.innerWidth <= 720 ? 0 : 18)} scrollLeft={box.sl} onPage={props.onPage} wpx={W} geom={geom} />}
      {cfg.showRuler && <VRuler ed={editor} scale={scale} scrollTop={box.st} pageTop={16 + curPage * stride} H={H} mT={mT} mB={mB} headerDist={cmToPx(page.headerDistance)} geom={geom}
        onMargin={(side, dy) => marginDrag(side, dy)}
        onHeaderDist={(dy) => { hdAcc.current += dy / scale / PX_PER_CM; const v = Math.max(0, Math.round((pageRef.current.headerDistance + hdAcc.current) * 100) / 100); if (Math.abs(v - pageRef.current.headerDistance) >= 0.01) { hdAcc.current = 0; props.onPage(tab.id, { headerDistance: v }); } }} />}
      <div className={"aw-scroll" + (cfg.showRuler ? " withv" : "")} ref={scrollRef}>
        <div className="aw-stage" style={{ width: stageW, height: stageH + 60, paddingTop: 16 }}>
          <div className="aw-sheetarea" ref={areaRef} style={{ top: 16, width: W, height: pages * stride - GAP, transform: `scale(${scale})`, ["--bf" as any]: `"${tab.baseFont}", serif`, ["--lhf" as any]: String(naturalLH(tab.baseFont)) }}
               onDoubleClick={(ev) => {
                 // Word gibi: sayfanın üst/alt boşluğuna (cetvelin dışı) çift tıklayınca üst/alt bilgi düzenlenir
                 const t = ev.target as HTMLElement;
                 if (t.closest?.(".aw-region, .aw-inline-region")) return;
                 const r = areaRef.current?.getBoundingClientRect();
                 if (!r) return;
                 const y = (ev.clientY - r.top) / scale;
                 const i = Math.floor(y / stride);
                 const local = y - i * stride;
                 if (i < 0 || i >= pages || local > H) return;
                 const n = i + 1;
                 if (local < mT) { ev.preventDefault(); setEditing({ kind: n === 1 && page.differentFirstPage ? "first" : "header", sheet: i }); }
                 else if (local > H - mB) { ev.preventDefault(); setEditing({ kind: "footer", sheet: i }); }
               }}>
            {sheets}
            <div className="aw-editor" style={fontStyle}>
              <EditorContent editor={editor} />
              <TableQuickBar ed={editor} />
            </div>
            {corner && (
              <div
                className="aw-tcorner"
                style={{ left: corner.left, top: corner.top }}
                title="Tablo özellikleri (çift tık: içeriğe sığdır)"
                onDoubleClick={(e) => {
                  e.preventDefault();
                  const info = currentTable(editor!.state);
                  if (info) autoFitTable(editor, info.pos, Math.round(W - mL - mR));
                  props.onTableMenuClose?.();
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  props.onTableMenu(r.left, r.bottom + 2);
                }}
              >
                ⊞
              </div>
            )}
          </div>
        </div>
      </div>

      {float && editor && (
        <div className="aw-float" style={{ left: float.x, top: float.y }} onMouseDown={(e) => e.preventDefault()}>
          {props.renderFloat(editor)}
        </div>
      )}
      {popup && popup.open && editor && (
        <div className="aw-vpop" style={{ left: popup.left, top: popup.top + 4 }} onMouseDown={(e) => e.preventDefault()}>
          {popup.items.map((it, i) => (
            <div key={it.kind + it.key} className={"it" + (i === popup.index ? " hl" : "")} onClick={() => chooseFromPopup(editor, it)}>
              <b>{it.label}</b>
              <small>{it.preview}</small>
            </div>
          ))}
        </div>
      )}
      {pasted && editor && (
        <div className="aw-pastebar">
          <span>Yapıştırma:</span>
          {(["adapt", "plain", "source"] as const).map((m) => (
            <button key={m} className={"aw-btn" + (pasted.mode === m ? " on" : "")} onClick={() => { repaste(editor, m); setPasted({ ...pasted, mode: m }); }}>
              {m === "adapt" ? "Uyarla" : m === "plain" ? "Düz metin" : "Kaynak biçimi"}
            </button>
          ))}
          <button className="aw-btn" onClick={() => setPasted(null)}>✕</button>
        </div>
      )}
      {props.dictating && <div className="aw-dict">🎙 {props.dictating}</div>}
      <div className="aw-status">
        <span className="pg">Sayfa {Math.max(1, Math.min(pages, Math.floor((box.st + 200) / (stride * scale)) + 1))} / {pages}</span>
        <span>{stats.words} sözcük</span>
        <span>{stats.chars} karakter</span>
        {tab.trackChanges && <span style={{ color: "var(--accent)" }}>● Değişiklik izleme açık</span>}
        <span className="grow" />
        <button className="aw-btn" onClick={() => setZoom("fit")} title="Genişliğe sığdır"><I.FitW /></button>
        <button className="aw-btn" onClick={() => setZoom(Math.max(0.3, Math.round((scale - 0.1) * 10) / 10))} title="Uzaklaştır"><I.Minus /></button>
        <input type="range" min={30} max={250} value={Math.round(scale * 100)} onChange={(e) => setZoom(parseInt(e.target.value, 10) / 100)} />
        <button className="aw-btn" onClick={() => setZoom(Math.min(2.5, Math.round((scale + 0.1) * 10) / 10))} title="Yakınlaştır"><I.PlusSm /></button>
        <button className="aw-btn pct" title="%100 yap" onClick={() => setZoom(1)}>%{Math.round(scale * 100)}</button>
      </div>
    </div>
  );
}
