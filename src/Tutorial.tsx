import { useEffect, useState } from "react";

export type Step = {
  /** `data-tut` value of the control this step points at. */
  target: string;
  title: string;
  text: string;
  /** The step is finished when this returns true. */
  done: () => boolean;
};

type Box = { left: number; top: number; width: number; height: number };

/**
 * A guided walk-through. Each step points at one control and says what to do.
 * It moves on by itself when the step's `done` test passes.
 */
export function Tutorial({ steps, onClose }: { steps: Step[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const finished = i >= steps.length;
  const step = steps[Math.min(i, steps.length - 1)];

  // Move on as soon as the current step is done.
  useEffect(() => {
    if (!finished && step.done()) {
      const t = setTimeout(() => setI((n) => n + 1), 500);
      return () => clearTimeout(t);
    }
  });

  // Keep the highlight on the control as the page scrolls or resizes.
  useEffect(() => {
    if (finished) { setBox(null); return; }
    const find = () => {
      const el = document.querySelector<HTMLElement>(`[data-tut="${step.target}"]`);
      if (!el) return setBox(null);
      const r = el.getBoundingClientRect();
      setBox((b) => (b && b.left === r.left && b.top === r.top && b.width === r.width && b.height === r.height ? b : { left: r.left, top: r.top, width: r.width, height: r.height }));
    };
    find();
    document.querySelector<HTMLElement>(`[data-tut="${step.target}"]`)?.scrollIntoView({ block: "nearest" });
    const id = setInterval(find, 150);
    return () => clearInterval(id);
  }, [step.target, finished]);

  if (finished) {
    return (
      <div className="tut-card tut-center" role="dialog" aria-label="Tutorial finished">
        <b>That's the whole job</b>
        <p>You chose a part and a material, let PlateCAM plan the cuts, checked its reasons, watched the cutter run, and saved a program. Change any dimension on the left and the plan updates to match.</p>
        <div className="tut-actions"><button className="btn primary small" onClick={onClose}>Finish</button></div>
      </div>
    );
  }

  // Put the card beside the control, wherever there is room.
  const cardW = 300, gap = 12;
  let style: React.CSSProperties = { left: 16, top: 16 };
  if (box) {
    const right = box.left + box.width + gap, below = box.top + box.height + gap;
    if (right + cardW < window.innerWidth) style = { left: right, top: Math.max(8, Math.min(box.top, window.innerHeight - 190)) };
    else if (box.left - gap - cardW > 0) style = { left: box.left - gap - cardW, top: Math.max(8, Math.min(box.top, window.innerHeight - 190)) };
    else style = { left: Math.max(8, Math.min(box.left, window.innerWidth - cardW - 8)), top: Math.min(below, window.innerHeight - 190) };
  }
  return (
    <>
      {box && <div className="tut-ring" style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8 }} />}
      <div className="tut-card" style={{ ...style, width: cardW }} role="dialog" aria-label={`Tutorial step ${i + 1} of ${steps.length}`}>
        <span className="tut-count">Step {i + 1} of {steps.length}</span>
        <b>{step.title}</b>
        <p>{step.text}</p>
        <div className="tut-actions">
          <button className="btn small" onClick={onClose}>Stop tutorial</button>
          <button className="btn small" onClick={() => setI(i + 1)}>Skip step</button>
        </div>
      </div>
    </>
  );
}
