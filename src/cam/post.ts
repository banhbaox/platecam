import { MATERIALS } from "./library";
import { SAFE_Z, STOCK_MARGIN, TOP_ALLOWANCE } from "./plan";
import type { Material, Part, Plan } from "./types";

const n4 = (v: number) => {
  const s = v.toFixed(4).replace(/0+$/, "").replace(/\.$/, ".");
  return s === "-0." ? "0." : s;
};

export function minutesText(min: number): string {
  const s = Math.round(min * 60);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/**
 * G-code for a generic Fanuc-style 3-axis mill, inch units. Every move is a
 * plain G0 or G1, with no canned cycles, so it reads the same on any control.
 */
export function gcode(part: Part, mat: Material, plan: Plan): string {
  const out: string[] = ["%", `O1001 (${part.name.toUpperCase().replace(/[()]/g, "")})`];
  out.push(`(MATERIAL: ${mat.name.toUpperCase().replace(/[()]/g, "")})`);
  out.push(`(X0 Y0: LOWER LEFT CORNER OF PART. Z0: FINISHED TOP FACE)`);
  out.push(`(DEMO PROGRAM. PROVE IT OUT BEFORE CUTTING)`);
  out.push("G20 G17 G40 G49 G80 G90");
  let tool = -1;
  plan.ops.forEach((op, i) => {
    out.push("", `(OP ${i + 1}: ${op.name.toUpperCase().replace(/×/g, "X")})`);
    if (op.tool.number !== tool) {
      if (tool !== -1) out.push("M5", "G28 G91 Z0.", "G90");
      out.push(`T${op.tool.number} M6 (${op.tool.name.toUpperCase().replace(/°/g, " DEG")})`);
      tool = op.tool.number;
    }
    out.push(`S${op.rpm} M3`);
    const [first, ...rest] = op.moves;
    out.push(`G54 G0 X${n4(first.x)} Y${n4(first.y)}`, `G43 H${op.tool.number} Z${n4(first.z)}`, "M8");
    let p = first, feed = -1;
    for (const m of rest) {
      let line = m.rapid ? "G0" : "G1";
      if (Math.abs(m.x - p.x) > 1e-6) line += ` X${n4(m.x)}`;
      if (Math.abs(m.y - p.y) > 1e-6) line += ` Y${n4(m.y)}`;
      if (Math.abs(m.z - p.z) > 1e-6) line += ` Z${n4(m.z)}`;
      if (!m.rapid && m.f !== feed) { line += ` F${n4(m.f!)}`; feed = m.f!; }
      if (line.length > 2) out.push(line);
      p = m;
    }
    out.push("M9");
  });
  out.push("", "M5", "G28 G91 Z0.", "G90", "M30", "%");
  return out.join("\n") + "\n";
}

/** A plain-text setup sheet for the machinist. */
export function setupSheet(part: Part, mat: Material, plan: Plan): string {
  const s = plan.stock;
  const lines = [
    `SETUP SHEET: ${part.name}`,
    "",
    `Material        ${mat.name}`,
    `Finished part   ${part.length} x ${part.width} x ${part.thickness} in`,
    `Stock           ${(s.x1 - s.x0).toFixed(3)} x ${(s.y1 - s.y0).toFixed(3)} x ${(part.thickness + TOP_ALLOWANCE).toFixed(3)} in`,
    `                (${STOCK_MARGIN} in extra on each side, ${TOP_ALLOWANCE} in on top)`,
    `Holding         Stock fixed to a spoilboard. Tabs hold the part during the outside cut.`,
    `Work origin     G54. X0 Y0 at the part's lower-left corner, ${STOCK_MARGIN} in in from the stock's corner.`,
    `                Z0 at the finished top, ${TOP_ALLOWANCE} in below the top of the raw stock.`,
    `Safe height     Z${SAFE_Z}`,
    `Run time        ${minutesText(plan.minutes)} (cutting and rapids, no tool changes)`,
    "",
    "TOOLS",
  ];
  const seen = new Set<number>();
  for (const op of plan.ops) {
    if (seen.has(op.tool.number)) continue;
    seen.add(op.tool.number);
    lines.push(`  T${String(op.tool.number).padEnd(3)} ${op.tool.name}`);
  }
  lines.push("", "OPERATIONS");
  plan.ops.forEach((op, i) => {
    lines.push(`  ${String(i + 1).padStart(2)}. ${op.name.padEnd(28)} T${String(op.tool.number).padEnd(3)} ${String(op.rpm).padStart(5)} rpm  ${op.feed.toFixed(1).padStart(5)} in/min  ${minutesText(op.minutes)}`);
  });
  if (plan.warnings.length) {
    lines.push("", "NOT CUT");
    for (const w of plan.warnings) lines.push(`  - ${w}`);
  }
  lines.push("", "Demo output. Check speeds, feeds and the program before cutting.");
  return lines.join("\n") + "\n";
}

export const materialById = (id: string) => MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
