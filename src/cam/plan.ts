import { circle, densify, depthSteps, roundedRect, startNear, type Pt } from "./geometry";
import { DRILLS, END_MILLS, MAX_RPM, RAPID_IPM, SPOT_DRILL } from "./library";
import type { Hole, Material, Move, Operation, OpKind, Part, Plan, Pocket, Tool } from "./types";

export const SAFE_Z = 1.0; // every operation starts and ends here
export const CLEAR = 0.1; // rapid down to this far above the stock
export const STOCK_MARGIN = 0.625; // extra stock around the part, each side
export const TOP_ALLOWANCE = 0.05; // faced off the top
export const BREAK_THROUGH = 0.02; // how far through cuts go into the spoilboard
export const FINISH_ALLOWANCE = 0.01; // left on walls by roughing passes
export const TAB_HEIGHT = 0.04;
export const TAB_WIDTH = 0.375;
const DRILL_MATCH = 0.002; // a drill within this of the hole size is a match

const inch = (n: number) => `${+n.toFixed(4)} in`;
const round = (n: number, step: number) => Math.round(n / step) * step;

// ---------- speeds and feeds ----------

export function millFeeds(tool: Tool, mat: Material) {
  const rpm = round(Math.min(MAX_RPM, (mat.sfm * 3.82) / tool.dia), 10);
  const chip = mat.chipAtHalfInch * (tool.dia / 0.5);
  const feed = round(rpm * tool.flutes * chip, 0.1);
  return { rpm, feed, plunge: round(feed * 0.3, 0.1) };
}

export function drillFeeds(tool: Tool, mat: Material) {
  const rpm = round(Math.min(MAX_RPM, (mat.drillSfm * 3.82) / tool.dia), 10);
  const feed = round(rpm * mat.drillFeedPerDia * tool.dia, 0.1);
  return { rpm, feed, plunge: feed };
}

function spotFeeds(mat: Material) {
  const rpm = round(Math.min(MAX_RPM, (mat.drillSfm * 3.82) / 0.25), 10);
  return { rpm, feed: round(rpm * 0.003, 0.1), plunge: round(rpm * 0.003, 0.1) };
}

// ---------- move helpers ----------

class Path {
  moves: Move[] = [];
  rapid(x: number, y: number, z: number) { this.moves.push({ x, y, z, rapid: true }); }
  feed(x: number, y: number, z: number, f: number) { this.moves.push({ x, y, z, f }); }
  /** Start an operation: above the first point at the safe height, then down near the work. */
  start(p: Pt, top: number) { this.rapid(p.x, p.y, SAFE_Z); this.rapid(p.x, p.y, top + CLEAR); }
  end() { const last = this.moves[this.moves.length - 1]; this.rapid(last.x, last.y, SAFE_Z); }
}

/** Remove points that lie on a straight line between their neighbours. */
export function compress(moves: Move[]): Move[] {
  const out: Move[] = [];
  for (const m of moves) {
    const a = out[out.length - 2], b = out[out.length - 1];
    if (a && b && !!b.rapid === !!m.rapid && b.f === m.f) {
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = m.x - b.x, vy = m.y - b.y, vz = m.z - b.z;
      const cross = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      const dot = ux * vx + uy * vy + uz * vz;
      if (cross < 1e-9 && dot > 0) { out[out.length - 1] = m; continue; }
    }
    out.push(m);
  }
  return out;
}

/** Minutes to run a list of moves, starting from `from`. */
export function runMinutes(moves: Move[], from: Move): number {
  let t = 0, p = from;
  for (const m of moves) {
    const d = Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z);
    t += d / (m.rapid ? RAPID_IPM : m.f || 1);
    p = m;
  }
  return t;
}

// ---------- tool choice ----------

/** The largest end mill that fits a pocket's corners and width and can reach its depth. */
export function endMillForPocket(p: Pocket, depth: number): Tool | null {
  return END_MILLS.find((t) => t.dia / 2 <= p.r + 1e-9 && t.dia <= 0.9 * Math.min(p.w, p.h) && t.fluteLen >= depth) ?? null;
}

export function drillFor(d: number): Tool | null {
  return DRILLS.find((t) => Math.abs(t.dia - d) <= DRILL_MATCH) ?? null;
}

/** The largest end mill that can circle inside a hole: no more than 80% of its diameter. */
export function endMillForBore(d: number, depth: number): Tool | null {
  return END_MILLS.find((t) => t.dia <= 0.8 * d && t.fluteLen >= depth) ?? null;
}

