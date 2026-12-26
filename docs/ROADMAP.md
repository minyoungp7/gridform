# Gridform roadmap

The December 2026 specification sets the product direction. The first local prototype establishes the review workflow, interactive crop measurements and exact decision logic.

## Starting milestone: a reproducible workflow demonstration

The prototype combines an original procedural car preview with the specification's fictional Aster, Pico and Vale count fixture. These are two separate inputs: moving the preview camera does not generate or change the fixture scores.

The milestone covers:

- A React and Three.js garage with a synchronized full sensor view, a centered portrait crop, four presets and locally saved angles.
- A live check of the selected wordmark against the current crop and vehicle depth. Browser tests exercise a fully visible square, a half-obscured square and marks outside the crop or facing away.
- Baseline and proposed sponsor placements on the illustrative car.
- A Python scoring service with exhaustive assignment search, exact arithmetic, the fixed Vale lock, exclusive slots, sponsor loss protections and an Aster photo floor.
- Explicit per-channel counts and trade-offs, rejected alternatives and channel-mix sensitivity.
- Immutable local draft runs in SQLite, an internal JSON export and reproducible fixture results.

The expected default result is `LNW → NCW` at 60% vertical importance: team points `48.17 → 59.17`. Aster gains 12 passing seconds in the count fixture and loses three passing photos. Pico loses one passing second. Vale remains on the wing. At 30% vertical importance, the baseline remains selected. An Aster photo floor of 70 keeps the baseline; a floor of 90 is infeasible.

Live measurements apply only to the current preview. The service does not archive them or use them in optimization. A particular passing or failing second cannot be inferred from aggregate counts. Real-car fit approvals and production wrap assets require a separate intake.

## Milestone 1: permissioned assets and project intake (implemented locally)

See the [intake guide](INTAKE.md) for the local workflow and supported file formats. The initial implementation uses static GLB files, flat patches, a version-wide named review and a bounded feasibility search. It has been tested with original sample assets. Real team validation is pending.

Add one locally supplied GLB and transparent PNG artwork. Record units, axes, a physical length check, geometry/artwork versions and source permissions. Add designer-defined surface triangles, approved placement transforms, physical dimensions, clear space and protected surfaces. Import sponsor CSV by stable IDs; show ambiguous agreements for human confirmation.

Add versioned camera records with source dimensions, crop rectangles, output dimensions and duration weights. Label each shot manual, fitted or hypothetical. Validate crop bounds and positive dimensions before saving.

Done when a second user can reopen a project, reproduce the baseline and trace each lock or eligibility rule to its source. Conflicting locks and unapproved or invalid fits must block search. The procedural preview remains a separately labeled demo option.

## Milestone 2: authoritative geometric measurements (implemented locally)

The pinned worker and evidence cache are available in [Frame evidence](EVIDENCE.md). Controlled geometry checks and the sample integration exercise the acceptance criteria below.

Move the interactive mask logic into a pinned headless Chromium/Three.js worker. For each approved sponsor–slot–shot combination, render an uncropped reference ink mask, a depth-tested visible ink mask at the final crop and a color preview. Preserve the common pixel grid and fix alpha, color-space and sampling policies.

Persist full/visible pixel counts, visible bounds, facing state, reason codes, image hashes and renderer build. Cache by all geometry, artwork, placement, shot, crop and renderer inputs. Keep failed renders distinct from valid geometric failures.

Done when controlled geometry tests verify full visibility, half occlusion, complete cropping and back-facing failures. Inclusive thresholds must pass at 80% coverage and 27 pixels on a 1080-pixel short output dimension, and fail at 26 pixels. Out-of-view marks remain in the denominator; unresolved render failures block approval. Splitting a sample into two half-duration samples must not change a score.

## Milestone 3: evidence-backed comparison (implemented locally)

The local [comparison view](EVIDENCE.md) uses reviewed inputs, exact scoring and full-layout checks. The original demo garage remains a separate regression example.

Connect measurements to the existing scoring service. Rerender complete baseline and winning layouts under identical versioned inputs. Investigate any mismatch with pairwise cached masks. Provide synchronized baseline/candidate inspection with actual per-shot gains, losses, unchanged failures and uncertain cases.

Done when each score can be traced to image evidence and a run record. Self-comparisons produce zero deltas, incompatible inputs cannot be compared and stale inputs invalidate results. Add tighter/looser crop scenarios alongside channel-mix sensitivity; clearly distinguish these tests.

## Milestone 4: assistant and reviewed exports (implemented locally)

See the [assistant and export guide](ASSISTANT.md). Nine tools share the local project service. The browser supports named decisions, draft history, optional isolated sponsor views and scoped offline HTML reports. Browser tests compare a live stdio call against the same measured layout and verify a partner download in a temporary workspace.

Add a local stdio MCP adapter over the same Python domain service. Start with typed project summary, rule validation, scoring, optimization, comparison and frame-inspection actions. Add job status/cancellation once rendering requires asynchronous jobs. An assistant may propose a scenario but cannot approve its own final export or silently amend a commitment.

Add named human reviews and explicit internal/partner export scopes. Partner exports include only the selected sponsor's authorized results and views. Exclude other sponsors' private fields, local paths and hidden notes; review visible third-party logos. Keep drafts distinguishable from approved deliverables.

Done when the browser and MCP return the same comparison, missing frame evidence returns `EVIDENCE_UNAVAILABLE`, stale inputs return `STALE_INPUT`, and incompatible runs return `SCENARIO_MISMATCH`. Test scoped exports against deliberate private-field fixtures.

## Milestone 5: real-world validation and pilot (local tools implemented, field work pending)

The [study workflow](PILOT.md) supports timed blind sessions, event separation, immutable threshold decisions, held-out diagnostics and meeting records. Browser tests use simulated responses and disposable images. No real-world performance claim follows from those tests.

Use permissioned installed artwork and held-out events to test the geometric proxy. Compare human identification at intended display size against predicted passes, with separate threshold-tuning and validation sets. Report raw counts, false passes, false failures and shot-family disagreements. Treat the specification's recognition targets as proposed gates, not established performance.

Then run an actual design review with a team. Record setup time separately from repeat comparisons, accepted/rejected suggestions and the resulting decision. No pilot access, willingness to pay, measured recall or contractual delivery is established by this demo.

## Next implementation priority

The next milestone needs permissioned photos of an installed design, independent human identification labels and a team design review. Keep threshold tuning separate from held-out evaluation.
