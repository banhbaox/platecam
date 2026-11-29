import { useEffect, useRef, useState } from "react";
import { circle, roundedRect, type Pt } from "./cam/geometry";
import type { Seg } from "./cam/sim";
import type { Part, Plan, Tool } from "./cam/types";

type Props = {
  part: Part;
  plan: Plan | null;
  segs: Seg[];
  time: number;
  selected: number | null;
  tool: { x: number; y: number; z: number; tool: Tool } | null;
};

const VIEWS = { top: { yaw: 0, pitch: 0 }, angled: { yaw: -0.55, pitch: 0.95 } };

/**
 * The part, its stock and the toolpaths, drawn on a canvas with a simple
 * orthographic projection. Drag to turn the view, scroll to zoom.
 */
export function View3D({ part, plan, segs, time, selected, tool }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ ...VIEWS.angled, zoom: 1 });
  const [size, setSize] = useState({ w: 600, h: 400 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = ref.current!.parentElement!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom with the wheel without scrolling the page.
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => ({ ...v, zoom: Math.min(8, Math.max(0.4, v.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))) }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const g = canvas.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const css = getComputedStyle(canvas);
    const color = (name: string) => css.getPropertyValue(name).trim();

    const { length: L, width: W, thickness: T } = part;
    const margin = plan ? -plan.stock.x0 : 0.625, top = plan ? plan.stock.top : 0.05;
    const cx = L / 2, cy = W / 2, cz = -T / 2;
    const reach = Math.hypot(L + 2 * margin, W + 2 * margin, T + 1) / 2;
    const scale = (Math.min(size.w, size.h) / (2 * reach)) * 0.92 * view.zoom;
    const cyaw = Math.cos(view.yaw), syaw = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    const P = (x: number, y: number, z: number): [number, number] => {
      const dx = x - cx, dy = y - cy, dz = z - cz;
      const x1 = dx * cyaw - dy * syaw, y1 = dx * syaw + dy * cyaw;
      return [size.w / 2 + x1 * scale, size.h / 2 - (y1 * cp + dz * sp) * scale];
    };
    const poly = (pts: Pt[], z: number) => {
      g.beginPath();
      pts.forEach((p, i) => { const [sx, sy] = P(p.x, p.y, z); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
      g.stroke();
    };
    const line = (a: [number, number, number], b: [number, number, number]) => {
      g.beginPath(); g.moveTo(...P(...a)); g.lineTo(...P(...b)); g.stroke();
    };

    // Stock: a faint box.
    g.lineWidth = 1;
    g.strokeStyle = color("--border-strong");
    g.setLineDash([4, 4]);
    const sx0 = -margin, sy0 = -margin, sx1 = L + margin, sy1 = W + margin;
    const box: Pt[] = [{ x: sx0, y: sy0 }, { x: sx1, y: sy0 }, { x: sx1, y: sy1 }, { x: sx0, y: sy1 }, { x: sx0, y: sy0 }];
    poly(box, top);
    poly(box, -T);
    for (const c of box.slice(0, 4)) line([c.x, c.y, top], [c.x, c.y, -T]);
    g.setLineDash([]);

    // Part: outline top and bottom, then each feature at its top and its floor.
    g.strokeStyle = color("--text");
    g.lineWidth = 1.5;
    const outline = roundedRect(cx, cy, L, W, part.cornerR);
    poly(outline, 0);
    g.globalAlpha = 0.45;
    poly(outline, -T);
    g.globalAlpha = 1;
    g.lineWidth = 1;
    for (const f of part.features) {
      const floor = -(f.kind === "pocket" ? Math.min(f.depth, T) : f.through ? T : Math.min(f.depth, T));
      const shape = f.kind === "pocket" ? roundedRect(f.x, f.y, f.w, f.h, f.r, 5) : circle(f.x, f.y, f.d / 2, 28);
      poly(shape, 0);
      g.globalAlpha = 0.45;
      poly(shape, floor);
      g.globalAlpha = 1;
    }

    // Work origin.
    g.strokeStyle = color("--text-2");
    g.fillStyle = color("--text-2");
    g.lineWidth = 1.5;
    line([0, 0, 0], [0.6, 0, 0]);
    line([0, 0, 0], [0, 0.6, 0]);
    line([0, 0, 0], [0, 0, 0.6]);
    g.font = "11px system-ui, sans-serif";
    const label = (text: string, x: number, y: number, z: number) => { const [a, b] = P(x, y, z); g.fillText(text, a + 3, b - 3); };
    label("X", 0.6, 0, 0); label("Y", 0, 0.6, 0); label("Z", 0, 0, 0.6);

    // Toolpaths. What has run so far is drawn solid; the rest is faint.
    const feed = color("--s1"), rapid = color("--s2");
    const stroke = (s: Seg, k0: number, k1: number, alpha: number) => {
      g.globalAlpha = alpha;
      g.strokeStyle = s.rapid ? rapid : feed;
      g.setLineDash(s.rapid ? [3, 3] : []);
      g.lineWidth = s.rapid ? 1 : 1.4;
      g.beginPath();
      g.moveTo(...P(s.ax + (s.bx - s.ax) * k0, s.ay + (s.by - s.ay) * k0, s.az + (s.bz - s.az) * k0));
      g.lineTo(...P(s.ax + (s.bx - s.ax) * k1, s.ay + (s.by - s.ay) * k1, s.az + (s.bz - s.az) * k1));
      g.stroke();
    };
    for (const s of segs) {
      const dim = selected != null && s.op !== selected ? 0.25 : 1;
      const k = s.t1 <= time ? 1 : s.t0 >= time ? 0 : (time - s.t0) / (s.t1 - s.t0);
      if (k > 0) stroke(s, 0, k, 0.95 * dim);
      if (k < 1) stroke(s, k, 1, 0.22 * dim);
    }
    g.globalAlpha = 1;
    g.setLineDash([]);

    // The cutter: a cylinder standing on its tip.
    if (tool) {
      const r = tool.tool.dia / 2, len = 1.1;
      const ring = circle(tool.x, tool.y, r, 24);
      g.strokeStyle = color("--tool");
      g.fillStyle = color("--tool-fill");
      g.lineWidth = 1.5;
      const hull = (z: number) => { g.beginPath(); ring.forEach((p, i) => { const [a, b] = P(p.x, p.y, z); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.closePath(); };
      hull(tool.z); g.fill(); g.stroke();
      // Side lines at the cylinder's silhouette, which depends on the view angle.
      for (const side of [-1, 1]) {
        const ox = side * r * cyaw, oy = -side * r * syaw;
        line([tool.x + ox, tool.y + oy, tool.z], [tool.x + ox, tool.y + oy, tool.z + len]);
      }
      hull(tool.z + len); g.fill(); g.stroke();
    }
  }, [part, plan, segs, time, selected, tool, view, size]);

  return (
    <div className="viewport">
      <canvas
        ref={ref}
        style={{ width: size.w, height: size.h }}
        aria-label={`3D view of ${part.name} with its toolpaths. Drag to turn, scroll to zoom.`}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
          drag.current = { x: e.clientX, y: e.clientY };
          setView((v) => ({ ...v, yaw: v.yaw + dx * 0.008, pitch: Math.min(Math.PI / 2, Math.max(0, v.pitch - dy * 0.008)) }));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      />
      <div className="view-btns">
        <button className="btn small" onClick={() => setView({ ...VIEWS.top, zoom: 1 })}>Top</button>
        <button className="btn small" onClick={() => setView({ ...VIEWS.angled, zoom: 1 })}>Angled</button>
      </div>
      <div className="view-legend">
        <span><i style={{ background: "var(--s1)" }} />Cutting move</span>
        <span><i className="dash" />Rapid move</span>
        <span><i style={{ background: "var(--tool)" }} />Cutter</span>
      </div>
    </div>
  );
}
