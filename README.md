# PlateCAM

Automatic CNC programming for flat parts. Describe a plate with pockets and
holes, pick a material, and PlateCAM plans the whole job: which operations to
run, in what order, with which cutter, at what speed and feed. Then it shows
the cutter running the program and writes the G-code.

**Try it: https://banhbaox.github.io/platecam/** and click **Tutorial**.

It runs entirely in the browser. There is no server and nothing to install.

**This is a demo.** The speeds and feeds are conservative starting values.
Prove out any program before cutting metal with it.

## What it does

- **Plans the job.** Face the top, spot and drill the holes, circle-mill holes
  no drill fits, rough and finish each pocket, then cut the outside with tabs.
- **Picks the cutter.** A pocket gets the largest end mill that fits its
  corners. A hole gets a drill if one matches, and an end mill if not.
- **Works out speeds and feeds** from the material's surface speed and chip
  load, capped at the spindle's top speed.
- **Explains itself.** Every operation lists the reasons for its choices, the
  way a machinist would explain them to someone learning.
- **Says what it cannot cut,** and why: a corner too tight for any cutter in
  the rack, a hole too small, a feature that runs off the part.
- **Simulates the program.** Play, pause, scrub, and turn the 3D view.
- **Writes G-code and a setup sheet.** The G-code is plain G0 and G1 moves for
  a Fanuc-style 3-axis mill, so it reads the same on any control.
- **Teaches.** The Tutorial button walks through a full job in six steps. Each
  step points at the control to use and moves on when you have done it.

## Run it

You need Node 20 or newer.

```bash
npm install
npm run dev     # http://localhost:5173
```

```bash
npm test        # 81 tests of the CAM engine
npm run build   # static site in dist/
```

## How it is built

```
src/cam/          the CAM engine: plain TypeScript, no browser code
  types.ts        parts, features, tools, moves, operations
  geometry.ts     rounded rectangles, circles, depth steps
  library.ts      materials, the tool rack, sample parts
  plan.ts         the planner: tool choice, speeds and feeds, toolpaths
  post.ts         G-code and the setup sheet
  sim.ts          the timed list of moves the simulation plays
  cam.test.ts     the tests
src/View3D.tsx    canvas drawing with a hand-written 3D projection
src/Tutorial.tsx  the guided walk-through
src/App.tsx       the screen
```

The engine is separate from the screen. `autoPlan(part, material)` takes plain
data and returns plain data, so it can be tested without a browser.

### What the tests check

The tests run the planner on every sample part in every material and check the
toolpaths themselves, not only that the code runs:

- Every operation starts and ends at the safe height.
- No rapid move travels sideways near the work, and none goes into uncut stock.
- Nothing cuts deeper than the part needs.
- Pocket toolpaths stay inside the pocket walls by the cutter's radius, and the
  finish pass reaches the wall.
- The outside cut never enters the finished outline, reaches final size, and
  leaves its tabs.
- The G-code has a tool change for each tool, contains only valid words, and
  its deepest Z matches the plan.

## Limits

PlateCAM is deliberately small. It handles one setup on a 3-axis mill, with
rectangular pockets and round holes cut from the top. It does not read CAD
files, model the vise or clamps, check for collisions with the tool holder, or
do 3D surfacing. Pocket entry is a straight plunge, where a ramp or helix would
be better for the cutter.

## Publishing it

The workflow in `.github/workflows/ci.yml` runs the tests on every push. On the
main branch it can also publish the built site to GitHub Pages. To switch that
on, set Settings > Pages > Source to GitHub Actions, then add a repository
variable named `DEPLOY_PAGES` with the value `true`.
