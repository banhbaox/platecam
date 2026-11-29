import type { Material, Part, Tool } from "./types";

// Conservative starting values for a small vertical mill. They are for the
// demo: check them against the cutter maker's data before cutting anything.
export const MATERIALS: Material[] = [
  { id: "al6061", name: "Aluminum 6061", sfm: 800, chipAtHalfInch: 0.004, docFactor: 0.5, drillSfm: 250, drillFeedPerDia: 0.02 },
  { id: "st1018", name: "Steel 1018", sfm: 350, chipAtHalfInch: 0.0025, docFactor: 0.25, drillSfm: 80, drillFeedPerDia: 0.012 },
  { id: "delrin", name: "Delrin (acetal)", sfm: 600, chipAtHalfInch: 0.006, docFactor: 0.75, drillSfm: 300, drillFeedPerDia: 0.025 },
];

export const MAX_RPM = 10000;
export const RAPID_IPM = 300;

export const END_MILLS: Tool[] = [
  { number: 1, kind: "endmill", name: "1/2 in end mill, 3 flute", dia: 0.5, flutes: 3, fluteLen: 1.25 },
  { number: 2, kind: "endmill", name: "1/4 in end mill, 3 flute", dia: 0.25, flutes: 3, fluteLen: 0.75 },
  { number: 3, kind: "endmill", name: "1/8 in end mill, 3 flute", dia: 0.125, flutes: 3, fluteLen: 0.5 },
];

export const SPOT_DRILL: Tool = { number: 4, kind: "spot", name: "1/2 in spot drill, 90°", dia: 0.5, flutes: 2, fluteLen: 0.25 };

const DRILL_SIZES: [number, string][] = [
  [0.125, "1/8 in"], [0.1406, "9/64 in"], [0.1563, "5/32 in"], [0.1875, "3/16 in"], [0.201, "#7"],
  [0.25, "1/4 in"], [0.257, "letter F"], [0.3125, "5/16 in"], [0.375, "3/8 in"], [0.5, "1/2 in"],
];

export const DRILLS: Tool[] = DRILL_SIZES.map(([dia, label], i) => ({
  number: 10 + i, kind: "drill", name: `${label} drill`, dia, flutes: 2, fluteLen: Math.max(1, dia * 6),
}));

let nextId = 1;
export const newId = () => `f${nextId++}`;

export const SAMPLES: (() => Part)[] = [
  () => ({
    name: "Mounting plate", length: 6, width: 4, thickness: 0.5, cornerR: 0.25,
    features: [
      { id: newId(), kind: "pocket", x: 3, y: 2, w: 3, h: 1.75, depth: 0.25, r: 0.25 },
      { id: newId(), kind: "hole", x: 0.5, y: 0.5, d: 0.257, through: true, depth: 0.5 },
      { id: newId(), kind: "hole", x: 5.5, y: 0.5, d: 0.257, through: true, depth: 0.5 },
      { id: newId(), kind: "hole", x: 5.5, y: 3.5, d: 0.257, through: true, depth: 0.5 },
      { id: newId(), kind: "hole", x: 0.5, y: 3.5, d: 0.257, through: true, depth: 0.5 },
    ],
  }),
  () => ({
    name: "Sensor bracket", length: 5, width: 3, thickness: 0.375, cornerR: 0.125,
    features: [
      { id: newId(), kind: "pocket", x: 1.7, y: 1.5, w: 2, h: 1.2, depth: 0.2, r: 0.125 },
      { id: newId(), kind: "hole", x: 3.9, y: 1.5, d: 1, through: true, depth: 0.375 },
      { id: newId(), kind: "hole", x: 0.4, y: 0.4, d: 0.201, through: true, depth: 0.375 },
      { id: newId(), kind: "hole", x: 0.4, y: 2.6, d: 0.201, through: true, depth: 0.375 },
    ],
  }),
  () => ({
    name: "Cover with tight corners", length: 4, width: 4, thickness: 0.25, cornerR: 0.5,
    features: [
      { id: newId(), kind: "pocket", x: 2, y: 2.2, w: 2.4, h: 1.6, depth: 0.125, r: 0.0625 },
      { id: newId(), kind: "pocket", x: 2, y: 0.75, w: 1.2, h: 0.5, depth: 0.1, r: 0.03 },
      { id: newId(), kind: "hole", x: 0.5, y: 2, d: 0.1406, through: true, depth: 0.25 },
      { id: newId(), kind: "hole", x: 3.5, y: 2, d: 0.1406, through: true, depth: 0.25 },
      { id: newId(), kind: "hole", x: 2, y: 3.55, d: 0.17, through: false, depth: 0.15 },
    ],
  }),
];
