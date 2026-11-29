// All lengths are inches. The work origin is the part's lower-left corner
// (X0 Y0) on its finished top face (Z0). Z is negative into the part.

export type Pocket = { id: string; kind: "pocket"; x: number; y: number; w: number; h: number; depth: number; r: number };
export type Hole = { id: string; kind: "hole"; x: number; y: number; d: number; through: boolean; depth: number };
export type Feature = Pocket | Hole;

export type Part = {
  name: string;
  length: number; // X
  width: number; // Y
  thickness: number; // Z
  cornerR: number;
  features: Feature[];
};

export type Material = {
  id: string;
  name: string;
  /** Surface speed for a carbide end mill, feet per minute. */
  sfm: number;
  /** Feed per tooth for a 1/2 in end mill. Scales with diameter. */
  chipAtHalfInch: number;
  /** Depth of cut per pass, as a share of cutter diameter. */
  docFactor: number;
  /** Surface speed for a high-speed-steel drill. */
  drillSfm: number;
  /** Drill feed per revolution, as a share of drill diameter. */
  drillFeedPerDia: number;
};

export type Tool = {
  number: number;
  kind: "endmill" | "drill" | "spot";
  name: string;
  dia: number;
  flutes: number;
  fluteLen: number;
};

/** One straight move to an absolute position. Feed moves carry a feed rate in in/min. */
export type Move = { x: number; y: number; z: number; rapid?: boolean; f?: number };

export type OpKind = "face" | "spot" | "drill" | "bore" | "pocket" | "profile";

export type Operation = {
  id: string;
  kind: OpKind;
  name: string;
  tool: Tool;
  rpm: number;
  feed: number;
  plunge: number;
  moves: Move[];
  /** Plain-language reasons for the choices made, shown to the user. */
  reasons: string[];
  minutes: number;
};

export type Plan = {
  ops: Operation[];
  warnings: string[];
  stock: { x0: number; y0: number; x1: number; y1: number; top: number; bottom: number };
  minutes: number;
};
