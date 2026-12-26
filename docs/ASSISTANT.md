# Local assistant and export review

## Review a report

Open the [measured example with review expanded](http://127.0.0.1:8000/intake?example=1&review=1). In a saved project, choose **Frame evidence**, finish a measurement, choose the layout and crop, then expand **Review export**.

1. Choose **Internal team** for all scores and placements, or **One partner** for one sponsor's points and passing counts. The default is scores only. Optionally select a shot for two images. The internal report uses assembled images. The partner report uses the isolated renders for that one mark, which were checked against the assembled masks.
2. Choose **Preview draft**. Check both sides and the actual audience. Even isolated renders can show marks already present on the car. Verify rights for any visible third-party artwork. If in doubt, use scores only or reject the draft.
3. Enter a reviewer name. The optional note stays in the local history. Reject the draft, or confirm the scope and permissions and choose **Approve export**. A layout excluded by a loss limit can only be previewed or rejected. Approval concerns this report only. It cannot change a commitment or authorize a real installation.
4. Use **Download approved report** in the history for this run, layout and crop. The standalone HTML file includes its own images and can be printed offline. Drafts carry a watermark. The report contains no reviewer name, private notes, source paths or contract text. The approved file shows the UTC review date. No messages or files are sent.

Each decision is final for one draft. Changing audience, shot or sponsor requires a new preview. The server hashes the draft and scope and rechecks the inputs, renderer, image bytes and report on approval and download. Changed content requires fresh review. Keep the internal JSON project bundle and run records private.

## Connect a stdio host

Start the [local app](../README.md) and leave it running. Launch the following command from the repository root as a stdio MCP server. The process reads one JSON-RPC message per line. It uses the local server's database and worker through a fixed loopback endpoint.

```sh
python3 -m services.project.mcp --port 8000 --project-version formula-example
```

An example host configuration for an existing checkout follows. Adapt the working directory to your checkout if necessary.

```json
{
  "mcpServers": {
    "gridform": {
      "command": "python3",
      "cwd": "/Users/minyoungpark/Documents/ChatGPT/Livery-Replay",
      "args": ["-m", "services.project.mcp", "--project-version", "formula-example"]
    }
  }
}
```

The default is the fictional example. To connect a reviewed project, authorize one version at launch using the full **Project version** ID under **Run record**. Review what your host can receive before doing this. The adapter exposes stable IDs, priorities, loss limits, eligible and locked slots, measured scores, shot changes and local image links. A remote host can process the returned text. The adapter never reads arbitrary files, uploads assets, publishes results or records an approval. It cannot switch projects through tool arguments.

## Try the tools

| Tool | Example arguments | Result |
| --- | --- | --- |
| `project_summary` | `{"project_version":"formula-example"}` | Approved placement rules, pack and scenario IDs |
| `validate_rules` | `{"project_version":"formula-example","draft_rules":[{"sponsor_id":"Aster","locked_zone":"W"}]}` | Conflicts and changes that require confirmation. No edits persist. |
| `score_layout` | `{"scenario_id":"formula-example","layout_id":0}` | Job or cached score with coverage and assembled verification flag |
| `optimize_layout` | `{"scenario_id":"formula-example","baseline_id":0,"time_limit_s":60}` | Job or winner with moves, deltas and rejected options |
| `get_job` | `{"job_id":"RUN"}` | Stage, progress and cache hits |
| `cancel_job` | `{"job_id":"RUN"}` | Requests cooperative cancellation. Saved frames can be reused. |
| `compare_layouts` | `{"base_run_id":"RUN","candidate_run_id":"RUN","layout_id":1,"crop":"original"}` | Matched shots by sponsor, channel and change, sensitivity and comparison ID |
| `inspect_frame` | `{"comparison_id":"PAIR","shot_id":"approach","sponsor_id":"Aster"}` | Paired measurements, causes and loopback preview links |
| `export_preview` | `{"comparison_id":"PAIR","audience":"partner","sponsor_id":"Aster","shot_id":"approach"}` | Watermarked local draft link. Reopen **Review export** in the matching comparison to review it. |

Use the returned run ID for `RUN` and comparison ID for `PAIR`. On custom projects the user first chooses the video weight and starts measurement in the browser. Each run ID also identifies the saved scenario. Only the fictional example has a predefined 60% video scenario. A cancelled or interrupted scenario can start a replacement job. An existing job keeps its original time budget. Cancellation and new-job time limits take effect at progress checkpoints. After completion, repeat the scoring or optimization call for results.

Index 0 is the baseline. A comparison always starts with the first run's baseline. Omit the candidate index for the recommendation. Other crops are `tighter` and `looser`. Only assembled layouts can be inspected and exported. An internal preview uses `"audience":"internal"` and omits the sponsor. Omit the shot for scores only.

Missing or incomplete frames, unknown runs and the separate synthetic garage yield `EVIDENCE_UNAVAILABLE`. Changed build or reviewed input yields `STALE_INPUT`. Incompatible weights and mismatched evidence yield `SCENARIO_MISMATCH`. Cross-project run IDs are hidden.

## Local trust and retention

Use this prototype on a trusted, single-user computer. The viewer records a typed reviewer name and an explicit confirmation. It does not authenticate identity or provide a digital signature. Anyone with local service or database access can access the workspace. Keep the server on loopback. Downloaded files can be copied and edited outside the app.

Project snapshots, image caches, drafts and decisions share the local SQLite database. For independent retention, use a separate database per engagement with the server's `--database` option. To retire a workspace, close its server, then remove the designated database and its SQLite sidecars after confirming what must be kept. Separately account for original files, backups, host transcripts and downloaded reports. Deleting a shared database removes every project it contains.
