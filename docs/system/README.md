# Folio system documentation

This is the complete technical documentation of Folio, the case intake system built for the TheragenX exercise. It follows one route from the outside in:

| Part | Read it to learn | File |
| --- | --- | --- |
| 1 · The user interface | Everything a reviewer sees and does, and what each control means | [01-ui.md](01-ui.md) |
| 2 · System architecture | The components, the run modes, and exactly what happens, in order, for each action | [02-architecture.md](02-architecture.md) |
| 3 · Backend code | Every Java class: its job, its key methods, and why it is written that way | [03-backend.md](03-backend.md) |
| 4 · Frontend code | Every React component: state, data flow, rendering and the tricky parts | [04-frontend.md](04-frontend.md) |
| 5 · Reference | File formats, the REST API, configuration, tests and the glossary | [05-reference.md](05-reference.md) |

Read the parts in order the first time. Later, use part 5 and the [agent map](../../AGENTS.md) as quick references.

## The system on one page

**The problem.** Reports about side effects of medicines arrive as free text: a doctor's letter, a pharmacist's email, a discharge summary, a consumer's message, sometimes only a scanned image. A safety team must turn each report into structured cases (patient, drug, reaction, outcome, seriousness, reporter and so on), and a qualified person must check every value before a case leaves the system. Two things matter most to that person: a wrong value is worse than an empty one, and every value must show where in the document it came from.

**What Folio does.**

1. **Reads** each report (`documents/`) and, for an image-only PDF, has a vision model transcribe it first.
2. **Cuts the text into numbered passages** (roughly sentences), so evidence can be named by number.
3. **Asks a language model** (Groq `qwen/qwen3.8-27b`) for every field in the **catalog** (`catalog/field_catalog.json`), with the passage numbers that support each value.
4. **Records** the complete exchange with the model (`fixtures/`), including failures, so the whole pipeline can be **replayed** later with no key and no network.
5. **Validates** every proposed value in Java: type, options, ranges and patterns from the catalog. Every citation becomes exact character positions, "high" confidence must be earned, and anything doubtful becomes `unknown` with a reason. The result is one JSON file per report (`out/`).
6. **Serves** the results through a small Spring Boot REST API.
7. **Shows** a React review desk: the report on the left, the fields on the right, evidence highlighted, decisions colour-coded. The reviewer accepts, edits or rejects each field, can ask grounded questions about the report, and finally signs the case.

**Its three defining ideas.**

- **The model never counts characters.** It cites passage numbers, and Java owns all positions, so every quote is exact by construction.
- **The catalog is the only definition of fields.** Prompts, validation, checks and every UI control read it, so a catalog change needs no code change.
- **Everything is recorded and replayable.** Results are reproducible, auditable and reviewable without a key.

**By the numbers** (committed state):
- 12 reports produce 12 cases.
- The public score is 61/64 (95.3%), with 1 wrong value at high confidence.
- 245 exact citations.
- 63 Java tests and 29 UI tests pass.
- `npm run verify` checks all of this in under a minute.
