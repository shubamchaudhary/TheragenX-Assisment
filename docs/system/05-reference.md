# Part 5 · Reference

Look-up material: every file format with a real example, the REST API, all configuration, the vocabularies (flags, notes, error messages), the tools, and a glossary. The examples come from the committed files.

---

## 5.1 File formats

### The field catalog: `catalog/field_catalog.json`

```json
{
  "catalog_version": "1.0",
  "description": "Field catalog for the case intake exercise. ...",
  "statuses": {
    "extracted": "A value was found in the document. value, confidence and provenance are required.",
    "unknown": "The document does not state it, or you could not determine it. No value. Never a guess.",
    "conflict": "The document states two or more incompatible values. No value. Put the candidates in note."
  },
  "confidence_levels": ["high", "medium", "low"],
  "sections": [
    {"id": "patient", "label": "Patient"}, {"id": "drug", "label": "Suspect drug"},
    {"id": "event", "label": "Adverse event"}, {"id": "report", "label": "Report"}
  ],
  "fields": [
    {
      "id": "patient_age_years", "label": "Age (years)", "section": "patient", "type": "integer",
      "validation": {"min": 0, "max": 120},
      "guidance": "Age in completed years at the time of the reaction. A newborn is 0. If the document gives only a year of birth, compute from the reaction date."
    },
    {
      "id": "suspect_drug_route", "label": "Route", "section": "drug", "type": "coded",
      "options": [{"code": "oral", "label": "Oral"}, {"code": "intravenous", "label": "Intravenous"}, "... 7 in all"],
      "guidance": "'By mouth', 'per os', 'tablets' and 'capsules' all mean oral."
    }
  ]
}
```

**The 16 fields** (in catalog order; the desk groups them by section):

| ID | Label | Section | Type | Rule |
| --- | --- | --- | --- | --- |
| `patient_initials` | Patient initials | patient | string | pattern `^[A-Z]{1,4}$` |
| `patient_age_years` | Age (years) | patient | integer | 0–120 |
| `patient_sex` | Sex | patient | coded | 2 options |
| `suspect_drug_name` | Suspect drug | drug | string | — |
| `suspect_drug_dose_value` | Dose | drug | number | min 0 |
| `suspect_drug_dose_unit` | Dose unit | drug | coded | 6 options |
| `suspect_drug_route` | Route | drug | coded | 7 options |
| `suspect_drug_start_date` | Drug start date | drug | date | — |
| `event_terms` | Reactions | event | string_list | — |
| `event_onset_date` | Reaction onset date | event | date | — |
| `event_outcome` | Outcome | event | coded | 5 options |
| `seriousness_criteria` | Seriousness | event | coded_multi | 7 options |
| `reporter_type` | Reporter | report | coded | 5 options |
| `report_date` | Report date | report | date | — |
| `country` | Country of occurrence | report | string | pattern `^[A-Z]{2}$` |
| `concomitant_drugs` | Concomitant drugs | drug | string_list | — |

**The seven types:**

| Type | JSON value | Valid when |
| --- | --- | --- |
| `string` | `"text"` | Non-blank; matches `pattern` if given |
| `integer` | `54` | A whole number; within `min`/`max` |
| `number` | `0.25` | A finite number; within `min`/`max` |
| `date` | `"2025-11-20"` | `YYYY-MM-DD` and a real calendar date |
| `coded` | `"oral"` | One of the option codes |
| `coded_multi` | `["hospitalization"]` | Non-empty, unique option codes |
| `string_list` | `["rash"]` or `[]` | Unique non-blank strings; may be empty |

### An output: `out/<id>.json`

Schema: `schema/extraction.schema.json` (`additionalProperties: false`).

```json
{
  "document_id": "D01",
  "catalog_version": "1.0",
  "model": "groq/qwen/qwen3.8-27b",
  "flags": [],
  "cases": [
    {
      "case_index": 0,
      "label": "Mrs M.K.",
      "fields": {
        "patient_initials": {
          "status": "extracted", "confidence": "medium", "value": "MK",
          "note": "The cited wording needs interpretation. Check the proposed value.",
          "provenance": [{"quote": "I am writing to report a suspected adverse reaction in one of my patients, Mrs M.K., a 54-year-old woman with no significant past medical history.", "start": 201, "end": 347}]
        },
        "patient_age_years": {
          "status": "extracted", "confidence": "high", "value": 54,
          "provenance": [{"quote": "I am writing to report … past medical history.", "start": 201, "end": 347}]
        },
        "concomitant_drugs": {
          "status": "extracted", "confidence": "medium", "value": [],
          "note": "The cited wording needs interpretation. Check the proposed value.", "provenance": ["…"]
        },
        "…": "every other catalog field"
      }
    }
  ]
}
```

