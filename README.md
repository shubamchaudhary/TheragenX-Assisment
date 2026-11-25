# Folio · Case intake

Folio turns synthetic medicine-safety reports into reviewable cases. Select a field to see its supporting passages. Mark a decision, correct a value, or filter to uncertainty. The committed review desk works from local files.

**Working with a coding agent?** Start at [AGENTS.md](AGENTS.md): it maps every file, lists the contracts that must not break, and gives recipes for catalog changes, new reports, checks, endpoints and UI features. After any change, run `npm run verify`: tests, type check, an offline replay compared with `out/`, and the public score, without a key and without modifying `out/`.

## Start the review desk

Requirements: JDK **21**, Node **22.12+** (or a newer supported Node release) and npm. Set `JAVA_HOME` to the JDK directory. The first build needs internet access for Maven and npm dependencies. Run from the repository root.

```sh
npm start
```

Open [the review desk](http://127.0.0.1:8080). This command installs frontend dependencies if absent, builds React and the Spring Boot jar, then serves both from the same local port. Stop with Ctrl+C. On a prepared machine, `java -jar target/case-intake.jar` starts the built version entirely offline. The jar reads the adjacent `dist/`, `catalog/`, `documents/` and `out/` directories. On Windows use `npm.cmd` if PowerShell blocks npm scripts.

`npm start` keeps **Ask the report** offline: it replays recorded answers and never calls a network. To ask new questions, use `npm run live` instead. It loads the ignored `.env` (see [`.env.example`](.env.example)) into the server's environment, and the console prints which model answers. The application itself never reads `.env`.

![The infant case in D04 with two highlighted passages supporting the selected reaction](docs/review-desk.png)

## Replay the recordings

For direct `java` commands, put the JDK's `bin` directory first on PATH. In this prepared Windows workspace, PowerShell can load the local JDK with:

```powershell
$env:JAVA_HOME = (Get-Content -Raw .local/java-home).Trim()
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
```

```sh
./replay.sh
./replay.sh path/to/modified-catalog.json
```

A fresh checkout needs only JDK 21 and a POSIX shell for this script. It compiles the same Java pipeline against the included Jackson libraries. The dependency origins and hashes are in [the replay library notice](tools/replay-lib/NOTICE.md). On native Windows, the equivalent after building is:

```powershell
& "$env:JAVA_HOME\bin\java.exe" -jar target/case-intake.jar --mode=replay
```

Each text report has a fixture containing its source SHA-256, exact model request and returned response. The validator runs again on replay. A removed field disappears. A new field or newly invalid value becomes unknown with a reason. To experiment without replacing committed output, add `--out=.local/trial` to the Java command.

A case containing bare field values triggers one targeted request for properly cited fields. Its recording lives under `fixtures/repairs/<id>/`. Replay uses the same case selector, and preserves any already structured fields from the first response.

## Extract a new report

The committed recordings come from **Groq's `qwen/qwen3.8-27b`** on its OpenAI-compatible chat completions endpoint. The same model transcribes the scanned S03. With one key in the ignored `.env` (see [`.env.example`](.env.example)), a new report takes a few seconds:

```sh
set -a; . ./.env; set +a
java -jar target/case-intake.jar --mode=live --docs=YOUR_FOLDER --fixtures=.local/new-fixtures --out=.local/new-out
```

The first submission used **Qwen2.5-7B-Instruct** (Q4_K_M) served locally by **llama.cpp**. Its recordings remain in `fixtures/history/qwen2.5-7b/`, and NOTES compares the two. For local inference, install llama.cpp, obtain the model and run:

```sh
llama-server -m /path/to/Qwen2.5-7B-Instruct-Q4_K_M.gguf -c 12288 --parallel 1 --alias qwen2.5-7b-instruct --host 127.0.0.1 --port 8931
java -jar target/case-intake.jar --mode=live --docs=documents --only=YOUR_DOCUMENT_ID
```

For a hosted provider, set `MODEL_ENDPOINT` to its full HTTPS chat completions URL, `MODEL_PROVIDER` to a descriptive name, `MODEL_NAME` to the provider's model ID and `MODEL_API_KEY` in your shell environment. Supply a model that supports JSON-object output, temperature and a 3,800-token completion. Then run the same `--mode=live` command. The application sends the catalog and the numbered source passages to the configured endpoint. Authentication is carried in the HTTP header.

On the prepared Windows machine, `npm run model` starts the downloaded model on port 8931. On another machine, set `MODEL_FILE` and `LLAMA_SERVER` to use the same launcher. Start it in its own terminal and stop it with Ctrl+C after the live extraction.

To record a hosted run in PowerShell 7, enter the provider settings at the prompts. Use the filename stem of the new report for `YOUR_DOCUMENT_ID`.

```powershell
$env:MODEL_ENDPOINT = Read-Host 'Full HTTPS chat completions URL'
$env:MODEL_PROVIDER = Read-Host 'Provider name'
$env:MODEL_NAME = Read-Host 'Model ID'
$env:MODEL_API_KEY = Read-Host 'API key' -MaskInput
java -jar target/case-intake.jar --mode=live --only=YOUR_DOCUMENT_ID --fixtures=.local/hosted-fixtures --out=.local/hosted-out
```

| CLI option | Default | Purpose |
| --- | --- | --- |
| `--docs` | `documents` | Recursively discover reports. TXT takes precedence over a companion PDF. |
| `--only` | all documents | Process one filename stem. |
| `--catalog` | `catalog/field_catalog.json` | Active field definitions and validation. |
| `--fixtures` | `fixtures` | Save live exchanges or read them during replay. |
| `--out` | `out` | Destination for schema-shaped output. |

An identical successful live request reuses its recording. To collect a new prediction, use a new `--fixtures` directory. Rate limits and server errors are recorded with capped retries. `MODEL_INTERVAL_MS` sets the minimum interval between request starts. `MODEL_TIMEOUT_MINUTES` bounds a request including time in the inference queue (default 60). A daily quota or prolonged throttle can be resumed on a later run.

`MODEL_MAX_TOKENS` sets the completion budget. It defaults to 3,800, the budget of the local recordings. Groq's free tier counts that budget against an 8K tokens-per-minute limit, so use 1,500 there, with `MODEL_INTERVAL_MS=62000` for a whole-corpus run. [`.env.example`](.env.example) holds the Groq settings without a key. Copy it to the ignored `.env`, add one key and load it into the shell as its comments show.

**Scanned reports.** An image-only PDF such as S03 goes to the configured model, which must accept images (Groq's `qwen/qwen3.8-27b` does). Java pulls the embedded JPEG pages out of the PDF without extra libraries. The model returns a verbatim transcript, recorded under `fixtures/transcripts/` against the PDF's SHA-256, and extraction then runs on that transcript. Offsets address the transcript, and the output carries the `machine_transcribed` flag. The desk labels the text as a machine transcription and links to the original scan. Replay without that recording keeps the `unsupported_format` result.

## Test and measure

```sh
./mvnw test
npm test
npx tsc --noEmit
python tools/check.py --catalog catalog/field_catalog.json --answers answers --out out --docs documents
python tools/verify.py
python tools/metrics.py
java -jar target/case-intake.jar --mode=replay --out=.local/replay-check
python tools/verify.py --compare .local/replay-check
```

[The verify workflow](.github/workflows/verify.yml) runs the type check, both test suites, the production build, `./replay.sh` with a byte-identical `out/` check, the span verifier and the public checker on every push, without a key. Use `mvnw.cmd` on Windows. `./mvnw -o test` exercises the cached build without remote dependency resolution. Tests use synthetic inputs, temporary directories and a loopback model stub. The supplied checker grades the four public answers. The verifier checks case indices, catalog coverage and exact Unicode offsets for all outputs.

## API and storage

For the optional real-browser regression, install Python Playwright and its Chromium browser, then run `python tools/browser_smoke.py` after building. It starts an isolated backend with disposable review state and checks a persisted edit, navigation, filtering, case switching and mobile width.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/catalog` | Current catalog |
| GET | `/api/duplicates` | Candidate groups and their matching evidence |
| GET | `/api/documents` | Summaries with titles, case counts, flags and review counts |
| GET | `/api/documents/{id}` | Source text, extraction, revision and reviewer decisions |
| PATCH | `/api/documents/{id}/cases/{caseIndex}/fields/{fieldId}` | Updated decision map |
| POST | `/api/documents/{id}/cases/{caseIndex}/sign` | Sign-off map, once every field of the case is decided |
| GET | `/api/assistant` | Whether a live model answers new questions |
| POST | `/api/documents/{id}/ask` | A cited answer to a reviewer's question, with follow-ups |
| POST | `/api/documents/{id}/ask/stream` | The same answer as server-sent `delta`, `done` or `error` events |

PATCH a JSON object with `action` (`accepted`, `rejected` or `edited`), the document `revision`, the field's `previous` decision (initially null), and a typed `value` for an edit. The server revalidates edits. A stale revision or competing field decision returns HTTP 409. Decisions survive restarts under the ignored `review-state/` directory. The model output remains available for comparison.

The pipeline and the API both check the catalog's structure before using it: unique field IDs, one of the seven types, a listed section, options only on coded types, and `pattern` only on strings and `min`/`max` only on numbers. A broken edit fails with the field's name instead of producing silent unknowns. When the served outputs predate the active catalog, the desk names the fields that were not evaluated and asks for a replay.

## Draft, check, review and sign

A slim strip above the report shows each case moving through three steps:
1. **Draft:** the model's proposal. Hover to see the model and catalog version.
2. **Check:** "All clear", or how many checks need attention. Click to read them. Each check, computed by `Checks.java`, is written as an outcome a reviewer understands, and none names a field because every check reads the catalog:
   - "Patient, Suspect drug, Adverse event and Report details are all present"
   - "All values are in the expected form"
   - "Every value is backed by a quote from the report"
   - "No duplicate reports found"
   - "No hidden instructions in the report"
   - a warning when the text was read from a scan.
3. **Review and sign:** fields decided so far. Once all are decided, **Review and sign…** opens a summary of the case as it will leave the desk:
   - what the report is about: final values, grouped by catalog section;
   - the reviewer's decisions: accepted, edited and rejected counts, with every edit shown as before → after;
   - what the checks found.

   Signing needs a name and a ticked agreement ("I have checked every field against the report"). The summary is built from the catalog, extraction and decisions, with no model involved, so it works offline. After signing, **View summary** reopens it as a read-only record. The sign-off is stored with the document revision under `review-state/`, and after signing the case's decisions are locked (HTTP 409).

Evidence is numbered by passage. Each cited passage carries a small superscript number in the report, and each field row shows a matching pill. These are the same passage IDs the assistant's citation chips use, so "22" means the same sentence everywhere on screen. Citations stay at sentence level, so one sentence can support several fields; in D02 one sentence gives the drug, dose, unit, route and start date. Selecting a field, or clicking a highlighted sentence, draws an arrow from that sentence to **every** field that cites it, so they can be judged one by one. The selected field's arrow is solid, and the arrows follow both panes as they scroll. Colour shows what is left and what was decided:
- **Yellow:** still to judge.
- **Green:** accepted.
- **Violet:** edited. Blue already marks passages the assistant cites.
- **Red:** rejected.

Each field row and each arrow takes its own field's colour. A sentence stays yellow until every field citing it is decided, then shows the strongest decision among them: a rejection outweighs an edit, which outweighs an acceptance. The selected sentence is a stronger shade of that colour. The footer legend lists all four. Tints and arrows are deliberately pale. **Highlights on/off** in the report header hides them, leaving the report as clean text with only the selected field's evidence marked; the choice is remembered in the browser. The desk fits the browser window: only the panes scroll.

## Ask the report

**Ask the report** opens a third column, a short conversation about the open report. Ask about the selected field or the whole report, or pick a suggested question such as *Does anything in the report contradict this Age (years)?*

- **Live writing.** The provider streams its answer, and the desk relays it as server-sent events and writes it out as it arrives. **Stop** cancels the wait, and the model call still finishes and is recorded.
- **Short, cited answers.** The assistant sees the same numbered passages as extraction, with processor-directed paragraphs masked, plus the current extraction. It answers in under 70 words: one direct sentence with the key value in **bold**, at most three evidence bullets, and a highlight only for a contradiction or risk. Each inline `[n]` citation is resolved by Java and becomes a small chip in the sentence. Hover shows the passage, and a click outlines it in the source. An unresolvable citation is shown as unlinked, and a short range such as `[7-9]` is expanded into single passages.
- **Guardrails, enforced in code.** A question outside the report, a request for general knowledge or an attempt to change the rules gets a fixed refusal; the model's out-of-scope token is never shown. An answer that cites no passage, and does not say the report is silent, is replaced with "I couldn't find support for an answer in this report, so I won't guess." Any number of two or more digits that appears nowhere in the report, the extraction or the question is listed under "Not found in the report".
- **Follow-ups.** Each answer ends with two suggested follow-up questions. A follow-up carries the last three turns as context, so "Which age is authoritative?" knows what was asked before. Refused or replaced answers are left out of that context.
- The assistant never changes a field.

Each exchange is recorded as the raw provider stream under `fixtures/assistant/<document>/`, keyed by a hash of the exact messages, including the earlier turns. A recorded answer therefore replays offline from the model's own recorded chunks, and a follow-up replays when it is asked after the same earlier turns. Without `MODEL_ENDPOINT` the desk serves recorded answers only and says so when a question has none; it never calls a network by default. To ask new questions, load the Groq settings from `.env` before starting the desk:

```sh
set -a; . ./.env; set +a
java -jar target/case-intake.jar
```

`ASSISTANT_TIMEOUT_SECONDS` bounds one answer (default 90). Answers are served one at a time, within a 350-token budget, respecting `MODEL_INTERVAL_MS` and provider rate limits. `python tools/record_assistant.py` asks the demo questions against a running desk: live with a key to record them, or without one to check that they replay. The recordings are keyed by the exact prompt, so changing the assistant's instructions means recording the demos again. Answers made under earlier prompts are kept in `fixtures/history/`.

## Walkthrough and handoff

- [System documentation](docs/system/README.md) explains the whole system in five parts: the user interface, the architecture and what happens when, the backend code, the frontend code, and a reference.
- [Live-session rehearsal](docs/LIVE.md) gives a code tour and the two practical drills.
- [Evaluation and AI use](NOTES.md) records observed scores, design decisions and limitations.
- [Agent handoff](AGENTS.md) maps source, commands and the verified checkpoint.
