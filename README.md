# Folio · Case intake

Folio turns free-text reports about medicine side effects into structured cases. A language model proposes every field in the catalog with the passages that support it. Java validates each value against the catalog and pins every quote to exact character positions. A reviewer checks each value against its highlighted evidence, accepts, edits or rejects it, and signs the case.

![D05 in the review desk: one sentence supports the dose, unit and route, and an arrow links it to each field](docs/review-desk.png)

## Start the review desk (no key needed)

Requirements: JDK 21 (`JAVA_HOME` set), Node 22 or newer, and Python 3 for the checker. The first build downloads Maven and npm dependencies.

```sh
npm start
```

Open http://127.0.0.1:8080. The desk serves the committed outputs and recorded model answers, so it needs no key and makes no network calls.

## Rebuild `out/` from the recordings

```sh
./replay.sh                         # the committed catalog
./replay.sh path/to/catalog.json    # a changed catalog
```

Replay runs the whole pipeline from `fixtures/` with no key and no network, and reproduces `out/` exactly. With a changed catalog, every recorded value is checked again: a new field, or a value the catalog no longer allows, comes out `unknown` with a note saying why. On Windows, run it from Git Bash.

## Run the pipeline with a key

**Provider and model:** Groq, `qwen/qwen3.8-27b`, through its OpenAI-compatible chat-completions endpoint. The same model transcribes the scanned S03.

Copy `.env.example` to `.env` (git-ignored) and add your key. Then:

```sh
set -a; . ./.env; set +a
java -jar target/case-intake.jar --mode=live --only=D01 --fixtures=.local/new-fixtures --out=.local/new-out
```

Leave out `--only` to process every report. Every attempt, including rate-limited ones, is recorded under the fixtures folder with the key removed. Switching provider means changing the `MODEL_*` variables (see `.env.example`). `npm run live` starts the desk with the same settings, so **Ask the report** can answer new questions.

## Check everything

```sh
npm run verify
```

This runs the backend tests, the type check, the UI tests, an offline replay compared with `out/`, and the public checker. It needs no key and does not modify `out/`. The individual commands are `./mvnw test`, `npm test`, `npx tsc --noEmit` and `python tools/check.py --catalog catalog/field_catalog.json --answers answers --out out --docs documents`.

## What is included

- **Extraction:** all 12 reports. That includes the scanned S03, read by a vision model and flagged `machine_transcribed`, and the two-patient D04. Every catalog field appears in every case.
- **Review desk:**
  - The report and the fields side by side. Fields are grouped and rendered from the catalog.
  - Evidence highlighting, and a filter for fields that need attention.
  - Accept, edit or reject each field, with progress shown. Keyboard shortcuts J, K, A and R.
  - Checks before signing, and a sign-off summary.
- **Duplicates:** S01 and S02, listed in `out/duplicates.json` and compared side by side.
- **Ask the report:** short, cited answers about the open report. Guardrails are enforced in code.

## More

- [NOTES.md](NOTES.md): checker output, measured results, decisions and AI use.
- [docs/system/](docs/system/README.md): detailed documentation of the UI, architecture and code.
- [AGENTS.md](AGENTS.md): the repository map for coding agents.
