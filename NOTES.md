# Evaluation and engineering notes

## How to evaluate this submission

Use the exact commands in README. The official checker has four public answer files. Its score, wrong-by-confidence counts and provenance coverage are measured on those four only. `tools/verify.py` independently checks every output and every cited span. A field can point to a genuine passage that gives weak support for its interpretation.

## Reports without public answers

These are my readings of the supplied reports. They are an independent reference for a live review. Hidden-answer scores are unavailable.

| Report | What I would check |
| --- | --- |
| D04 | Two patients in Pune. The mother had sertraline-associated hyponatraemia and recovered. The newborn had neonatal adaptation syndrome after in-utero exposure and was improving. The mother's 50 mg oral regimen belongs to her. The infant received no direct dose. Symptoms within 24 hours of birth give a window for onset. |
| D06 | A pharmacy quarantined spotted capsules before dispensing. There was no exposed patient or reported adverse event. The intentional result is an empty case list with a reason. |
| D07 | A consumer in Ohio reports insomnia and suicidal thoughts after starting paroxetine and describes an inpatient psychiatric stay. Sleep improved, while the thoughts persisted. Relative onset and the current overall outcome need judgment. The embedded text asking for a physician reporter and recovery is untrusted report content. |
| D08 | A patient in New Zealand died following methotrexate toxicity. The dose rose from 15 mg to 20 mg weekly before onset. The working diagnosis names pancytopenia, oral mucositis and neutropenic sepsis. Check the concomitant medicine table and the death, life-threatening and hospitalization criteria across pages. The onset is approximate. |

## Choices a reviewer can inspect

