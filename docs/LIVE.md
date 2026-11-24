# Live-session rehearsal

```mermaid
flowchart LR
    Text[Report text] --> Prompt[Numbered passages and catalog]
    Catalog[Field catalog] --> Prompt
    Prompt --> Model[Live model]
    Model --> Fixture[Recorded exchange]
    Fixture --> Check[Validate fields and locate evidence]
    Text --> Check
    Catalog --> Check
    Check --> Output[Extraction JSON]
    Output --> API[Spring REST API]
    API --> Desk[React review desk]
    Desk -->|PATCH| API
    API --> Review[Local reviewer decisions]
```

For a screen share, start the model server before the walkthrough. The local CPU takes several minutes per report. You can demonstrate evidence navigation or a catalog replay while an unseen report is processing.

| Time in a 60-minute session | What to show |
| --- | --- |
| 0–10 min | Open the review desk and follow one value back to its quote. Show a public scoring mistake in NOTES and explain the correction you would make. |
| 10–20 min | Walk through a real fixture, its validated output and a persisted review decision. Start live extraction on the new report. |
| 20–40 min | Change the catalog, replay the existing recordings and use the new control in the browser. Show the different notes for missing and newly invalid fields. |
| 40–55 min | Inspect the new report, replay it offline and verify the evidence offsets. Explain any value that needs a reviewer. |
| 55–60 min | Run a focused test and show the exact commands for reproducing the result. |

## Explain one field in two minutes

1. Open a report, select a field and read its highlighted evidence. Open **Edit** to see the control selected by the field's catalog type. The model's original value stays visible after an edit.
2. In `Prompt.java`, show the system instructions and separately serialized report passages. In `Evidence.java`, show where the original text is split and positions counted in Unicode code points. A model supplies passage IDs. Java assigns the offsets.
3. In `Extraction.java`, follow the loop over the active catalog. It resolves each citation through the same index, checks types and constraints in `Rules.java`, and fills gaps with an explanation. An in-range citation still needs semantic review.
4. Open the matching `fixtures/` and `out/` files. The fixture captures provider I/O. The output is a deterministic projection. Show the source fingerprint check in `Recording.java`.
5. Show the catalog, document list and document detail GET routes in `ReviewApi.java`, then the selected field flowing through `App.tsx`, `Fields.tsx` and `Source.tsx`. The UI slices by code point so characters beyond the BMP have the same offsets in Java and JavaScript. A fourth GET route supplies duplicate candidates for the comparison view.

## Drill 1 · An unseen report

Use a scratch directory for rehearsal. Use the supplied new report verbatim during the session. With PowerShell:

```powershell
New-Item -ItemType Directory -Force .local/live-docs | Out-Null
@'
Subject: New synthetic safety report
Date: 11 June 2026
I am a pharmacist in Cork, Ireland. Patient AB, a 40-year-old man,
started ibuprofen 200 mg by mouth on 8 June 2026. He developed a rash
on 10 June 2026. He takes no other medicines. The rash has resolved.
He was not admitted to hospital.
'@ | Set-Content -Encoding utf8NoBOM .local/live-docs/LIVE01.txt
java -jar target/case-intake.jar --mode=live --docs=.local/live-docs --fixtures=.local/live-fixtures --out=.local/live-out
java -jar target/case-intake.jar --mode=replay --docs=.local/live-docs --fixtures=.local/live-fixtures --out=.local/live-replay
python tools/verify.py --docs .local/live-docs --out .local/live-out --compare .local/live-replay
```

Use PowerShell 7 for `utf8NoBOM`. On other platforms create the same UTF-8 file with an editor. Start the model server or configure a hosted key as described in the README. Review evidence for the reaction, dates and reporter. Compare the two JSON results. Show the new report in a second workspace:

```sh
java -jar target/case-intake.jar --server.port=8081 --intake.docs=.local/live-docs --intake.out=.local/live-out
```

On the rehearsal report above, the local live call returned one case and sixteen extracted fields. The independent verifier checked seventeen verbatim spans and found identical live and replay JSON. Those checks establish reproducibility and exact source positions. They leave the clinical interpretation for the reviewer.

## Drill 2 · Change the catalog

From the repository root, run the cross-platform rehearsal. It builds a **scratch catalog**, adds a coded field and tightens an integer range. Review the diff in the console.

```sh
python tools/catalog_drill.py
java -jar target/case-intake.jar --mode=replay --catalog=.local/drill/catalog.json --out=.local/drill/out
python tools/verify.py --catalog .local/drill/catalog.json --out .local/drill/out
java -jar target/case-intake.jar --server.port=8082 --intake.catalog=.local/drill/catalog.json --intake.out=.local/drill/out
```

Open the second review desk. Find **Follow-up requested** in the Report section, choose **Edit**, and inspect its options. Pick a report whose recorded age exceeds the new maximum. Explain the two different unknown notes. To populate a newly added field from the source, repeat **live** extraction with the new catalog and a fresh fixture directory.

In the rehearsal, D01's recorded age became unknown under the tighter range. The new field was unknown because the original recording contained no proposal for it. Selecting **Yes** and saving created a typed reviewer decision that the document endpoint returned as `"yes"`.

## Questions to rehearse

| Question | Point to demonstrate |
| --- | --- |
| What survives a provider outage? | Already recorded requests, offline replay, committed output and saved reviews. The CLI reports quota failures and resumes from completed documents. |
| What changes with a catalog edit? | Prompt, current validation, fields returned by replay, section/order and edit controls. Show the replay integration test. |
| Does a correct character offset prove the value? | It proves the passage exists. Read it with the reviewer to judge whether it supports the value, patient and time point. |
| Which mistake costs the most? | A high-confidence wrong value costs two points. Unknown can be the correct answer. Compare wrong-high counts to coverage in NOTES. |
| How do edits interact with replay? | Review decisions are separate, atomic local files scoped to the source, extraction and catalog revision. Model outputs remain reproducible. |
