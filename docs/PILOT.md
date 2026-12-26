# Recognition study and team pilot

[Open the local rehearsal](http://127.0.0.1:8000/pilot) · [Import a reviewed project](http://127.0.0.1:8000/intake) · [Team preparation sheet](PILOT-BRIEF.md)

The study compares measured logo visibility with **aided identification** after a fixed exposure. Reviewers see the list of sponsor names only after each image disappears. Repeated exposure can familiarize them with the list. This protocol cannot establish unaided recall, advertising value, contractual delivery or how a different uninstalled layout would perform.

## Rehearse once

Use the fictional Formula 01 results to check the workflow. If a new checkout has no measured example, open [Frame evidence](http://127.0.0.1:8000/intake?example=1) and choose **Measure frames**. In the pilot workspace choose **Start rehearsal**. The three hypothetical views cover one tuning and two held-out examples. Rehearsals stay labeled throughout, including in downloaded reports. Keep their results out of field findings.

## Prepare a field study

1. Obtain permission for a single known installation and the photographs. Agree on who can see them and when copies should be removed. Record a short permission reference. Keep contracts and private terms out of photo names and study records.
2. Use the [intake guide](INTAKE.md) to prepare the measured car, artwork, physical dimensions and baseline placements. Record a **manual** or **fitted** camera for each image. Verify alignment visually against each published crop before labeling. Hypothetical cameras cannot enter a field study.
3. Plan roughly 60 held-out images plus a separate tuning set. Vary viewpoint, distance, lighting, logo shape and crop. Group related frames from a burst, clip or event under one event ID. Keep every event wholly in one set. Avoid near-duplicates and preselect the sets before viewing human responses.
4. In **Frame evidence**, complete a measurement and open **Recognition pilot**. The study always uses the original crop of layout 0, even when you were inspecting a proposed layout. Each study captures the measured baseline for one version. The weights used in optimization do not weight recognition labels.
5. Choose **Download shot CSV**. Keep the header and remove unused rows. Use IDs made of letters, digits, periods, underscores or hyphens. Use a unique shot ID for each output photograph. Here is a format example with illustrative IDs.

```csv
shot,event,family,phase,width
side,weekend-01,side-on,tuning,480
approach,weekend-02,front-three-quarter,held,270
wing,weekend-02,rear,held,480
```

`width` is the intended display width in CSS pixels. The matching files would be `side.jpg`, `approach.png` and `wing.jpg`. Each JPEG or PNG must have the exact pixel dimensions of the measured output crop. The browser prepares a display-sized PNG, retaining the aspect ratio. Only those prepared study images go to the local pilot service. Use 80–2560 pixels of width, no wider than the output. Height is limited to 2560 pixels. The service accepts 2–300 images per study within a 128 MiB encoded request and 8 MiB per prepared image.

Select the completed CSV and all photos together. Confirm the actual baseline and rights, choose the exposure time and create the study. The app checks IDs, event separation and exact repeated images. The facilitator verifies provenance, near-duplicates, image quality, permission and physical alignment.

## Conduct the blind rounds

- Use three different reviewers and one supervised computer. Set the browser to 100% zoom and use the intended display. Keep the moderator dashboard, predictions and other participants' responses out of sight. Assign each person one numbered link. These links open on this computer only. Record the assignment privately.
- Give everyone the same instructions. “Look at the image until it disappears. For each mark, choose whether you identified it. Use Unsure if you would have to guess. Please answer independently.”
- Each link gets an independently shuffled order within each round. Reviewers start each exposure when ready. The app checks the viewport size, aborts interrupted exposures and accepts a single complete response per link and image. Avoid refresh during exposure. Record deviations such as repeat viewing, interruptions or a different monitor.
- Select **Refresh** on the dashboard after all three finish tuning. Inspect the cases, try alternate coverage or edge cutoffs on tuning examples only, and record the decision owner and rationale. The initial cutoffs are 80% ink and 2.5% short edge. **Lock thresholds** freezes the study cutoffs and opens the held-out round. The production scoring service is unchanged.
- Reopen each person's original link. Refresh the dashboard after all three finish. If the results suggest a new cutoff, test it on a new study with fresh held-out events. Retain the first report.

This is a supervised, trusted local workflow. The numbered links do not authenticate reviewers. A page reload can repeat an unanswered image. Browser timing is approximate and cannot certify actual display hardware or attention. Each completed case includes the intended display size and browser-reported durations. Use a supervised session and discard compromised runs.

## Interpret the report

Each observation is one sponsor in one image. Each has three responses. At least two “Identified” responses establish a positive label and at least two “Didn’t identify” responses establish a negative label. All other combinations are unresolved and excluded from the two rates. Split votes include every non-unanimous combination, including those with a clear majority.

| Human label | Geometry passes | Geometry fails |
| --- | --- | --- |
| Majority identified | True pass | False failure |
| Majority did not identify | False pass | True failure |

Precision divides true passes by all resolved predicted passes. Recall divides true passes by all majority-identified marks. A missing denominator displays a dash. Read the raw counts alongside the rates. Several marks within one image or multiple shots from one event are correlated.

The proposed gates are **80% precision** and **70% recall**. They are hypotheses. With small samples, many unresolved cases, strong disagreement or poor camera alignment, keep side-by-side evidence and withhold automated placement advice. Inspect each disagreement and classify its likely cause. Use the photo and baseline together to separate alignment, threshold, artwork or surface effects. Preserve uncertain cases.

## Review a real decision

Use the [team preparation sheet](PILOT-BRIEF.md) to select two comparable decisions. In **Design review**, enter the normal review time, initial setup and repeat comparison separately in minutes. Log each accepted or rejected suggestion and its reason, hard-rule violations, the decision and any follow-up. Retaining the baseline is a valid decision. Use “Unknown” if there is no evidence of buying interest. Keep any procurement discussion separate from measured recognition.

Choose **Internal report** to download the study as JSON. It includes the permission reference, meeting notes, diagnosis, vote counts, measured values, cutoffs and local image references. Reviewer links and image bytes are omitted. Treat the file as internal. Export only after refreshing. Use **Study record and removal** to remove that study and its local image copies, responses and meeting records. Original project evidence, original photo files, downloads and backups have separate lifecycles.
