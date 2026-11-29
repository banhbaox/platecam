import { describe, expect, it } from "vitest";
import { depthSteps, roundedRect, type Pt } from "./geometry";
import { END_MILLS, MATERIALS, SAMPLES } from "./library";
import { autoPlan, BREAK_THROUGH, CLEAR, compress, drillFor, endMillForBore, endMillForPocket, millFeeds, SAFE_Z, TAB_HEIGHT } from "./plan";
import { gcode, setupSheet } from "./post";
import type { Pocket } from "./types";

const EPS = 1e-6;

/** Signed distance from a point to a rounded rectangle: negative inside. */
function sdRoundedRect(p: Pt, cx: number, cy: number, w: number, h: number, r: number): number {
  const qx = Math.abs(p.x - cx) - (w / 2 - r), qy = Math.abs(p.y - cy) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

describe("geometry", () => {
  it("makes a closed, counter-clockwise rounded rectangle inside its bounds", () => {
    const pts = roundedRect(3, 2, 4, 2, 0.5);
    expect(pts[0]).toEqual(pts[pts.length - 1]);
    let area = 0;
    for (let i = 1; i < pts.length; i++) area += pts[i - 1].x * pts[i].y - pts[i].x * pts[i - 1].y;
    expect(area / 2).toBeCloseTo(4 * 2 - (4 - Math.PI) * 0.25, 1);
    for (const p of pts) expect(sdRoundedRect(p, 3, 2, 4, 2, 0.5)).toBeLessThan(EPS);
  });
  it("gives sharp corners at zero radius", () => {
    const pts = roundedRect(0, 0, 2, 2, 0);
    expect(pts).toHaveLength(6);
    expect(pts).toContainEqual({ x: 1, y: -1 });
  });
  it("splits a depth into equal steps no deeper than the limit", () => {
    expect(depthSteps(-0.5, 0.25)).toEqual([-0.25, -0.5]);
    expect(depthSteps(-0.52, 0.25)).toHaveLength(3);
    expect(depthSteps(-0.1, 0.25)).toEqual([-0.1]);
  });
});

describe("speeds, feeds and tool choice", () => {
  it("works out rpm and feed from surface speed and chip load", () => {
    const f = millFeeds(END_MILLS[0], MATERIALS[0]); // 1/2 in, aluminum
    expect(f.rpm).toBe(6110); // 800 sfm x 3.82 / 0.5
    expect(f.feed).toBeCloseTo(73.3, 1); // 6110 x 3 flutes x 0.004
    expect(millFeeds(END_MILLS[2], MATERIALS[0]).rpm).toBe(10000); // capped at the spindle's top speed
    expect(millFeeds(END_MILLS[0], MATERIALS[1]).feed).toBeLessThan(f.feed); // steel runs slower
  });
  it("picks the largest end mill that fits a pocket's corners", () => {
    const pocket = (r: number): Pocket => ({ id: "p", kind: "pocket", x: 3, y: 2, w: 3, h: 2, depth: 0.2, r });
    expect(endMillForPocket(pocket(0.25), 0.2)?.dia).toBe(0.5);
    expect(endMillForPocket(pocket(0.125), 0.2)?.dia).toBe(0.25);
    expect(endMillForPocket(pocket(0.0625), 0.2)?.dia).toBe(0.125);
    expect(endMillForPocket(pocket(0.03), 0.2)).toBeNull();
    expect(endMillForPocket(pocket(0.25), 2)).toBeNull(); // deeper than any flute
  });
  it("drills holes a drill fits and circle-mills the rest", () => {
    expect(drillFor(0.257)?.name).toContain("letter F");
    expect(drillFor(0.26)).toBeNull();
    expect(endMillForBore(1, 0.4)?.dia).toBe(0.5);
    expect(endMillForBore(0.1, 0.1)).toBeNull();
  });
  it("drops points on a straight line", () => {
    const line = [0, 1, 2, 3].map((x) => ({ x, y: 0, z: 0, f: 10 }));
    expect(compress([...line, { x: 3, y: 1, z: 0, f: 10 }])).toHaveLength(3);
    expect(compress([line[0], line[1], { ...line[2], f: 20 }])).toHaveLength(3); // a feed change is kept
  });
});

describe.each(SAMPLES.map((make) => make()))("plan for $name", (part) => {
  describe.each(MATERIALS)("in $name", (mat) => {
    const plan = autoPlan(part, mat);
    const T = part.thickness;

    it("faces first and cuts the outside last", () => {
      expect(plan.ops[0].kind).toBe("face");
      expect(plan.ops[plan.ops.length - 1].kind).toBe("profile");
    });

    it("starts and ends every operation at the safe height", () => {
      for (const op of plan.ops) {
        expect(op.moves[0]).toMatchObject({ rapid: true, z: SAFE_Z });
        expect(op.moves[op.moves.length - 1]).toMatchObject({ rapid: true, z: SAFE_Z });
        expect(op.rpm).toBeGreaterThan(0);
        expect(op.feed).toBeGreaterThan(0);
        expect(op.minutes).toBeGreaterThan(0);
      }
    });

    it("never rapids sideways near the work, and never rapids into uncut stock", () => {
      const nearWork = plan.stock.top + CLEAR - EPS;
      for (const op of plan.ops) {
        let p = { x: 0, y: 0, z: SAFE_Z };
        for (const m of op.moves) {
          if (m.rapid) {
            const sideways = Math.hypot(m.x - p.x, m.y - p.y) > EPS;
            if (sideways) expect(Math.min(m.z, p.z)).toBeGreaterThanOrEqual(nearWork);
            // Only a drill may rapid below the top, back down a hole it has already cut.
            if (m.z < nearWork) expect(op.kind).toBe("drill");
          }
          p = m;
        }
      }
    });

    it("never cuts deeper than the part needs", () => {
      const deepest = Math.min(...plan.ops.flatMap((o) => o.moves.map((m) => m.z)));
      expect(deepest).toBeGreaterThanOrEqual(-(T + 0.3 * 0.5 + BREAK_THROUGH) - EPS);
    });

    it("keeps pocket cuts inside the pocket walls", () => {
      const pockets = part.features.filter((f): f is Pocket => f.kind === "pocket");
      for (const op of plan.ops.filter((o) => o.kind === "pocket")) {
        const tr = op.tool.dia / 2;
        const cutting = op.moves.filter((m) => m.z < 0);
        const pocket = pockets.find((p) => cutting.every((m) => sdRoundedRect(m, p.x, p.y, p.w, p.h, p.r) <= -tr + 1e-4));
        expect(pocket, `${op.name} stays inside one pocket`).toBeDefined();
        // The finish pass brings the wall to size: some point touches it.
        expect(Math.max(...cutting.map((m) => sdRoundedRect(m, pocket!.x, pocket!.y, pocket!.w, pocket!.h, pocket!.r)))).toBeGreaterThan(-tr - 1e-3);
        expect(Math.min(...cutting.map((m) => m.z))).toBeCloseTo(-Math.min(pocket!.depth, T + BREAK_THROUGH), 6);
      }
    });

    it("cuts the outside to size without touching the part, and leaves tabs", () => {
      const op = plan.ops[plan.ops.length - 1];
      const tr = op.tool.dia / 2;
      const cutting = op.moves.filter((m) => m.z < 0);
      const dist = cutting.map((m) => sdRoundedRect(m, part.length / 2, part.width / 2, part.length, part.width, part.cornerR));
      expect(Math.min(...dist)).toBeGreaterThan(tr - 1e-3); // never inside the finished outline
      expect(Math.min(...dist)).toBeLessThan(tr + 1e-3); // and the finish pass reaches it
      expect(Math.min(...cutting.map((m) => m.z))).toBeCloseTo(-(T + BREAK_THROUGH), 6);
      const tabZ = -(T - TAB_HEIGHT);
      expect(cutting.filter((m) => Math.abs(m.z - tabZ) < EPS).length).toBeGreaterThanOrEqual(8);
    });

    it("writes G-code a control can read", () => {
      const code = gcode(part, mat, plan);
      const lines = code.trim().split("\n");
      expect(lines[0]).toBe("%");
      expect(lines.slice(-2)).toEqual(["M30", "%"]);
      expect(code).not.toMatch(/NaN|undefined|Infinity/);
      const changes = plan.ops.filter((o, i) => i === 0 || o.tool.number !== plan.ops[i - 1].tool.number).length;
      expect(code.match(/^T\d+ M6/gm)).toHaveLength(changes);
      for (const line of lines) {
        const bare = line.replace(/\(.*?\)/g, "").trim();
        if (!bare || bare === "%") continue;
        expect(bare).toMatch(/^(O\d+|[GMTSHXYZF]-?\d*\.?\d*)( [GMTSHXYZF]-?\d*\.?\d*)*$/);
      }
      // The deepest Z in the program is the deepest Z in the plan.
      let deepest = 0, feeds = 0;
      for (const line of lines) {
        const m = /^G[01]\b.*?Z(-?\d*\.?\d*)/.exec(line);
        if (m) deepest = Math.min(deepest, parseFloat(m[1]));
        if (/^G1\b/.test(line)) feeds++;
      }
      expect(deepest).toBeCloseTo(Math.min(...plan.ops.flatMap((o) => o.moves.map((m) => m.z))), 4);
      expect(feeds).toBeGreaterThan(20);
    });

    it("lists every tool on the setup sheet", () => {
      const sheet = setupSheet(part, mat, plan);
      for (const op of plan.ops) expect(sheet).toContain(op.tool.name);
    });
  });
});

describe("warnings", () => {
  it("explains what could not be cut", () => {
    const [plate, bracket, cover] = SAMPLES.map((make) => autoPlan(make(), MATERIALS[0]));
    expect(plate.warnings).toEqual([]);
    expect(bracket.warnings).toEqual([]);
    expect(bracket.ops.some((o) => o.kind === "bore" && o.tool.dia === 0.5)).toBe(true);
    expect(cover.warnings).toHaveLength(1);
    expect(cover.warnings[0]).toContain("corners");
    expect(cover.ops.filter((o) => o.kind === "pocket")).toHaveLength(1);
  });
  it("skips features that reach past the part", () => {
    const part = SAMPLES[0]();
    part.features.push({ id: "x", kind: "hole", x: 5.95, y: 2, d: 0.25, through: true, depth: 0 });
    expect(autoPlan(part, MATERIALS[0]).warnings[0]).toContain("past the edge");
  });
});
