export type Pt = { x: number; y: number };

/**
 * A closed rounded rectangle as a polyline, counter-clockwise, starting and
 * ending at the middle of the bottom side. A radius of zero gives sharp corners.
 */
export function roundedRect(cx: number, cy: number, w: number, h: number, r: number, arcSteps = 8): Pt[] {
  w = Math.max(w, 0);
  h = Math.max(h, 0);
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  const pts: Pt[] = [{ x: cx, y: y0 }];
  const corner = (ax: number, ay: number, from: number) => {
    if (r < 1e-6) {
      pts.push({ x: ax, y: ay });
      return;
    }
    for (let i = 0; i <= arcSteps; i++) {
      const a = ((from + (90 * i) / arcSteps) * Math.PI) / 180;
      pts.push({ x: ax + r * Math.cos(a), y: ay + r * Math.sin(a) });
    }
  };
  corner(x1 - r, y0 + r, -90); // bottom right
  corner(x1 - r, y1 - r, 0); // top right
  corner(x0 + r, y1 - r, 90); // top left
  corner(x0 + r, y0 + r, 180); // bottom left
  pts.push({ x: cx, y: y0 });
  return dedupe(pts);
}

/** Drop points that repeat the one before them. */
export function dedupe(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 1e-7);
}

/** A full circle, counter-clockwise, starting and ending at angle zero. */
export function circle(cx: number, cy: number, r: number, steps = 48): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

/** Split long segments so no two neighbouring points are further apart than `max`. */
export function densify(pts: Pt[], max: number): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / max));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

/** Rotate a closed polyline (first point repeated at the end) to start nearest `target`. */
export function startNear(pts: Pt[], target: Pt): Pt[] {
  const open = pts.slice(0, -1);
  let best = 0;
  open.forEach((p, i) => {
    if (Math.hypot(p.x - target.x, p.y - target.y) < Math.hypot(open[best].x - target.x, open[best].y - target.y)) best = i;
  });
  const turned = open.slice(best).concat(open.slice(0, best));
  return turned.concat([turned[0]]);
}

export function pathLength(pts: Pt[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return d;
}

/** Evenly spaced depths from the first cut down to `bottom` (negative), none deeper than `step`. */
export function depthSteps(bottom: number, step: number): number[] {
  const n = Math.max(1, Math.ceil(Math.abs(bottom) / step - 1e-9));
  return Array.from({ length: n }, (_, i) => (bottom * (i + 1)) / n);
}