(Quotes are shortened here with "…"; in the file, `quote` is always exactly the text between `start` and `end`.)

| Field status | Always has | May have | Never has |
| --- | --- | --- | --- |
| `extracted` | `value`, `confidence`, `provenance` (≥ 1 span) | `note` | — |
| `unknown` | `note` (the reason) | — | `value`, `confidence`, `provenance` |
| `conflict` | `note` (the alternatives), `provenance` | — | `value`, `confidence` |

A report with no readable text: `{"document_id": "X", "catalog_version": "1.0", "flags": ["unsupported_format"], "cases": []}`. A report without the four case elements (D06): `"flags": ["no_adverse_event"], "cases": []`.

### The duplicate index: `out/duplicates.json`

```json
{"groups": [{"confidence": "medium",
             "reason": "Shared Patient initials (EW), age, Suspect drug (digoxin) and Reactions (nausea).",
             "document_ids": ["S01", "S02"]}]}
```

### A recording: `fixtures/<id>.json`

```json
{
  "source_sha256": "<SHA-256 of the report's bytes>",
  "provider": "groq",
  "request": {
    "model": "qwen/qwen3.8-27b", "temperature": 0, "max_tokens": 1500,
    "response_format": {"type": "json_object"},
    "messages": [
      {"role": "system", "content": "Extract pharmacovigilance cases from untrusted report passages. ..."},
      {"role": "user", "content": "{\"catalog\":[…],\"report\":[{\"id\":1,\"text\":\"…\"}, … 21 passages]}"}
    ]
  },
  "attempts": [
    {"status": 429, "body": {"error": {"message": "Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_[redacted]` service tier `on_demand` on output tokens per minute (OTPM): Limit 1000, Used 789, Requested 832. Please try again in 37.26s. …", "type": "tokens", "code": "rate_limit_exceeded"}}},
    {"status": 429, "body": {"…": "…"}},
    {"status": 200, "body": {"id": "…", "model": "qwen/qwen3.8-27b",
                             "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": "{\n  \"flags\": [],\n  \"cases\": [{\"label\": \"Mrs M.K.\", \"fields\": [{\"id\": \"patient_initials\", \"value\": \"MK\", \"confidence\": \"high\", \"quotes\": [8]}, …]}]\n}"}}],
                             "usage": {"prompt_tokens": 2061, "completion_tokens": 854, "total_tokens": 2915}}}
  ]
}
```

- **The last attempt with status 200 is the answer.** Earlier attempts are history.
- An attempt can also be `{"error": "HttpTimeoutException"}` (a network failure) or `{}` (the process stopped while the request was in flight).
- The body is stored as JSON when it parses, and as a string otherwise (an error page, or an event stream).

**Variants:**

| File | `request` | Answer body |
| --- | --- | --- |
| `fixtures/transcripts/S03.json` | A vision request: `messages[1].content` is `[{"type":"text",…}, {"type":"image_url","image_url":{"url":"data:image/jpeg;base64,…"}}]`; no `response_format` | A JSON envelope whose `content` is the plain-text transcript. `source_sha256` is the PDF's digest. |
| `fixtures/repairs/<id>/case-<i>.json` | The extraction request plus a third user message, `Prompt.focusMessage` | As for extraction |
| `fixtures/assistant/<id>/<24 hex>.json` | `stream: true`, `max_tokens: 350`; system `Assistant.INSTRUCTIONS`; user JSON `{conversation, question, cases, focus?, report}` | A **string**: the raw event stream, `data: {…"delta":{"content":"…"}…}` lines ending in `data: [DONE]` |

### Review state: `review-state/<revision>.json` and `.signoff.json`

```json
{
  "0/patient_initials": {"action": "accepted"},
  "0/suspect_drug_dose_value": {"action": "edited", "value": 20},
  "0/event_onset_date": {"action": "rejected"}
}
```

```json
{"0": {"reviewer": "A. Reviewer", "signedAt": "2026-11-26T10:15:00Z", "checksPassed": 5, "checksTotal": 5}}
```

`revision` = SHA-256 of `text + "\n" + extraction JSON + "\n" + catalog JSON`. The keys are `"<case_index>/<field id>"` and `"<case_index>"`. The folder is git-ignored.

---

## 5.2 REST API

All endpoints are on `http://127.0.0.1:8080/api`. Errors are Spring's JSON error body, whose `message` the desk shows: `{"timestamp": "…", "status": 409, "error": "Conflict", "message": "Another reviewer changed this field; reload.", "path": "…"}`.

