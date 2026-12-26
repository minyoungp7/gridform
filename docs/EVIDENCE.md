# Measured visibility

Open the [measured example](http://127.0.0.1:8000/intake?example=1) or use **Frame evidence** on a saved intake version. The built-in example reads only the repository fixture. It has no reviewer and cannot contain uploaded assets. Custom projects require a saved review matching the input fingerprint.

![Side-by-side measurement review](evidence.png)

## First comparison

1. Set the percentage of importance assigned to vertical video. Photo weight is the balance. Choose **Measure frames**. Keep the local service running. The browser can be closed and reopened while the job runs. One job runs at a time.
2. Check the recommendation and select a layout. The example opens the rejected swap to show the trade-off. Choose **Aster** and **approach** to see the sidepod and nose at the same instant. Click an image to inspect its original resolution. The white outline in the viewer locates the visible pixels.
3. Switch to **Visible mask** for the cropped output and **Full ink** for the complete projected mark. The latter uses a padded tile. Its top-left origin may be negative or outside the output. Each image has a SHA-256 identifier. The run record links the images, placements, cameras and versions to the measured scores.
4. Choose a shot chip to inspect a gain, loss, retained pass or repeated failure. An asterisk flags cases within two percentage points of the coverage threshold or one pixel of the size threshold. This heuristic flags borderline results for inspection and does not alter the verdict.
5. Switch between the original, tighter and looser crop. The test changes crop width and height by up to 10% around the same center, rounded to pixels and limited by the source edges. Output resolution stays fixed. The other sensitivity table changes only channel weights on the original crop.
6. Use **Run record** to download the internal JSON measurement record. Image values are local content hashes. Fetch the original PNG at `/api/images/{hash}` on the same server. Preserve the SQLite database for access to the actual pixels. Reports are internal drafts.

## What the example measures

The fictional Formula 01 pack contains one second of vertical video and two equally weighted photos. At 60% video weight, Aster on the sidepod retains 855 of 1,829 pixels in the approach crop. On the nose it keeps 864 of 864. Moving Aster costs one photo pass and gains a second of video. Pico makes the opposite trade. Swapping the two would improve the priority-weighted score from 36.67 to 43.33 but costs Pico 40 points. The approved test limit is five, so the baseline stays. Vale remains on the wing. These results describe three hypothetical shots. They do not establish human recognition or real campaign performance.

## Reproducibility and limits

- Chromium headless shell 159.0.8154.6, Playwright Core 1.65.2, Three.js 0.183.2 and SwiftShader render locally. The worker runs offline. Install with `pnpm renderer:install` after installing packages. Regenerate the example with `python3 -m scripts.measure_example`.
- Car geometry, poses, lights and camera setup are shared with intake. Logo planes are offset outward by 0.25 mm. Mask sampling uses nearest texels, alpha ≥128/255, a single sample, no blending, no tone mapping or color conversion. The projection extends at the output pixel pitch. Vehicle depth and other assembled marks occlude the visible pass. Visible bounds are inclusive, in the output's top-left pixel coordinates.
- Front-facing ink must retain at least 80%. Its shorter visible edge must occupy at least 2.5% of the output's short edge. Completely hidden and back-facing frames count as failures. Milliseconds weight video and each photo has unit weight. Exact rational arithmetic precedes rounding for display. Priority determines the team mean. The solver applies each sponsor's loss limit, then maximizes team score, breaks ties by fewer moves and finally by the zone tuple in CSV order.
- Isolated measurements cover every eligible pair. Assembled renders cover the baseline and every winning layout across tests. Two-layout projects also get an assembled rejected alternative. The selector lists fully verified layouts. All scored layouts have individual masks and checks in the lower panels.
- The renderer reuses matching project, placement, shot, crop, build and pass inputs. Each PNG is stored by content hash in the local SQLite database. Missing or corrupt cached images trigger a new render on the next measurement. An image mismatch between solo and assembled masks blocks a recommendation. Check decal intersections or conflicting zones, correct inputs and save a new version.
- Render errors retry once, then block results. Shots intersecting the camera clipping planes, tiles or outputs over 8 megapixels or 8192 pixels on either edge, projects above 2,000 original placement-shot checks and truncated layout searches are unsupported. Historical runs remain associated with their saved inputs. Changed versions need a fresh run.
- The loopback API accepts `POST /api/evidence` with version, fingerprint and integer share. Poll `GET /api/evidence/{id}`. List runs at `GET /api/evidence/history/{version}`. The optional `POST /api/evidence/compare` accepts left and right run IDs and rejects mismatched versions, shot packs, renderers, metrics, solver builds, rules or shares.
