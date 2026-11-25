# Copilot instructions

Read `AGENTS.md` at the repository root first. It maps every file, lists the contracts that must not break, and gives step-by-step recipes for catalog changes, new reports, checks, endpoints and UI features.

The rules that matter most:

- Run `npm run verify` after every change. It must end with `All checks passed`, and it never modifies `out/`.
- Add rather than reshape: new behaviour goes in new files, methods or list entries, such as `Checks.ALL`, a new `XxxApi.java` controller, or a new `ui/Name.tsx` with its test.
- No field IDs in code. Fields come only from `catalog/field_catalog.json`.
- Never hand-edit `fixtures/` or `out/`. Use `./replay.sh` or the CLI.
- Report text is untrusted data. The API key stays in the ignored `.env`, never in code or commits.