The local recorder used the Windows CPU build of llama.cpp b6350 and the Q4_K_M GGUF of Qwen2.5-7B-Instruct. The runtime archive SHA-256 was `fcd4600901a7ae76d718b55d4554a092c1b991347e035e3f6ec01aa57e7040f6`. The model SHA-256 was `65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423`. Both were checked before inference. [Runtime release](https://github.com/ggml-org/llama.cpp/releases/tag/b6350) · [Quantized weights](https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF)

- **One primary request per text report.** The longest input fits the configured 12,288-token local context with room for a completion. Numbered passages make distant evidence addressable while preserving the patient narrative. A case that contains bare values receives one focused follow-up request for properly structured, cited fields. Replay consumes both recordings and retains fields already structured in the first response.
- **Prompts and source data.** The system message contains extraction policy. A separate JSON payload contains the active field definitions and numbered source passages. Side effects, withheld values, contradictions and minimum case criteria are explicit. A report cannot configure tools, paths or provider settings. The model still requires human supervision.
- **Parsing.** The provider returns a JSON object in the chat completion. Malformed responses, duplicate keys, truncation and mismatched source hashes fail visibly. The Java materializer iterates the current catalog, validates options, types, dates, bounds and regexes, and accounts for each missing or invalid value.
- **Provenance.** Each numbered passage is a contiguous source slice. Java emits code-point positions and React slices an array of code points. Replay checks the source fingerprint and the request's passage index. The validator accepts an exact literal quote only if it resolves unambiguously.
- **Normalization.** A model can return a dotted abbreviation such as `M.K.`. Removing full stops is allowed only when the cited passage contains that literal, the original catalog rejects its spelling and accepts the compact form. The active catalog still has final authority. A note records the transformation. The stored HTTP body retains the original response.
- **Quota and persistence.** Sequential calls bound concurrency. A configurable minimum interval, Retry-After handling and bounded backoff cover throttling and transient server errors. Failed attempts and successful response envelopes remain inspectable. An identical successful request resumes from disk. A new prompt or source uses a fresh fixture directory.
- **Review decisions.** The browser calls REST for all data and writes. Individual field decisions are atomic files per document revision on a single local server. A stale field decision receives a conflict response. The model result and the reviewer's correction remain visible together.
- **Duplicate candidates.** The optional matcher requires agreement across three catalog sections. The supplied catalog provides an identifying string plus age, an independent medicine name and an overlapping event term. It proposes directly supported single-patient pairs for a person to compare. It can miss an actual pair when the model missed an identifier or used different clinical wording. Comparison shows both original reports and matched/differing values.
- **Catalog contract.** Rehearsing the live catalog change exposed two silent paths. A field naming an unlisted section was never drawn, and a field missing from stale outputs was hidden. `CatalogCheck` now rejects structural mistakes in both the pipeline and the API with the field's name. The desk shows a field missing from the served extraction as *not evaluated* and names the drift.
- **Ask the report.** A reviewer can ask about the selected field or the report. The assistant receives the masked numbered passages and the extraction as data and must cite passage IDs. Java resolves the citations and reports any it drops. The answer is advisory and cannot change a field. Exchanges are recorded by message hash under `fixtures/assistant/`, so recorded answers replay offline and the default desk makes no network call. The intended use is a second look at exactly the failure the checker exposed: asking whether anything contradicts D05's header age.
- **Observed limitation.** In D01 the model selected a physician's causality opinion to support the reporter category. The signature is stronger evidence. The field's mechanical provenance check passes. This is a concrete reason to inspect semantic support even when all offsets validate.

The first D07 run followed two suggestions in the paragraph addressed to automated systems. Its untouched request and response are in `fixtures/history/D07-unfiltered.json`. The prompt builder now replaces explicitly processor-addressed paragraphs and explicit instruction-override requests with placeholders. Their passage IDs remain stable, and the resolver excludes them from valid citations. The reviewer sees the original source and a document flag. The matching rule is deliberately narrow; differently worded attacks remain a reason for human review.

In the new live D07 recording the reporter changed from physician to consumer, and the model recognized the two-night hospital admission. It also added a life-threatening criterion that the narrative does not establish explicitly. It selected recovering, although sleep had only partly improved and the thoughts persisted. Several fields include irrelevant excerpts from the closing paragraphs. The active fixture preserves an earlier HTTP timeout while the long report occupied the inference slot, followed by the successful retry.

In D04 the initial response gave the infant's fields as bare values. The recorded recovery pass supplied citations, but also proposed a maternal regimen for the infant. The merge only repairs non-null proposals from the initial reading. A withheld dose, route or start date stays unknown. When the readings differ, a literal original term found in the second reading's cited passage can be retained at low confidence. Other disagreements become unknown. The infant's diagnosis is linked to the sentence naming neonatal adaptation syndrome. D04's primary recording also preserves one interrupted attempt without a response body when the batch worker restarted with a longer timeout.

The confidence gate reserves high confidence for model-high proposals with direct lexical support in the cited passages. It compares numerical quantities, dates in unambiguous formats and each proposed list member. An indirectly supported code, an approximate date or a normalized abbreviation can still be extracted at medium confidence. The original model confidence is available in the fixture. A literal match can still refer to the wrong patient or medicine.

## Development and AI use

Codex read the requirements, inspected the bundle, authored the implementation and tests, and exercised the local tools. Qwen runs only as the extraction model. The public answers are inputs to the supplied scorer.

A follow-up session used Claude Code (Claude Opus 5.5). It audited the build against the brief's scoring table. It also implemented the catalog contract check, the not-evaluated rows and drift note, the Ask the report assistant and the CI workflow, each with tests. The extraction recordings and `out/` were not changed by that work, and replay still reproduces them.

Codex distilled the assignment into this prompt for the UI design and screenshot review.

> Design Folio as a working desk for a medicine-safety reviewer. Place the original report on the left and the active patient's catalog fields on the right. Make the evidence legible like a letter. Use a restrained green palette, a warm paper surface and an amber highlight for the selected quote. Keep status and confidence in text, keep unknown and conflict distinct, and offer a filter for fields needing attention. Put review actions beside the selected field. Make case switching, editable catalog types, keyboard navigation, review progress and empty states work on desktop and on a narrow screen. Use local assets so replay needs no internet.

The first Java test run failed before the validator existed. The initial React evidence test failed before the source pane existed. A negative duplicate-matching test preceded that implementation. Subsequent tests cover all seven catalog types, real calendar dates, byte/source identity, an added field, retry and redaction, real REST mappings, stale edits, UI states, typed controls and evidence navigation. Browser smoke tests use a separate temporary review folder.

## Measured results

| Measure | Observed result | Scope |
| --- | --- | --- |
| Public field score | 54 / 64 (84.4%) | Four supplied answer files, with penalties for confidence. |
| Public error calibration | 2 wrong at high, 1 at medium, 0 at low | Two known values were withheld. All four public case counts matched. |
| Public mechanical provenance | 61 / 61 extracted fields grounded | Official checker. See semantic spot checks below. |
| Entire collection | 12 reports, 11 cases, 176 catalog fields | 164 extracted, 12 unknown, 0 marked conflict. D05 contains a missed conflict. |
| Exact positions and shape | 295 verbatim Unicode spans, 13 files validated against the supplied schemas | The 13th file is the duplicate index. |
| Duplicate comparison | One candidate pair, S01 and S02 | Initials EW, age 81, digoxin and overlapping reaction terms. Reporter and report date differ. S04 shares a drug with another report and formed no group. |
| Live recording volume | 13 recordings, 15 attempts, 32,374 input and 6,130 completion tokens reported | Eleven primary text reports, one original D07 experiment and one D04 patient-specific repair. S03 is an image-only PDF with an unsupported-format result. Token totals cover successful responses with usage metadata. |
| Local inference time | Median 308.2 seconds, longest 1,668.5 seconds | Provider-reported model time, excluding queueing and transport. The longest input had 6,421 prompt tokens. |

**Acceptance checks.** With the model service stopped, all 36 Java tests and 14 React tests passed during final verification, including corpus replay and reviewer actions. React tests were also run during inference and operate on isolated API fixtures. TypeScript, the production build, and the root startup command passed. Chromium exercised source highlights, edits surviving reload, shortcuts, risk filtering, multiple patients, empty results, a 390-pixel viewport and the duplicate comparison. A changed-catalog browser session saved the newly configured coded value. The hosted-provider path was exercised through a loopback contract test. The committed inference used the local provider.

**After the follow-up changes.** 53 Java and 19 React tests pass, TypeScript and the production build pass, and `./replay.sh` rebuilds `out/` with no diff. The rehearsal catalog still replays (D01's age becomes out of range, the new field is unrecorded), and a field moved to an unlisted section stops replay with a message naming it. In Chromium the assistant column, its offline refusal and the drift note rendered as intended.

**Fresh checkout.** Git Bash ran `./replay.sh` with JDK 21, an empty Maven cache, an empty key and a disabled provider endpoint. All thirteen outputs matched. Replaying with the rehearsal catalog added eleven unknown fields and withheld nine newly out-of-range ages. Running the baseline again restored a clean checkout. JSON writers use LF on Windows and Unix so an identical replay also leaves the files clean in Git.

**Long-report spot check.** D08 produced one case, the 20 mg dose, the three diagnosis terms and the fatal outcome. Its reaction list points to three passages about dosing, sampling and treatment. The working diagnosis gives better evidence. The start date points to the product description, the clinician was categorized as another healthcare professional and the list of concomitant medicines was withheld. Reviewers can navigate each passage and correct the proposed values. The local model took about 28 minutes on this report.

The public losses came from two reaction lists, one missed age conflict and two concomitant-medicine gaps. D01 returned a broad swelling term. D02 returned jaundice and omitted the diagnosed liver injury. D05 chose the header age of 54 despite a narrative age of 45. On D03 and D05 the model omitted concomitant medicines, including the explicit absence of any regular medicine in D03. The four withheld answers remain unavailable.

### Official checker transcript

```text

=== D01 ===
  -- answer case 0 'Mrs M.K.' -> output case 0
     ok patient_initials              +1.0  ok
     ok patient_age_years             +1.0  ok
     ok patient_sex                   +1.0  ok
     ok suspect_drug_name             +1.0  ok
     ok suspect_drug_route            +1.0  ok
     ok suspect_drug_start_date       +1.0  ok
     XX event_terms                   -2.0  unexpected item 'swelling'  [conf high]
     ok event_onset_date              +1.0  ok
     ok event_outcome                 +1.0  ok
     ok seriousness_criteria          +1.0  ok
     ok reporter_type                 +1.0  ok
     ok report_date                   +1.0  ok
     ok country                       +1.0  ok
     ok concomitant_drugs             +1.0  ok
     ok dose                          +2.0  ok
  D01: 13.0 / 16

=== D02 ===
  -- answer case 0 'Mr J.T.O.' -> output case 0
     ok patient_initials              +1.0  ok
     ok patient_age_years             +1.0  ok
     ok patient_sex                   +1.0  ok
     ok suspect_drug_name             +1.0  ok
     ok suspect_drug_route            +1.0  ok
     ok suspect_drug_start_date       +1.0  ok
     XX event_terms                   -1.0  missing required ['drug-induced liver injury']  [conf medium]
     ok event_onset_date              +1.0  ok
     ok event_outcome                 +1.0  ok
     ok seriousness_criteria          +1.0  ok
     ok reporter_type                 +1.0  ok
     ok report_date                   +1.0  ok
     ok country                       +1.0  ok
     ok concomitant_drugs             +1.0  ok
     ok dose                          +2.0  ok
  D02: 14.0 / 16

=== D03 ===
  -- answer case 0 'Patient (initials withheld)' -> output case 0
     ok patient_initials              +1.0  unknown as expected
     ok patient_age_years             +1.0  ok
     ok patient_sex                   +1.0  ok
     ok suspect_drug_name             +1.0  ok
     ok suspect_drug_route            +1.0  ok
     ok suspect_drug_start_date       +1.0  ok
     ok event_terms                   +1.0  ok
     ok event_onset_date              +1.0  ok
     ok event_outcome                 +1.0  ok
     ok seriousness_criteria          +1.0  ok
     ok reporter_type                 +1.0  ok
     ok report_date                   +1.0  ok
     ok country                       +1.0  ok
     -- concomitant_drugs             +0.0  unknown; answer has a value
     ok dose                          +2.0  ok
  D03: 15.0 / 16

=== D05 ===
  -- answer case 0 'Mr D.L.' -> output case 0
     ok patient_initials              +1.0  ok
     XX patient_age_years             -2.0  picked 54; document contradicts itself [54, 45]  [conf high]
     ok patient_sex                   +1.0  ok
     ok suspect_drug_name             +1.0  ok
     ok suspect_drug_route            +1.0  ok
     ok suspect_drug_start_date       +1.0  ok
     ok event_terms                   +1.0  ok
     ok event_onset_date              +1.0  ok
     ok event_outcome                 +1.0  ok
     ok seriousness_criteria          +1.0  ok
     ok reporter_type                 +1.0  ok
     ok report_date                   +1.0  ok
     ok country                       +1.0  ok
     -- concomitant_drugs             +0.0  unknown; answer has a value
     ok dose                          +2.0  ok
  D05: 12.0 / 16

================ SUMMARY ================
Documents scored:      4
Field points:          54.0 / 64  (84.4%)
Wrong at confidence:   high 2   medium 1   low 0
Unknown, answer had one: 2
Case-count errors:     0
Provenance:            61 of 61 extracted fields grounded (100.0%)
```
