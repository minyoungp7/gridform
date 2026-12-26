<div align="center">

<img src="docs/brand/gridform-wordmark.svg" alt="Gridform" width="340" />

**See which sponsor logos survive the crop.**

Rehearse a sponsor placement on a 3D Formula-style car, inspect a synchronized portrait crop, and compare alternative layouts under a team's priorities — before a single real asset is produced.

[**Live demo →**](https://minyoungpark7531.github.io/gridform/) · [Report an issue](https://github.com/minyoungpark7531/gridform/issues)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](package.json)
[![Pages](https://github.com/minyoungpark7531/gridform/actions/workflows/pages.yml/badge.svg)](https://github.com/minyoungpark7531/gridform/actions/workflows/pages.yml)

</div>

<p align="center">
  <img src="docs/preview.png" alt="Gridform camera replay screen, comparing a baseline and proposed sponsor layout with a live portrait crop check" width="820" />
</p>

> This is a prototype with an original 3D car and three **fictional** sponsors (Aster, Pico, Vale). It demonstrates the decision workflow, not a calibrated production tool — see [Disclaimer](#disclaimer).

## What it does

- **Camera replay** — scrub a synchronized full-frame and portrait crop together, and see exactly how much sponsor ink survives the crop and vehicle occlusion at any angle.
- **Layout optimizer** — an exact assignment search picks the eligible placement that maximizes a priority-weighted team score under sponsor protections (loss limits, locked zones, photo minimums).
- **Deal sheet & run history** — eligibility, priorities and locks at a glance, plus the 50 most recent local drafts.
- **Project intake** *(local only)* — import your own GLB model, transparent sponsor artwork, a sponsor CSV and a project manifest to replace the fictional demo data.
- **Frame evidence** *(local only)* — a pinned headless-Chromium worker measures real visibility per sponsor/shot combination instead of relying on the live in-browser estimate.
- **Recognition pilot** *(local only)* — pair real photographs with the installed baseline and collect independent human responses.

Try the [live demo](https://minyoungpark7531.github.io/gridform/) for the camera replay and optimizer with the fictional sample data — no install required. Run it locally to unlock project intake, frame evidence and the recognition pilot against your own assets.

## Try the sidepod decision (live demo)

1. In **Baseline**, select **Side profile**. Aster fills the sidepod. Choose **Head-on** and watch its visible ink fall to zero. The slider, drag gesture and play button move both views together.
2. Choose **Proposed** to see Aster on the nose under the same camera. **Compare** shows both layouts together. Select **Live crop check** for pixel counts and bounds, or choose a different sponsor in the dropdown.
3. Reset the scenario, then select **Optimize layout**. At 60% video / 40% photos with a five-point loss limit, the example moves Aster to the nose and Pico to the cowl; Vale stays on the wing. The team score rises from **48.17 to 59.17**.
4. Set Aster's photo minimum to **70%** and optimize again — the original layout wins. At **90%**, even the best available slot falls short. Inspect the rejected alternatives and the effect of changing the video share.
5. **Deal sheet** shows eligibility, priorities and locks. **Export review** downloads the selected scenario and all its results as JSON.

## Running it locally

Requires Python 3.9+, Node 22.12+, and pnpm 11.

```sh
pnpm install --frozen-lockfile
pnpm renderer:install
pnpm build
python3 -m scripts.measure_example
python3 -m services.project.server --port 8000
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in a WebGL 2 browser. The Python service uses only the standard library. For hot reload, keep the service running and use `pnpm dev` in a second terminal — Vite proxies `/api` to port 8000.

On a prepared macOS workspace, double-click **Start Gridform.command** instead; it opens a browser and starts the local server for you.

### Local project intake

Open [Project intake](http://127.0.0.1:8000/intake) to import a static GLB, transparent PNGs, a sponsor CSV and a project manifest. Inspect placements and camera crops, resolve terms, then save a reviewed baseline and explore feasible layouts. See the [setup and file guide](docs/INTAKE.md) and [sample files](fixtures/intake/). Personal project data stays on the local server; the hosted demo continues to use the fictional counts.

### Measured project comparisons

Open the [measured example](http://127.0.0.1:8000/intake?example=1) or select **Frame evidence** on a reviewed version. **Measure frames** starts the offline Chromium worker, comparing saved color images, visible masks, projected ink, sponsor changes and crop sensitivity. See the [measurement guide](docs/EVIDENCE.md). This requires Node and the pinned browser on the local machine.

### Assistant and reviewed exports

Open [Review export](http://127.0.0.1:8000/intake?example=1&review=1) to prepare a watermarked internal or single-sponsor report. A named reviewer checks the audience and any visible artwork before the final HTML download. A local stdio MCP adapter can score, compare, inspect frames and prepare drafts — see the [connection and review guide](docs/ASSISTANT.md).

### Recognition study and team pilot

[Start the fictional rehearsal](http://127.0.0.1:8000/pilot) or choose **Recognition pilot** from a measured project to pair real photographs with the installed baseline. Collect three independent responses per image, lock the cutoffs after tuning, inspect held-out disagreements and record the team decision. See the [facilitator guide](docs/PILOT.md) and [team preparation sheet](docs/PILOT-BRIEF.md). Field validation is pending.

## How the scoring works

| Feature | Inputs | What it answers |
| --- | --- | --- |
| Live crop check | Current 3D camera and selected wordmark, rendered in the browser | How much projected ink survives cropping and car occlusion in this view? |
| Layout optimizer | [Fixed demo counts](fixtures/demo/project.json) from 20 one-second samples and 10 photographs | Which eligible layout maximizes the priority-weighted score under this brief? |

The live check samples the decal alone and against vehicle depth on a shared 1080 × 1920 portrait grid, including ink beyond the crop. A pass requires a front-facing decal, at least 80% remaining ink, and visible bounds of at least 27 pixels on the short edge.

The optimizer uses exact fractions, filters conflicting placements, and respects each sponsor's loss limit separately. Ties favor fewer moves, then the first zone tuple in alphabetical order. Layout codes list Aster, Pico and Vale in sequence: **L** = left sidepod, **N** = nose, **C** = upper cowl, **W** = rear wing.

## Project layout

```
apps/viewer/src     React UI, Three.js model, camera controls, live ink sampler
packages/scoring     Exact assignment search, weighted scoring, pass thresholds
services/project     Viewer + loopback JSON API (binds to 127.0.0.1 only)
fixtures/demo        Synthetic fixture used by the live demo and tests
tests                Solver, measurement rules, local API, persistence, rendered geometry, browser workflow
```

The service serves project metadata at `GET /api/project`, runs at `GET /api/runs` and `GET /api/runs/{id}`, saved comparisons at `POST /api/optimize`, and transient frame verdicts at `POST /api/measure`. See the [measurement endpoints guide](docs/EVIDENCE.md) for reviewed-project routes.

More background: [implementation decisions](docs/DECISIONS.md) · [roadmap](docs/ROADMAP.md).

## Testing

```sh
python3 replay_example.py
python3 -m unittest discover -s tests -v
pnpm test:renderer
python3 -m tests.render_integration
pnpm test:browser
```

`pnpm test:browser` builds the viewer and drives an installed Google Chrome against a temporary local server and database, exercising the review workflow, export, saved camera views, mobile sizing and known mask geometries (including 50% occlusion).

## Disclaimer

Fictional sponsors and synthetic aggregate counts. The 3D car is an illustrative preview, not scoring evidence — moving the camera cannot change the fixture scores. No individual frames, audience exposure, commercial value or production approval are established by this prototype.

## License

[MIT](LICENSE) © 2026 Minyoung Park
