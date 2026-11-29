import { RAPID_IPM } from "./library";
import { SAFE_Z } from "./plan";
import type { Plan } from "./types";

export type Seg = {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  rapid: boolean;
  op: number;
  /** Minutes from the start of the program. */
  t0: number;
  t1: number;
};

/** Every move in the plan as a timed segment, in the order the machine runs them. */
export function timeline(plan: Plan): Seg[] {
  const segs: Seg[] = [];
  let p = { x: 0, y: 0, z: SAFE_Z }, t = 0;
  plan.ops.forEach((op, i) => {
    for (const m of op.moves) {
      const d = Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z);
      const dt = d / (m.rapid ? RAPID_IPM : m.f || 1);
      segs.push({ ax: p.x, ay: p.y, az: p.z, bx: m.x, by: m.y, bz: m.z, rapid: !!m.rapid, op: i, t0: t, t1: t + dt });
      t += dt;
      p = m;
    }
  });
  return segs;
}

/** Where the tool is at time `t`, and which operation is running. */
export function toolAt(segs: Seg[], t: number): { x: number; y: number; z: number; op: number } | null {
  if (!segs.length) return null;
  let lo = 0, hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].t1 < t) lo = mid + 1;
    else hi = mid;
  }
  const s = segs[lo];
  const k = s.t1 > s.t0 ? Math.min(1, Math.max(0, (t - s.t0) / (s.t1 - s.t0))) : 1;
  return { x: s.ax + (s.bx - s.ax) * k, y: s.ay + (s.by - s.ay) * k, z: s.az + (s.bz - s.az) * k, op: s.op };
}