// ---------- the plan ----------

export function autoPlan(part: Part, mat: Material): Plan {
  const { length: L, width: W, thickness: T } = part;
  const stock = { x0: -STOCK_MARGIN, y0: -STOCK_MARGIN, x1: L + STOCK_MARGIN, y1: W + STOCK_MARGIN, top: TOP_ALLOWANCE, bottom: -T };
  const warnings: string[] = [];
  const ops: Operation[] = [];
  let n = 0;
  const add = (kind: OpKind, name: string, tool: Tool, f: { rpm: number; feed: number; plunge: number }, path: Path, reasons: string[]) => {
    path.end();
    ops.push({ id: `op${++n}`, kind, name, tool, ...f, moves: compress(path.moves), reasons, minutes: 0 });
  };

  // Sort the features and set aside the ones that cannot be cut.
  const pockets: Pocket[] = [];
  const holes: Hole[] = [];
  for (const f of part.features) {
    const label = f.kind === "pocket" ? `Pocket at X${f.x} Y${f.y}` : `Hole at X${f.x} Y${f.y}`;
    const halfW = f.kind === "pocket" ? f.w / 2 : f.d / 2, halfH = f.kind === "pocket" ? f.h / 2 : f.d / 2;
    if (halfW <= 0 || halfH <= 0 || (f.kind === "pocket" ? f.depth : f.through ? 1 : f.depth) <= 0) {
      warnings.push(`${label} has a size or depth of zero, so it was skipped.`);
    } else if (f.x - halfW < 0 || f.x + halfW > L || f.y - halfH < 0 || f.y + halfH > W) {
      warnings.push(`${label} reaches past the edge of the part, so it was skipped.`);
    } else if (f.kind === "pocket") pockets.push(f);
    else holes.push(f);
  }

  // 1. Face the top.
  {
    const tool = END_MILLS[0], f = millFeeds(tool, mat), tr = tool.dia / 2;
    const stepover = 0.7 * tool.dia;
    const rows = Math.ceil((stock.y1 - stock.y0) / stepover);
    const xa = stock.x0 - tr - 0.1, xb = stock.x1 + tr + 0.1;
    const path = new Path();
    path.start({ x: xa, y: stock.y0 }, stock.top);
    path.feed(xa, stock.y0, 0, f.plunge);
    for (let i = 0; i <= rows; i++) {
      const y = stock.y0 + ((stock.y1 - stock.y0) * i) / rows;
      const [from, to] = i % 2 === 0 ? [xa, xb] : [xb, xa];
      path.feed(from, y, 0, f.feed);
      path.feed(to, y, 0, f.feed);
    }
    add("face", "Face the top", tool, f, path, [
      `Takes ${inch(TOP_ALLOWANCE)} off the top of the stock, so Z0 is a clean, flat face to measure every depth from.`,
      `${tool.name}: the largest cutter in the rack covers the stock in the fewest passes (${rows + 1} here).`,
      `Each pass steps over 70% of the cutter, and the cutter starts and ends off the stock so it never plunges into it.`,
    ]);
  }

  // 2. Holes: drill the ones a drill fits, circle-mill the rest.
  const drilled = new Map<Tool, { hole: Hole; depth: number }[]>();
  const bored: { hole: Hole; tool: Tool; depth: number }[] = [];
  for (const h of holes) {
    const drill = drillFor(h.d);
    const isThrough = h.through || h.depth >= T;
    if (drill) {
      const depth = isThrough ? T + 0.3 * drill.dia + BREAK_THROUGH : h.depth;
      drilled.set(drill, [...(drilled.get(drill) ?? []), { hole: h, depth }]);
      continue;
    }
    const depth = isThrough ? T + BREAK_THROUGH : h.depth;
    const mill = endMillForBore(h.d, depth);
    if (mill) bored.push({ hole: h, tool: mill, depth });
    else warnings.push(`Hole at X${h.x} Y${h.y} (${inch(h.d)}) matches no drill in the rack and is too small to circle-mill with the smallest end mill, so it was skipped.`);
  }

  const allDrilled = [...drilled.values()].flat();
  if (allDrilled.length) {
    const f = spotFeeds(mat), path = new Path();
    allDrilled.forEach(({ hole }, i) => {
      const depth = Math.min(0.2, (hole.d + 0.02) / 2);
      if (i === 0) path.start(hole, stock.top);
      else { path.rapid(hole.x, hole.y, stock.top + 0.25); path.rapid(hole.x, hole.y, stock.top + CLEAR); }
      path.feed(hole.x, hole.y, -depth, f.feed);
      path.rapid(hole.x, hole.y, stock.top + 0.25);
    });
    add("spot", `Spot ${allDrilled.length} hole${allDrilled.length > 1 ? "s" : ""}`, SPOT_DRILL, f, path, [
      `A short, stiff spot drill marks each hole first, so the longer drill starts on center and does not walk.`,
      `Each spot goes just past the hole's diameter, which leaves a small chamfer on the finished hole.`,
    ]);
  }

  for (const [tool, list] of drilled) {
    const f = drillFeeds(tool, mat), peck = tool.dia, path = new Path();
    list.forEach(({ hole, depth }, i) => {
      if (i === 0) path.start(hole, stock.top);
      else { path.rapid(hole.x, hole.y, stock.top + 0.25); path.rapid(hole.x, hole.y, stock.top + CLEAR); }
      const pecks = Math.max(1, Math.ceil(depth / peck));
      for (let k = 1; k <= pecks; k++) {
        const z = -(depth * k) / pecks;
        path.feed(hole.x, hole.y, z, f.feed);
        path.rapid(hole.x, hole.y, stock.top + CLEAR); // pull out to clear chips
        if (k < pecks) path.rapid(hole.x, hole.y, z + 0.02);
      }
      path.rapid(hole.x, hole.y, stock.top + 0.25);
    });
    const through = list.some((l) => l.depth > T);
    add("drill", `Drill ${list.length} × ${inch(tool.dia)}`, tool, f, path, [
      `${tool.name}: it matches the hole size, and drilling is the fastest way to make a hole.`,
      `Pecks one diameter at a time (${inch(peck)}) and pulls out between pecks to clear chips.`,
      through ? `Through holes go ${inch(0.3 * tool.dia + BREAK_THROUGH)} past the bottom so the drill's point clears the part.` : `Blind holes stop at the depth entered.`,
    ]);
  }

  for (const { hole, tool, depth } of bored) {
    const f = millFeeds(tool, mat), r = hole.d / 2 - tool.dia / 2, path = new Path();
    const pitch = mat.docFactor * tool.dia * 0.5, turns = Math.ceil(depth / pitch), steps = 32;
    path.start({ x: hole.x + r, y: hole.y }, stock.top);
    path.feed(hole.x + r, hole.y, 0, f.plunge);
    for (let i = 1; i <= turns * steps; i++) {
      const a = (2 * Math.PI * i) / steps;
      path.feed(hole.x + r * Math.cos(a), hole.y + r * Math.sin(a), (-depth * i) / (turns * steps), f.feed);
    }
    for (const p of circle(hole.x, hole.y, r, steps)) path.feed(p.x, p.y, -depth, f.feed); // clean up the floor
    path.feed(hole.x, hole.y, -depth, f.feed);
    add("bore", `Circle-mill ${inch(hole.d)} hole`, tool, f, path, [
      `No drill in the rack is ${inch(hole.d)}, so the hole is cut with an end mill moving in a circle.`,
      `${tool.name}: the largest end mill that is no more than 80% of the hole, which leaves room for chips.`,
      `It spirals down ${inch(pitch)} per turn so the cutter is never plunged straight in, then makes one full circle at the bottom.`,
    ]);
  }

  // 3. Pockets.
  for (const p of pockets) {
    const isThrough = p.depth >= T;
    const depth = isThrough ? T + BREAK_THROUGH : p.depth;
    const tool = endMillForPocket(p, depth);
    if (!tool) {
      const smallest = END_MILLS[END_MILLS.length - 1];
      warnings.push(
        p.r < smallest.dia / 2
          ? `Pocket at X${p.x} Y${p.y} has ${inch(p.r)} corners, smaller than the smallest end mill's radius (${inch(smallest.dia / 2)}), so it was skipped. Use a larger corner radius.`
          : `Pocket at X${p.x} Y${p.y} is too narrow or too deep for any end mill in the rack, so it was skipped.`,
      );
      continue;
    }
    const f = millFeeds(tool, mat), tr = tool.dia / 2, stepover = 0.45 * tool.dia;
    const half = Math.min(p.w, p.h) / 2;
    const offsets: number[] = [];
    for (let o = tr + FINISH_ALLOWANCE; o < half; o += stepover) offsets.push(o);
    if (!offsets.length || half - offsets[offsets.length - 1] > 0.9 * tr) offsets.push(half - 0.001);
    offsets.reverse(); // cut from the middle out to the wall
    const ring = (o: number) => roundedRect(p.x, p.y, p.w - 2 * o, p.h - 2 * o, p.r - o);
    const depths = depthSteps(-depth, mat.docFactor * tool.dia);
    const path = new Path();
    const first = ring(offsets[0])[0];
    path.start(first, stock.top);
    for (const z of depths) {
      path.feed(first.x, first.y, z, f.plunge);
      for (const o of offsets) for (const q of ring(o)) path.feed(q.x, q.y, z, f.feed);
      path.feed(first.x, first.y, z, f.feed);
    }
    for (const q of ring(tr)) path.feed(q.x, q.y, -depth, f.feed); // finish the wall at full depth
    add("pocket", `Pocket ${+p.w.toFixed(3)} × ${+p.h.toFixed(3)}`, tool, f, path, [
      `${tool.name}: the largest end mill that fits the ${inch(p.r)} corners. A bigger cutter clears faster but cannot reach into them.`,
      `Roughs from the middle out in ${depths.length} depth${depths.length > 1 ? "s" : ""} of ${inch(depth / depths.length)}, stepping over 45% of the cutter and leaving ${inch(FINISH_ALLOWANCE)} on the wall.`,
      `One finish pass at full depth then takes the wall to size. It runs counter-clockwise, which is climb milling inside a pocket.`,
      `Entry is a straight plunge at 30% feed. A ramp or helix entry would be the next refinement.`,
    ]);
  }

  // 4. Cut the outside last, while the part is still held by everything around it.
  {
    const depth = T + BREAK_THROUGH;
    const tool = END_MILLS.find((t) => t.fluteLen >= depth) ?? END_MILLS[0];
    if (tool.fluteLen < depth) warnings.push(`The part is thicker than the longest end mill can cut (${inch(tool.fluteLen)}). The outside cut will not reach the bottom.`);
    const f = millFeeds(tool, mat), tr = tool.dia / 2;
    const tabZ = -(T - TAB_HEIGHT);
    const inTab = (q: Pt) =>
      (Math.abs(q.x - L / 2) < TAB_WIDTH / 2 && (q.y < 0 || q.y > W)) || (Math.abs(q.y - W / 2) < TAB_WIDTH / 2 && (q.x < 0 || q.x > L));
    const contour = (o: number) =>
      startNear(densify(roundedRect(L / 2, W / 2, L + 2 * o, W + 2 * o, part.cornerR + o).reverse(), 0.05), { x: L * 0.25, y: -o });
    const zAt = (q: Pt, z: number) => (z < tabZ && inTab(q) ? tabZ : z);
    const depths = depthSteps(-depth, mat.docFactor * tool.dia);
    const rough = contour(tr + FINISH_ALLOWANCE), finish = contour(tr);
    const path = new Path();
    path.start(rough[0], stock.top);
    for (const z of depths) {
      path.feed(rough[0].x, rough[0].y, zAt(rough[0], z), f.plunge);
      for (const q of rough) path.feed(q.x, q.y, zAt(q, z), f.feed);
    }
    for (const q of finish) path.feed(q.x, q.y, zAt(q, -depth), f.feed);
    add("profile", "Cut the outside", tool, f, path, [
      `Done last: until now the part is held by the stock around it, so the pockets and holes are cut while it cannot move.`,
      `${tool.name} goes clockwise around the outside (climb milling) in ${depths.length} depth${depths.length > 1 ? "s" : ""}, then one finish pass takes off the last ${inch(FINISH_ALLOWANCE)}.`,
      `Four tabs, ${inch(TAB_WIDTH)} wide and ${inch(TAB_HEIGHT)} thick, keep the part attached to the stock so it cannot come loose into the cutter. Cut them by hand afterwards.`,
      `The cut goes ${inch(BREAK_THROUGH)} past the bottom, into a spoilboard under the stock.`,
    ]);
  }

  // Time each operation from where the one before it left the tool.
  let at: Move = { x: 0, y: 0, z: SAFE_Z };
  for (const op of ops) {
    op.minutes = runMinutes(op.moves, at);
    at = op.moves[op.moves.length - 1];
  }
  return { ops, warnings, stock, minutes: ops.reduce((s, o) => s + o.minutes, 0) };
}