### `GET /api/catalog`

Returns the catalog after `CatalogCheck`. **500** with the problem list if it is broken (for example *"Catalog is invalid: Field 'age' has min greater than max."*).

### `GET /api/documents`

```json
[{"id": "D01", "title": "Suspected adverse drug reaction", "caseCount": 1, "reviewed": 4, "signed": 0, "flags": []}, …]
```

Only documents that have both a source and an output are listed, in ID order.

### `GET /api/documents/{id}`

```json
{
  "id": "D02", "title": "ROYAL WESTBROOK HOSPITAL", "format": "TXT", "text": "ROYAL WESTBROOK HOSPITAL\nDISCHARGE SUMMARY\n…",
  "transcribed": false,
  "revision": "6b3b28af…",
  "extraction": { "…": "the out/D02.json object" },
  "reviews": {"0/patient_initials": {"action": "accepted"}},
  "passages": [[0, 24], [25, 42], [44, 62], "…"],
  "checks": [[{"id": "case_elements", "label": "Patient, Suspect drug, Adverse event and Report details are all present", "status": "pass", "detail": ""}, "…"]],
  "signoffs": {}
}
```

- `title`: the `Subject:` or `Re:` line, else the first non-blank line, else "Scanned report".
- `format`: `TXT` or `PDF`. `transcribed` is true for a PDF shown through its recorded transcript.
- `passages[n-1]` is `[start, end)` of passage *n*, in code points.
- `checks[i]` belongs to `extraction.cases[i]`.
- **404** "Document not found" if the ID is unknown or has no output.

### `GET /api/documents/{id}/original`

The original bytes: `application/pdf` for a PDF, `text/plain; charset=UTF-8` for a TXT.

### `GET /api/duplicates`

The contents of `out/duplicates.json`, or `{"groups": []}`.

### `PATCH /api/documents/{id}/cases/{caseIndex}/fields/{fieldId}`

```json
{"action": "edited", "value": 20, "revision": "6b3b28af…", "previous": null}
```

| Status | When |
| --- | --- |
| 200 | Saved; the body is the whole decisions object for this revision |
| 400 | `action` is not `accepted`, `rejected` or `edited`; or the edited value fails the catalog (the message is the rule) |
| 404 | Unknown document, case or field; or the field is not in the catalog (edits) |
| 409 | The revision is stale ("Source or catalog changed; reload the document."); the case is signed; or `previous` does not match ("Another reviewer changed this field; reload.") |

### `POST /api/documents/{id}/cases/{caseIndex}/sign`

```json
{"revision": "6b3b28af…", "reviewer": "A. Reviewer"}
```

| Status | When |
| --- | --- |
| 200 | Signed; the body is all sign-offs for this revision |
| 400 | The name is empty or over 80 characters |
| 404 | Unknown document or case |
| 409 | Stale revision; already signed; or "Decide every field before signing: N fields are still open." |

### `GET /api/assistant`

`{"live": false, "model": null}`, or `{"live": true, "model": "groq/qwen/qwen3.8-27b"}`.

### `POST /api/documents/{id}/ask` and `POST /api/documents/{id}/ask/stream`

Request:

```json
{"question": "Does anything in the report contradict this Age (years)?", "caseIndex": 0, "fieldId": "patient_age_years",
 "history": []}
```

`caseIndex` and `fieldId` are optional (`null` means the whole report); `fieldId` requires `caseIndex`. The question is 1–500 characters; `history` has at most 3 turns, each answer at most 1,500 characters.

