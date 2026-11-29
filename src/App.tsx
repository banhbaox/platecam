import { useEffect, useMemo, useRef, useState } from "react";
import { MATERIALS, newId, SAMPLES } from "./cam/library";
import { autoPlan } from "./cam/plan";
import { gcode, materialById, minutesText, setupSheet } from "./cam/post";
import { timeline, toolAt } from "./cam/sim";
import type { Feature, Part } from "./cam/types";
import { Tutorial, type Step } from "./Tutorial";
import { View3D } from "./View3D";

const SPEEDS = [10, 30, 100];

/** A number box that only passes on values that are real numbers in range. */
function Num({ id, label, value, onChange, min = 0, step = 0.05 }: { id: string; label: string; value: number; onChange: (n: number) => void; min?: number; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = text.trim() === "" || !Number.isFinite(Number(text)) || Number(text) < min;
  return (
    <label className="num-field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} inputMode="decimal" value={text} step={step} aria-invalid={bad}
        onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= min) onChange(n); }} />
    </label>
  );
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [sample, setSample] = useState(0);
  const [part, setPart] = useState<Part>(() => SAMPLES[0]());
  const [matId, setMatId] = useState(MATERIALS[0].id);
  const [planned, setPlanned] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [time, setTime] = useState(Infinity);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const [tutorial, setTutorial] = useState(false);
  const [saved, setSaved] = useState(false);

  const mat = materialById(matId);
  const plan = useMemo(() => (planned ? autoPlan(part, mat) : null), [planned, part, mat]);
  const segs = useMemo(() => (plan ? timeline(plan) : []), [plan]);
  const total = plan?.minutes ?? 0;
  const now = Math.min(time, total);

  // A new plan shows its finished toolpaths.
  useEffect(() => { setTime(Infinity); setPlaying(false); setSelected(null); }, [plan]);

  // Run the simulation clock.
  const last = useRef(0);
  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    let raf = requestAnimationFrame(function tick(t) {
      const dt = (t - last.current) / 60000; // real minutes
      last.current = t;
      setTime((cur) => {
        const next = Math.min(cur, total) + dt * speed;
        if (next >= total) { setPlaying(false); return Infinity; }
        return next;
      });
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  const pos = plan && now < total ? toolAt(segs, now) : null;
  const cutter = pos && plan ? { ...pos, tool: plan.ops[pos.op].tool } : null;
  const running = pos && plan ? plan.ops[pos.op] : null;

  const pickSample = (i: number) => { setSample(i); setPart(SAMPLES[i]()); setPlanned(false); };
  const patch = (p: Partial<Part>) => setPart({ ...part, ...p });
  const patchFeature = (id: string, p: Partial<Feature>) => patch({ features: part.features.map((f) => (f.id === id ? ({ ...f, ...p } as Feature) : f)) });
  const addPocket = () => patch({ features: [...part.features, { id: newId(), kind: "pocket", x: +(part.length / 2).toFixed(3), y: +(part.width / 2).toFixed(3), w: 1, h: 0.75, depth: 0.1, r: 0.125 }] });
  const addHole = () => patch({ features: [...part.features, { id: newId(), kind: "hole", x: +(part.length / 2).toFixed(3), y: +(part.width / 2).toFixed(3), d: 0.25, through: true, depth: part.thickness }] });
  const fileBase = part.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const play = () => { if (!plan) return; if (now >= total) setTime(0); setPlaying(true); };

  const startTutorial = () => {
    setSample(0); setPart(SAMPLES[0]()); setMatId(MATERIALS[0].id); setPlanned(false); setSaved(false); setTutorial(true);
  };
  const steps: Step[] = [
    { target: "sample", title: "Pick a part", text: "Open this list and choose Sensor bracket. It has a pocket, two small holes and one large hole.", done: () => part.name === "Sensor bracket" },
    { target: "material", title: "Choose the material", text: "Change it to Steel 1018. Harder material means slower speeds and shallower cuts, and you'll see that in the plan.", done: () => matId === "st1018" },
    { target: "plan", title: "Let it plan the job", text: "Click Auto plan. PlateCAM decides the operations, their order, the cutter for each one, and the speeds and feeds.", done: () => plan != null },
    { target: "ops", title: "See why", text: "Click the Pocket operation in this list. Every choice comes with its reason, the way a machinist would explain it.", done: () => selected != null && plan?.ops[selected]?.kind === "pocket" },
    { target: "play", title: "Watch it cut", text: "Press Play. The cutter runs the program in order. Drag the view to turn it, and use the slider to jump around.", done: () => playing || (now > 0 && now < total) },
    { target: "export", title: "Save the program", text: "Click Save G-code. This is the file a CNC mill runs. The setup sheet next to it tells the machinist how to set the job up.", done: () => saved },
  ];

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 32 32"><rect x="5" y="13" width="22" height="14" rx="2" fill="none" stroke="#fff" strokeWidth="3" /><path d="M16 3v12" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></svg>
          </span>
          PlateCAM
          <span className="tagline">Automatic CNC programming for flat parts</span>
        </div>
        <div className="top-actions">
          <button className="btn" onClick={startTutorial}>Tutorial</button>
          <button className="btn" disabled={!plan} onClick={() => plan && save(`${fileBase}-setup.txt`, setupSheet(part, mat, plan))}>Save setup sheet</button>
          <button className="btn primary" data-tut="export" disabled={!plan} onClick={() => { if (plan) { save(`${fileBase}.nc`, gcode(part, mat, plan)); setSaved(true); } }}>Save G-code</button>
        </div>
      </header>

      <div className="work">
        <aside className="panel">
          <section>
            <h2>Part</h2>
            <label className="field" htmlFor="sample"><span>Start from</span>
              <select id="sample" data-tut="sample" value={sample} onChange={(e) => pickSample(Number(e.target.value))}>
                {SAMPLES.map((make, i) => <option key={i} value={i}>{make().name}</option>)}
              </select>
            </label>
            <div className="grid4">
              <Num id="p-len" label="Length X" value={part.length} min={0.5} onChange={(n) => patch({ length: n })} />
              <Num id="p-wid" label="Width Y" value={part.width} min={0.5} onChange={(n) => patch({ width: n })} />
              <Num id="p-thk" label="Thickness" value={part.thickness} min={0.05} onChange={(n) => patch({ thickness: n })} />
              <Num id="p-rad" label="Corner R" value={part.cornerR} onChange={(n) => patch({ cornerR: n })} />
            </div>
            <label className="field" htmlFor="material"><span>Material</span>
              <select id="material" data-tut="material" value={matId} onChange={(e) => setMatId(e.target.value)}>
                {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          </section>

          <section>
            <h2>Features <span className="muted">inches, from the lower-left corner</span></h2>
            {part.features.map((f, i) => (
              <div className="feature" key={f.id}>
                <div className="feature-head">
                  <b>{f.kind === "pocket" ? "Pocket" : "Hole"} {i + 1}</b>
                  <button className="link" onClick={() => patch({ features: part.features.filter((x) => x.id !== f.id) })} aria-label={`Remove ${f.kind} ${i + 1}`}>Remove</button>
                </div>
                {f.kind === "pocket" ? (
                  <div className="grid3">
                    <Num id={`${f.id}-x`} label="Center X" value={f.x} onChange={(n) => patchFeature(f.id, { x: n })} />
                    <Num id={`${f.id}-y`} label="Center Y" value={f.y} onChange={(n) => patchFeature(f.id, { y: n })} />
                    <Num id={`${f.id}-d`} label="Depth" value={f.depth} min={0.005} onChange={(n) => patchFeature(f.id, { depth: n })} />
                    <Num id={`${f.id}-w`} label="Size X" value={f.w} min={0.05} onChange={(n) => patchFeature(f.id, { w: n })} />
                    <Num id={`${f.id}-h`} label="Size Y" value={f.h} min={0.05} onChange={(n) => patchFeature(f.id, { h: n })} />
                    <Num id={`${f.id}-r`} label="Corner R" value={f.r} onChange={(n) => patchFeature(f.id, { r: n })} />
                  </div>
                ) : (
                  <div className="grid3">
                    <Num id={`${f.id}-x`} label="Center X" value={f.x} onChange={(n) => patchFeature(f.id, { x: n })} />
                    <Num id={`${f.id}-y`} label="Center Y" value={f.y} onChange={(n) => patchFeature(f.id, { y: n })} />
                    <Num id={`${f.id}-dia`} label="Diameter" value={f.d} min={0.02} onChange={(n) => patchFeature(f.id, { d: n })} />
                    <label className="check" htmlFor={`${f.id}-thru`}>
                      <input id={`${f.id}-thru`} type="checkbox" checked={f.through} onChange={(e) => patchFeature(f.id, { through: e.target.checked })} /> Through
                    </label>
                    {!f.through && <Num id={`${f.id}-dep`} label="Depth" value={f.depth} min={0.005} onChange={(n) => patchFeature(f.id, { depth: n })} />}
                  </div>
                )}
              </div>
            ))}
            <div className="row-btns">
              <button className="btn small" onClick={addPocket}>Add pocket</button>
              <button className="btn small" onClick={addHole}>Add hole</button>
            </div>
          </section>

          <div className="plan-bar">
            <button className="btn primary wide" data-tut="plan" onClick={() => setPlanned(true)} disabled={planned}>
              {planned ? "Plan is up to date" : "Auto plan"}
            </button>
          </div>
        </aside>

        <main className="stage">
          <View3D part={part} plan={plan} segs={segs} time={now} selected={cutter ? null : selected} tool={cutter} />
          <div className="simbar">
            <button className="btn primary" data-tut="play" disabled={!plan} onClick={() => (playing ? setPlaying(false) : play())}>{playing ? "Pause" : "Play"}</button>
            <input id="scrub" type="range" aria-label="Position in the program" min={0} max={total || 1} step={(total || 1) / 1000} value={now} disabled={!plan}
              onChange={(e) => { setPlaying(false); setTime(Number(e.target.value)); }} />
            <span className="clock">{minutesText(now)} / {minutesText(total)}</span>
            <label className="speed" htmlFor="speed">Speed
              <select id="speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select>
            </label>
          </div>
          <p className="status">{!plan ? "No plan yet. Click Auto plan to make one." : running ? `Running: ${running.name} · T${running.tool.number} ${running.tool.name}` : "Program finished. Press Play to run it again."}</p>
        </main>

        <aside className="panel">
          <section>
            <h2>Operations {plan && <span className="muted">{minutesText(plan.minutes)} run time</span>}</h2>
            {!plan && <p className="muted">The plan appears here: each operation, the cutter it uses, and why.</p>}
            <div className="ops" data-tut="ops">
              {plan?.ops.map((op, i) => (
                <button key={op.id} className={`op${selected === i ? " on" : ""}${running === op ? " live" : ""}`} onClick={() => setSelected(selected === i ? null : i)} aria-pressed={selected === i}>
                  <span className="op-n">{i + 1}</span>
                  <span className="op-main"><b>{op.name}</b><span>T{op.tool.number} · {op.tool.name}</span></span>
                  <span className="op-time">{minutesText(op.minutes)}</span>
                </button>
              ))}
            </div>
          </section>

          {plan && selected != null && plan.ops[selected] && (
            <section className="why">
              <h2>Why: {plan.ops[selected].name}</h2>
              <dl className="feeds">
                <div><dt>Spindle</dt><dd>{plan.ops[selected].rpm.toLocaleString()} rpm</dd></div>
                <div><dt>Feed</dt><dd>{plan.ops[selected].feed.toFixed(1)} in/min</dd></div>
                <div><dt>Plunge</dt><dd>{plan.ops[selected].plunge.toFixed(1)} in/min</dd></div>
              </dl>
              <ul>{plan.ops[selected].reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </section>
          )}

          {plan && plan.warnings.length > 0 && (
            <section className="warn-box">
              <h2>! Not cut</h2>
              <ul>{plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </section>
          )}

          {plan && (
            <details className="code">
              <summary>G-code preview</summary>
              <pre>{gcode(part, mat, plan).split("\n").slice(0, 60).join("\n")}{"\n…"}</pre>
            </details>
          )}
          <p className="fine">A demo. Speeds and feeds are conservative starting values. Prove out any program before cutting.</p>
        </aside>
      </div>

      {tutorial && <Tutorial steps={steps} onClose={() => setTutorial(false)} />}
    </div>
  );
}
