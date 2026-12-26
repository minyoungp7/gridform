# Initial implementation decisions

Recorded 2026-12-26. These decisions scope the starting prototype and can be revisited as permissioned assets and measured evidence become available.

## 1. Start locally

The project runs in the browser with a loopback Python service. Source assets and run metadata stay local. The prototype does not require an AI service, account, cloud deployment or external publishing. The service is a development application, not an authenticated multi-user hosting service.

## 2. Keep scoring in Python

The browser sends scenario inputs to one domain implementation. It does not maintain a second optimizer in JavaScript. A future MCP adapter should call that same implementation. This keeps the manual workflow useful without an AI host and prevents scoring differences across interfaces.

## 3. Use exact arithmetic and enumeration for the fixture

There are three sponsors and four slots, so exhaustive search is sufficient. Fraction arithmetic preserves the exact tie at vertical share `9/26`; rounding happens only for display. Ranking is highest priority-weighted score, then fewest moves from baseline, then lexicographically smallest zone tuple in fixed sponsor order.

The fixture uses priorities Aster 3, Pico 2 and Vale 1. Priority is an explicit modeling choice, not a cash contribution. Vale is locked to W. Each sponsor occupies exactly one eligible slot, and a slot accepts at most one sponsor. The baseline is Aster L, Pico N, Vale W.

## 4. Define protections in points

The loss limit applies to each sponsor's blended score relative to that sponsor's baseline under the same channel mix. The default is five points. It does not promise zero lost video seconds or zero lost photos. An Aster photo floor is an additional hard constraint, not something a better blended score can cancel.

The model normalizes each channel separately: 20 equally weighted one-second vertical samples and 10 equally weighted photographs in this fixture. A 60% vertical share means importance assigned to the channel, not the proportion of all observations collected. Freezing placements restricts layout search; it does not yet optimize a new shot schedule.

## 5. Separate preview geometry from score evidence

The car is original procedural geometry built to demonstrate composition and placement. It is not a scanned or production-qualified vehicle. Its visible sponsor marks are illustrative; no real sponsor agreement, brand approval or physical fit is implied.

The optimizer consumes synthetic aggregate counts from the specification. It does not consume pixels from the interactive viewport. Report remaining ink only for the current preview. Never identify a specific failed second or claim a preview frame proves a fixture result.

Both panels use the same camera state. The portrait panel represents the centered 9:16 crop of the full 16:9 source projection. When motion stops, the viewer renders a reference wordmark and a depth-tested pass on a common portrait pixel grid. The reference extends outside the crop. Both passes use a 0.5 alpha threshold, no antialiasing or blending, and the same projection. The local service classifies the pixel counts at 1080 × 1920. These checks exercise the interactive geometry. Reproducible run evidence still requires a pinned worker, approved inputs and a versioned shot pack.

## 6. Save drafts, preserve provenance

Each optimization creates a new immutable run instead of overwriting a prior result. Persist the scenario and its result together. Runs are draft synthetic comparisons, not signed design approvals. Changing inputs requires a new run, and a prior result must not appear to apply to newly edited inputs.

Use local SQLite for run metadata initially. A later evidence store needs content-addressed assets plus complete car, artwork, rule-set, shot-pack, metric and renderer versions. An internal draft report does not substitute for the named-reviewer and partner-scoping workflow.

## 7. Fail explicitly when evidence is absent

An infeasible scenario returns no candidate and explains the blocking rules. Invalid input must not be silently clamped into a different request. Missing frame evidence returns `EVIDENCE_UNAVAILABLE`; aggregate counts cannot be expanded into invented per-frame labels.

For the future renderer, occluded, cropped or back-facing marks are valid failures and remain in the denominator. Missing/corrupt render data is an error. Retrying or explicitly omitting the same view from every alternative is a separate workflow; silently dropping failures is never a scoring policy.

## 8. Defer features that need real inputs

Update after milestone 1 — [Local intake](INTAKE.md) now supports GLB and PNG imports, CSV editing, checked planar fits and reviewed version snapshots. The remaining items below describe the original plan.

GLB/PNG intake, CSV editing, approved patch fitting, authoritative masks, per-frame comparisons, shot scheduling, MCP integration, final approvals and partner previews belong to later milestones. A browser preview and an exact optimizer are useful foundations, but they do not demonstrate geometric prediction accuracy, human logo recognition, audience exposure, cash value or contractual fulfillment.

See [the roadmap](ROADMAP.md) for acceptance criteria that unlock those claims.