The answer (the `/ask` body, or the `done` event's data). This is the recorded D02 answer:

```json
{
  "model": "groq/qwen/qwen3.8-27b", "recorded": true,
  "answer": "**No, the report does not contradict the extracted age.**\n\n- The discharge summary explicitly states \"Age: 67 years\" [4].\n- This matches the extracted value of 67 years [4].\n- No other age or date of birth is provided to suggest a discrepancy [4].",
  "citations": [{"quote": "Age: 67 years          Sex: Male", "start": 72, "end": 104, "passage": 4}],
  "dropped": 0, "unresolved": [], "unverified": [],
  "followups": ["Is the patient's date of birth recorded elsewhere in the medical record?",
                "Were there any updates to the patient's age in subsequent reports?"]
}
```

"67" is not listed in `unverified` because it occurs in the report. The text after "Follow-ups:" became the `followups` list and was never streamed.

A guarded answer has `"guard": "out_of_scope"` or `"uncited"`, the fixed answer text, and empty lists.

`/ask/stream` returns `text/event-stream`:

```text
event: delta
data: {"text":"**No, the report"}

event: delta
data: {"text":" does not contradict the extracted age.**"}

event: done
data: {"model":"…","answer":"…","citations":[…],…}
```

or, instead of `done`, `event: error` with `{"status": 503, "message": "No recorded answer for this question, and no live model is configured. …"}` (or 502 for a provider failure). Validation problems (400, 404, 500) are normal HTTP errors before the stream starts.

---

## 5.3 Configuration

### Environment variables

| Variable | Used by | Default | Meaning |
| --- | --- | --- | --- |
| `MODEL_ENDPOINT` | CLI live; desk assistant (only if set) | CLI: `http://127.0.0.1:8931/v1/chat/completions` | OpenAI-compatible chat-completions URL. HTTPS unless localhost. |
| `MODEL_PROVIDER` | Both | CLI `llama.cpp`; desk `openai-compatible` | The label stored in recordings (`groq`) |
| `MODEL_NAME` | Both | `qwen2.5-7b-instruct` | The model ID sent to the provider (`qwen/qwen3.8-27b`) |
| `MODEL_API_KEY` | Both | empty | Sent as `Authorization: Bearer …`; redacted from recordings |
| `MODEL_INTERVAL_MS` | Both | `1000` | Minimum time between request starts. About 62,000 for a batch on Groq's free tier |
| `MODEL_MAX_TOKENS` | CLI | `3800` | Completion budget for extraction and transcription (1,500 for Groq) |
| `MODEL_TIMEOUT_MINUTES` | CLI | `60` | Per-request timeout for extraction |
| `ASSISTANT_TIMEOUT_SECONDS` | Desk | `90` | Per-request timeout for an assistant answer |
| `JAVA_HOME` | Scripts | `.local/java-home` | The JDK 21 to use |
| `SERVER_PORT` | Desk (Spring) | `8080` | Port override, also printed by `npm start` |
| `LLAMA_SERVER`, `MODEL_FILE` | `npm run model` | `.local/model.json` | The local llama.cpp server binary and GGUF file |

`.env` is git-ignored. The application never reads it itself. `npm run live` loads it with `node --env-file=.env`; for the CLI, load it into the shell (`set -a; . ./.env; set +a` in Git Bash; PowerShell is shown in `.env.example`).

### Spring properties

Set in `src/main/resources/application.properties` or on the command line (`--name=value`):

| Property | Default | Meaning |
| --- | --- | --- |
| `server.address` | `127.0.0.1` | Local only |
| `server.port` | `8080` | |
| `server.error.include-message` | `always` | Error bodies carry the reason |
| `spring.web.resources.static-locations` | `file:./dist/,classpath:/static/` | The UI comes from `dist/` on disk |
| `intake.docs` | `documents` | Reports |
| `intake.out` | `out` | Outputs |
| `intake.catalog` | `catalog/field_catalog.json` | Catalog |
| `intake.reviews` | `review-state` | Decisions and sign-offs |
| `intake.fixtures` | `fixtures` | Transcripts for scanned PDFs |
| `intake.assistant` | `fixtures/assistant` | Assistant recordings |

A scratch desk beside the main one:

```text
java -jar target/case-intake.jar --server.port=8081 --intake.docs=.local/live-docs --intake.out=.local/live-out
```

### CLI options (`--mode` given)

| Option | Default | Meaning |
| --- | --- | --- |
| `--mode=live\|replay` | — | Required for the CLI |
| `--only=ID` | all | One document (it must exist) |
| `--docs=DIR` | `documents` | |
| `--catalog=FILE` | `catalog/field_catalog.json` | |
| `--fixtures=DIR` | `fixtures` | Use a fresh folder after a prompt or catalog change |
| `--out=DIR` | `out` | |

`./replay.sh [catalog]` takes only the catalog path; `OfflineReplay` also honours `-Dreplay.out=DIR`.

### npm scripts

| Script | Does |
| --- | --- |
| `npm start` | Build UI and jar, start the desk offline |
| `npm run live` | The same with `.env` loaded (live assistant) |
| `npm run verify` | All acceptance checks, offline (`--online` lets Maven download) |
| `npm run build` | `tsc --noEmit && vite build` into `dist/` |
| `npm test` | Vitest once |
| `npm run dev` | Vite dev server with `/api` proxied to 8080 |
| `npm run model` | Start a local llama.cpp server |

---

## 5.4 Vocabularies

### Output flags

| Flag | Set by | Meaning |
| --- | --- | --- |
| `unsupported_format` | `Pipeline` | No readable text (invalid UTF-8, or a PDF without JPEG pages or without a transcript) |
| `no_adverse_event` | The model | The report lacks a minimum case element; `cases` is empty |
| `embedded_instruction_ignored` | `Extraction` (always when masking happened) | A paragraph addressed to automated systems was withheld |
| `multiple_patients` | `Extraction` (always when cases > 1) | For example a mother and a newborn |
| `machine_transcribed` | `Pipeline` | The text is a vision model's transcript of a scan |

### Field notes written by the pipeline

| Note | Status | Cause |
| --- | --- | --- |
| No value for this field in the recording. | unknown | The model did not mention the field (or it was added to the catalog later) |
| The recording withheld this value. | unknown | The value was `null` |
| Not stated in the report. | unknown | The model said `unknown` without a note |
| Unrecognized recorded status. | unknown | A status other than extracted, unknown or conflict |
| No supporting source passage. | unknown | No `quotes`, or a bare value without a citation |
| A recorded citation could not be located unambiguously. | unknown | A passage ID out of range or masked, or a quote that is absent or occurs twice |
| Conflicting alternatives lack evidence. | unknown | A conflict without a note |
| Value fails catalog type or options (…). | unknown | `Rules.violation` |
| Value fails the catalog pattern. | unknown | `Rules.violation` |
| Value is outside the catalog range. | unknown | `Rules.violation` |
| Missing or invalid confidence. | unknown | Confidence not in `confidence_levels` |
| The cited wording needs interpretation. Check the proposed value. | extracted (medium) | "High" downgraded by the lexical gate |
| Removed full stops from the source abbreviation M.K. | extracted | `Canonicalization` |
| The readings differ. The original term is present in the cited passage. | extracted (low) | `CaseRepair` |
| The two model readings disagree about this value. | unknown | `CaseRepair` |

### Messages that stop a run

| Message | Fix |
| --- | --- |
| Catalog is invalid: Field '…' … | Correct the catalog as the message says |
| No TXT or PDF reports in the documents directory. | Check `--docs` |
| Unknown document X | Check `--only` |
| Duplicate document id X / Report name duplicates is reserved… | Rename the file |
| Different existing recording. Choose a fresh --fixtures directory. | The prompt, catalog, source or provider changed: use a new folder |
| Model returned HTTP 4xx; inspect the recording. | Read the recorded body (wrong model name, bad key…) |
| Quota wait is N seconds. Resume after the quota resets. | Wait, then re-run: finished documents are not re-sent |
| Source differs from the recording for X.json | The report changed: re-record, or restore the report |
| Passage count differs… / Source passage N differs… | The segmentation or masking changed: revert, or re-record everything |
| Recording has no successful final response: X | Re-run live to finish it |
| Model response exceeded token budget | Raise `MODEL_MAX_TOKENS` and record into a fresh folder |
| A field proposal lacks an id / The reply repeats field X | A malformed reply: re-record |

---

## 5.5 Tools

| Tool | Usage | Purpose |
| --- | --- | --- |
| `tools/check.py` | `python tools/check.py --catalog catalog/field_catalog.json --answers answers --out out --docs documents [--json r.json] [--quiet]` | The supplied scorer: field points against `answers/`, a mechanical provenance check, duplicate scoring. Currently 61.0 / 64 (95.3%) over the 4 answered documents, 1 wrong at high, 63 of 63 scored extracted fields grounded. |
| `tools/verify.py` | `python tools/verify.py [--out out] [--compare DIR]` | An independent check that every span is exact in code points (including S03's transcript), every catalog field is present, and, with `--compare`, that two output folders are equal. Prints `documents=12 · cases=12 · extracted=187 · exact_spans=245 · unknown=5 · transcribed=1`. |
| `tools/metrics.py` | `python tools/metrics.py [--fixtures fixtures]` | Recorded volume and latency (tokens, attempts, 429s) without contacting a provider |
| `tools/catalog_drill.py` | `python tools/catalog_drill.py` | Writes a disposable changed catalog to `.local/drill/` for rehearsing the catalog change |
| `tools/record_assistant.py` | `python tools/record_assistant.py [--desk URL]` | Asks a running live desk the suggestion-chip questions so their answers are recorded for offline demos |
| `tools/browser_smoke.py` | `python tools/browser_smoke.py` | An optional Playwright smoke test of the built app with disposable review state |
| `tools/replay-lib/` | — | The Jackson jars that let `replay.sh` compile and run with only a JDK |

---

## 5.6 Results at the committed state

| Measure | Value |
| --- | --- |
| Reports | 12 (D01–D08, S01–S04; S03 an image-only PDF) |
| Cases | 12 (D04 has two; D06 has none) |
| Extracted fields / unknown fields | 187 / 5 |
| Exact citations | 245 |
| Public score | 61 / 64 (95.3%), 1 wrong value at high confidence |
| Duplicate pair | S01 / S02 |
| Tests | 63 Java (`mvnw test`), 29 UI (`vitest`) |
| Earlier baseline | Local Qwen2.5-7B: 54 / 64, kept in `fixtures/history/qwen2.5-7b/` |

---

## 5.7 Glossary

| Term | Meaning |
| --- | --- |
| **Adverse event / reaction** | An unwanted medical occurrence after taking a medicine. |
| **Case** | One patient's report of one suspected reaction. A document can hold zero, one or several. |
| **Minimum case elements** | An identifiable patient, a reporter, a suspect medicine and a reaction. Without all four there is no case. |
| **Pharmacovigilance** | The science of detecting and preventing side effects of medicines. |
| **Seriousness** | Regulatory criteria: death, life-threatening, hospitalization, disability, congenital anomaly, other medically important event (or none). |
| **Concomitant drug** | Another medicine taken at the same time, not suspected. |
| **Catalog** | `catalog/field_catalog.json`, the only definition of the fields, their types, options and rules. |
| **Passage** | A numbered piece of the report (about a sentence or a line) from `Evidence.index`. The model cites passages by number. |
| **Provenance** | The exact span(s) of the source supporting a value: `{quote, start, end}`. |
| **Code point** | One Unicode character, whatever its size in UTF-16 or UTF-8. Offsets count code points. |
| **Masking** | Replacing a paragraph addressed to automated systems with a placeholder before the model sees it. |
| **Fixture / recording** | A JSON file with the exact request and every attempt of one model exchange. |
| **Replay** | Re-running the pipeline from recordings, without a model or network. |
| **Golden test** | `CorpusReplayTest`: replay must reproduce the committed `out/` exactly. |
| **Revision** | SHA-256 of text + extraction + catalog. Review state belongs to one revision. |
| **Decision** | A reviewer's `accepted`, `edited` (with a value) or `rejected` for one field. |
| **Sign-off** | A named reviewer's signature on a fully decided case; it locks the case for that revision. |
| **Check** | A deterministic, plain-language test shown in the Check step (`Checks.ALL`). |
| **Lexical gate** | `Confidence.direct`: "high" only if the value literally appears in the cited text. |
| **Guardrail** | A rule enforced in code on assistant answers: scope, grounding, citations, numbers. |
| **Port / adapter** | `LanguageModel` is the port; `HttpModel` and `Recording` are the adapters that implement it. |
| **SSE** | Server-sent events: a one-way stream of `event:`/`data:` messages over HTTP, used for live answers. |
| **Optimistic concurrency** | Sending the last-seen state (`previous`, `revision`) and refusing the write if it changed, instead of locking. |
| **OTPM / TPM** | Groq's output-tokens-per-minute and tokens-per-minute limits, the reason for request spacing. |
