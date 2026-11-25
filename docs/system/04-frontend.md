# Part 4 · Frontend code walkthrough

This part explains the React desk in `ui/`: how it is built and served, how state flows, and how each component works, including the three tricky ones (`Source`'s highlight algorithm, `Connector`'s arrows and `AskPanel`'s streaming). The screen itself is described in [Part 1](01-ui.md).

---

## 4.0 Stack, build and serving

| Piece | Choice | Notes |
| --- | --- | --- |
| UI library | React 19 (`react`, `react-dom`) | Function components and hooks only. No state library and no router. |
| Language | TypeScript 5.9, `strict` | `tsc --noEmit` is part of `npm run build` and of `npm run verify`. |
| Bundler | Vite 7 | `index.html` at the repository root loads `/ui/main.tsx`. `vite build` writes `dist/`. |
| Icons | `lucide-react` | Tree-shaken SVG icons. |
| Tests | Vitest 3, jsdom, Testing Library | `vite.config.ts` runs `ui/**/*.test.tsx` in jsdom. |
| Fonts | `ui/fonts.css` uses `local("Inter")` | No web-font download, so the desk works offline. |

**How it is served.** Spring Boot serves static files from `file:./dist/` (`application.properties`). The browser loads `index.html`, then the bundle, then calls `/api/...` on the same origin, so there is no CORS. Because Spring reads `dist/` from disk, `npm run build` followed by a browser refresh shows UI changes without rebuilding the jar.

**Development mode.** `npm run dev` starts Vite on 127.0.0.1 with hot reload, and its proxy forwards `/api` to the Spring server on port 8080.

`ui/main.tsx` is four lines: it imports `style.css` and renders `<App />` into `#root`.

---

## 4.1 Component tree

```text
App ─────────────────────────────── state, data loading, saving, signing, keyboard
├─ header.top                          Ask the report · Compare reports · Document library · ⌨
├─ .heading                            title + navigator (← ID / N reports →)
├─ ReviewFlow                          Draft → Check → Review and sign
│  └─ SignDialog                       summary + agreement (modal <dialog>)
├─ .workbench (CSS grid)
│  ├─ Connector                        SVG overlay: arrows from passage to fields
│  ├─ section.source-panel
│  │  └─ Source                        report text, highlights, passage superscripts
│  ├─ section.fields-panel
│  │  └─ Fields                        rows grouped by section
│  │     └─ FieldEditor                typed editor for the selected row
│  └─ AskPanel                         chat column (only while open)
└─ WorkspaceDialog                     library · shortcuts · compare (modal <dialog>)
   └─ Comparison                       duplicate side by side
```

**One rule keeps the components independent: data flows down as props, events flow up as callbacks.** Only `App` talks to the review endpoints. `AskPanel` and `Comparison` fetch their own data because nothing else needs it.

---

## 4.2 `types.ts`: shared shapes and pure helpers

The interfaces mirror the API exactly: `Catalog`, `FieldSpec` (with the seven `FieldType`s), `Field` (`status`, `value?`, `confidence?`, `provenance?`, `note?`), `Patient`, `Review`, `Summary`, `Detail`, `Check` and `Signoff`. `Field.notEvaluated` is the one field the API never sends: the desk sets it.

The helpers are pure functions, used by several components:

```ts
/** The 1-based passage containing a span's start, or undefined when none does. */
export function passageOf(passages: [number, number][] | undefined, span: { start: number }) {
  const i = (passages ?? []).findIndex(([start, end]) => start <= span.start && span.start < end);
  return i < 0 ? undefined : i + 1;
}
export const needsAttention = (f: Field) => f.status !== "extracted" || f.confidence !== "high";
/** A catalog field missing from the extraction is shown, never hidden. */
export const fieldFor = (patient: Patient, spec: FieldSpec): Field =>
  patient.fields[spec.id] ?? { status: "unknown", notEvaluated: true, note: "This field is in the active catalog but not in this extraction. ..." };
export function displayValue(spec: FieldSpec, value?: Value): string {
  const name = (v: string | number) => spec.options?.find((o) => o.code === v)?.label ?? String(v);
  return Array.isArray(value) ? value.map(name).join(", ") || "None reported" : value === undefined ? "—" : name(value);
}
```

- **`fieldFor`** is how a catalog change becomes visible before any replay: the new field renders as "Not evaluated" instead of disappearing.
- **`displayValue`** turns codes into catalog labels (`oral` → "Oral") and an empty list into "None reported". It is the only place values are formatted.
- **`passageOf`** maps an offset back to a passage number using the server's `passages` bounds, so the UI never reimplements segmentation.

---

## 4.3 `App.tsx`: state and data flow

### The state

| State | Type | Meaning |
| --- | --- | --- |
| `catalog`, `docs`, `pairs` | `Catalog`, `Summary[]`, `Pair[]` | Loaded once per `retry` |
| `id` | `string` | The open report |
| `data` | `Detail` | That report's detail from the API |
| `patientNo` | `number` | Index of the selected case |
| `selected` | `string` | The selected field ID |
| `attention` | `boolean` | The "Needs attention" filter |
| `busy` | `boolean` | A save or sign is in flight; disables actions and shortcuts |
| `error`, `saveError` | `string` | Workspace load error; save or sign error |
| `ready`, `retry` | `boolean`, `number` | Start-up finished; bumping `retry` reloads everything |
| `dialog` | `"library" \| "keys" \| "compare" \| null` | The open workspace dialog |
| `asking`, `cited` | `boolean`, `Span?` | The assistant column is open; the passage a chat chip pointed at |
| `passageIndex` | `number` | Which of the selected field's passages is in focus |
| `highlights` | `boolean` | Highlights on or off, stored in `localStorage["folio.highlights"]` |

Everything else is **derived on each render**, so it can never go stale:

```ts
const patient = data?.extraction.cases[patientNo];
const visible = patient && catalog?.fields.filter((s) => !attention || needsAttention(fieldFor(patient, s))) || [];
const riskCount = ...;                                     // the "Needs attention (n)" number
const notEvaluated = new Set(...labels of catalog fields missing from any case...);
const catalogDrift = notEvaluated.size > 0 || (extractedWith && extractedWith !== catalog.catalog_version);
const total = sum of fields over all cases;  const reviewed = Object.keys(data?.reviews ?? {}).length;
const signoff = patient && data?.signoffs?.[String(patient.case_index)];
const decisions = Object.fromEntries(                      // "0/patient_age_years" → { patient_age_years: "accepted" }
  Object.entries(data?.reviews ?? {})
    .filter(([key]) => patient && key.startsWith(patient.case_index + "/"))
    .map(([key, review]) => [key.slice(key.indexOf("/") + 1), review.action]));
```

### Loading

Two effects load data:

```ts
useEffect(() => {                               // the workspace: on mount and on every retry
  const controller = new AbortController();
  Promise.all([request("/api/catalog"), request("/api/documents"), request("/api/duplicates")])
    .then(([cat, list, duplicates]) => { ...; setId((cur) => list.some((d) => d.id === cur) ? cur : (list[0]?.id ?? "")); setReady(true); })
    .catch((e) => { if (!controller.signal.aborted) setError(describe(e)); });
  return () => controller.abort();
}, [retry]);

useEffect(() => {                               // one report: when id or retry changes
  if (!id) return;
  const controller = new AbortController();
  setData(undefined); setSaveError(""); setError(""); setPatientNo(0); setAttention(false); select("");
  request<Detail>("/api/documents/" + encodeURIComponent(id), { signal: controller.signal })
    .then((d) => { if (!controller.signal.aborted) { setData(d); select(first field with provenance, or the first field); } })
    ...
  return () => controller.abort();
}, [id, retry]);
```

- **Abort on change.** Moving quickly through reports cancels the previous request, so a slow response can never overwrite a newer one.
- **`request<T>()`** throws an `Error` carrying the server's `message` (Spring includes it), so every failure shows its real reason.
- **"Reload"** on a save error and **"Try again"** on a load error both bump `retry`, which re-runs both effects.
- A third small effect resets `passageIndex` and `cited` whenever the document, case or field changes.

### Saving a decision

```ts
async function save(action: Review["action"], value?: Value) {
  if (!data || !patient || !selected || busy) return false;
  if (signoff) { setSaveError("This case is signed, so its decisions are locked."); return false; }
  if (!patient.fields[selected]) { setSaveError("This field is not in the extraction yet. ..."); return false; }
  const key = patient.case_index + "/" + selected;
  const sourceId = data.id;
  setBusy(true); setSaveError("");
  try {
    const reviews = await request(`/api/documents/${sourceId}/cases/${patient.case_index}/fields/${selected}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, value, revision: data.revision, previous: data.reviews[key] ?? null }),
    });
    setData((d) => (d?.id === sourceId ? { ...d, reviews } : d));      // ignore if the reviewer has moved on
    setDocs((list) => list.map((d) => d.id === sourceId ? { ...d, reviewed: Object.keys(reviews).length } : d));
    return true;
  } catch (e) { setSaveError(describe(e)); return false; }
  finally { setBusy(false); }
}
```

- **`revision` and `previous`** implement the server's optimistic concurrency (Part 2, section H).
- **The server's answer replaces the local decisions**; nothing is updated optimistically, so the screen always shows what is stored.
- **`d?.id === sourceId`** protects against a response that arrives after the reviewer opened another report.
- It returns `true`/`false` so `FieldEditor` can close only after a successful save.

`sign(reviewer)` follows the same pattern with `POST …/sign` and updates `signoffs` plus the library's `signed` count.

### Selection and the keyboard

```ts
function pickField(key: string, fromPaper = false) {
  if (fromPaper && patient && !needsAttention(patient.fields[key])) setAttention(false);   // keep the row visible
  select(key);
  if (fromPaper) requestAnimationFrame(() =>
    document.getElementById("field-" + key)?.scrollIntoView({ block: "nearest", behavior: "instant" }));
}
```

`fromPaper` is true when the selection came from the report or a shortcut. The row is scrolled into view only then, never when the reviewer clicked the row itself. If the filter would hide the chosen field, the filter is switched off.

The keyboard effect re-subscribes on each render (no dependency array) so it always sees the current `visible`, `selected` and `busy`. It ignores the keys while a dialog is open, while busy, with a modifier, on auto-repeat, or inside an input, textarea, select or content-editable element. J and K wrap around the visible list.

### Rendering

`App` renders the header, the heading and then exactly one of: the error card, "Loading case files…", the empty library, or the workbench. The workbench is a CSS grid whose class carries the layout state:

```tsx
<div className={"workbench" + (asking ? " asking" : "") + (highlights ? "" : " quiet")} ref={bench}>
  {highlights && <Connector root={bench} selected={selected} redraw={[id, patientNo, passageIndex, attention, asking, cited?.start, Object.keys(data.reviews).length].join("|")} />}
  <section className="panel source-panel"> … <Source … decisions={decisions} onSelect={(k) => pickField(k, true)} /> … </section>
  <section className="panel fields-panel"> … <Fields key={id + "-" + patientNo} … /> … </section>
  {asking && <AskPanel key={data.id} … />}
</div>
```

- **`key` props reset local state.** `Fields` is keyed by document and case, so an open editor never leaks into another report. `AskPanel` is keyed by document, so each report starts a new conversation. `ReviewFlow` is keyed the same way, so its open check list and dialog reset.
- **`redraw`** is a string of everything that can move the arrows without changing `selected`. `Connector` only needs to know that *something* changed.

---

## 4.4 `Source.tsx`: highlighting the report

`Source` receives the full text, the selected case's fields, the selected field, the focused passage index, the chat-cited span, the passage bounds and the decisions. It renders the text once, split into **pieces**.

### The pieces algorithm

Highlights overlap: one sentence can be cited by five fields, and two fields can cite overlapping text. Nested `<mark>`s would be fragile, so the text is cut at **every** boundary of every span, and each piece records which fields cover it.

```ts
const pieces = useMemo(() => {
  const chars = Array.from(text);                                         // code points, like the server
  const spans = Object.entries(fields).flatMap(([id, f]) => (f.provenance ?? []).map((p) => ({ ...p, id })));
  const bounds = cited ? [cited.start, cited.end] : [];
  const edges = [...new Set([0, chars.length, ...bounds, ...spans.flatMap((s) => [s.start, s.end])])]
    .filter((n) => n >= 0 && n <= chars.length).sort((a, b) => a - b);
  return edges.slice(0, -1).map((start, i) => ({
    start,
    text: chars.slice(start, edges[i + 1]).join(""),
    ids: spans.filter((s) => s.start <= start && s.end >= edges[i + 1]).map((s) => s.id),   // fields covering this piece
    cited: !!cited && cited.start <= start && cited.end >= edges[i + 1],
    ends: [...spans.filter((s) => s.end === edges[i + 1]).reduce(byPassageNumber, new Map())], // superscripts here
  }));
}, [text, fields, cited, passages]);
```

A small example. Text `"Age: 67 years Sex: Male"` (0–23) is cited by age and sex (both 0–23); nothing else cites it:

| Piece | Range | `ids` | `ends` |
| --- | --- | --- | --- |
| 1 | 0–23 | `["patient_age_years", "patient_sex"]` | `[[4, ["patient_age_years","patient_sex"]]]` → superscript ⁴ |

If the chat outlined a passage 5–13 inside it, the edges would be 0, 5, 13, 23 and there would be three pieces, the middle one with `cited: true`.

**`Array.from(text)` is essential.** It splits by code point, exactly as the server counts offsets, so an emoji or an accented letter never shifts a highlight. `Source.test.tsx` tests this with a non-BMP character.

### Rendering a piece

```tsx
const active = p.ids.includes(selected);
<mark role="button" tabIndex={0}
      data-active={active} data-decision={decisionOf(p.ids)} data-fields={p.ids.join(" ")}
      data-cited={p.cited} data-focus={focused}
      onClick={() => onSelect(active ? selected : p.ids[0])}
      onKeyDown={Enter or Space → the same}>
  {p.text}
</mark>
```

- A piece no field covers is plain text, unless the chat cited it (`<mark class="cited">`).
- **Click behaviour:** if the selected field covers the piece, keep it selected (so the arrows stay); otherwise select the first field covering it.
- **`data-*` attributes are the styling and measuring hooks.** CSS colours by `data-decision` and `data-active`; `Connector` finds the arrow source with `[data-active="true"][data-focus="true"]` and reads `data-fields` to know where to draw.
- Each `ends` entry renders a `<sup class="src-num">` with the passage number, its own `data-active` and `data-decision`, and a click that selects a field citing that passage.

### The combined decision

```ts
const decisionOf = (ids: string[]) => {
  const actions = ids.map((id) => decisions[id]);
  if (!ids.length || actions.some((a) => !a)) return undefined;   // any field still to judge → stays yellow
  if (actions.includes("rejected")) return "rejected";
  return actions.includes("edited") ? "edited" : "accepted";
};
```

### Focus and scrolling

`focusStart` is the start of the chat-cited span if there is one, else the start of the selected field's `passageIndex`-th provenance span. The piece starting there gets `data-focus="true"`. An effect then scrolls **only the source pane** (`pane.scrollTo`, never `scrollIntoView`, which would also scroll the page or the fields pane), and only when the focused piece is near or beyond an edge (within 24 px of the top or 85 px of the bottom).

---

## 4.5 `Fields.tsx` and `FieldEditor.tsx`

### `Fields`

It renders `catalog.sections` in order. Each section shows the catalog fields in that section (filtered by `attention`) with a count. If the filter leaves nothing, it shows "All fields have high confidence".

For each row:

```tsx
const f = fieldFor(patient, s);
const review = reviews[patient.case_index + "/" + s.id];
const label = f.notEvaluated ? "Not evaluated" : f.status === "extracted" ? displayValue(s, f.value)
            : f.status === "conflict" ? "Conflicting values" : "Unknown";
<div className={"field" + (active ? " active" : "")} id={"field-" + s.id} data-decision={review?.action}>
  <button className="field-row" aria-expanded={active} onClick={() => { select(s.id); setEditing(""); }}>
    label · value (the reviewer's edit in violet, if any) · src-pill (passage numbers) · signal (confidence) · chevron
  </button>
  {review && <span className={"decision " + review.action}>{edited ? "Reviewer edit" : review.action}</span>}
  {active && <div className="field-detail"> evidence note · note · "Model value · …" · lock | FieldEditor | actions </div>}
</div>
```

- `id="field-<fieldId>"` and `data-decision` are what `Connector` and `pickField` use to find and colour a row.
- The source pill shows the unique passage numbers of the field's provenance (`sources(f)`): the first, plus "+n" for more, with all of them in the tooltip.
- The detail area chooses one of: the lock note (signed), nothing (not evaluated: there is nothing to decide), the editor, or the four actions.
- The only local state is `editing`, the field whose editor is open.

### `FieldEditor`

A `<form>` whose control depends on `spec.type`, with HTML constraints taken from the catalog (`min`, `max`, `pattern`, `step={1}` for integers, `required`). On submit it converts the draft into the right JSON type:

| Type | Value sent |
| --- | --- |
| `coded_multi` | The selected option codes (`string[]`) |
| `string_list` | The textarea split by line, trimmed, blanks removed (`string[]`) |
| `integer`, `number` | `Number(draft)` |
| everything else | `draft.trim()` |

The initial value is the reviewer's earlier edit if there is one, else the model's value. The server re-validates with `Rules.violation`, so the browser's constraints are a convenience, not the guarantee.

---

## 4.6 `Connector.tsx`: arrows from evidence to fields

`Connector` is an absolutely positioned `<svg>` over the whole workbench (`pointer-events: none`, so it never blocks a click). It does not know about fields or decisions; it **measures the DOM** that `Source` and `Fields` rendered.

```ts
const measure = (): Fan | null => {
  const paper = box.querySelector(".paper-scroll"), list = box.querySelector(".fields-scroll");
  const mark = box.querySelector('.paper-text mark[data-active="true"][data-focus="true"]')
            ?? box.querySelector('.paper-text mark[data-active="true"]');
  if (!paper || !list || !mark) return null;
  const outer = box.getBoundingClientRect(), p = paper.getBoundingClientRect(), l = list.getBoundingClientRect();
  if (l.left < p.right) return null;                          // panes stacked on a narrow screen
  const rects = mark.getClientRects();
  const end = rects[rects.length - 1] ?? mark.getBoundingClientRect();   // the LAST line of a wrapped sentence
  const y1 = end.bottom - 1.5;                                // leave along the underline
  if (y1 < p.top || y1 > p.bottom) return null;               // the sentence is scrolled out of view
  const x = Math.min(end.right, p.right - 4) - outer.left + 3, y = y1 - outer.top;
  for (const id of mark.dataset.fields.split(" ")) {          // every field citing this piece
    const field = document.getElementById("field-" + id), row = field?.querySelector(".field-row");
    const r = row.getBoundingClientRect();
    const y2 = r.top + Math.min(r.height, 34) / 2;            // the middle of the row's first line
    if (y2 < l.top || y2 > l.bottom) continue;                // that row is scrolled out of view
    const x2 = r.left - outer.left + 1, bend = Math.max(40, (x2 - x) / 2);
    arrows.push({ id, state: field.dataset.decision ?? "pending", primary: id === selected,
                  d: `M ${x} ${y} C ${x + bend} ${y}, ${x2 - bend} ${y2 - outer.top}, ${x2} ${y2 - outer.top}` });
  }
  arrows.sort((a, b) => Number(a.primary) - Number(b.primary));   // the selected field's arrow on top
  return arrows.length ? { x, y, arrows } : null;
};
```

**Geometry.** Each arrow is a cubic Bézier that leaves the end of the sentence horizontally and arrives at the row horizontally, with control points at least 40 px out, which gives the soft S-curve. `getClientRects()` returns one rectangle per line of a wrapped `<mark>`; using the last one starts the arrow where the sentence ends.

**When it re-measures.**
- At once, synchronously, when `selected` or `redraw` changes. An earlier version waited for an animation frame, and the browser's frame throttling could leave an arrow in the old colour.
- Again after 120 ms, because `Source` scrolls the evidence into view after rendering.
- On every scroll inside the workbench (a capturing listener, so it catches both panes), on window resize and through a `ResizeObserver`, all throttled to one measurement per frame.

**Colours.** `<marker>` arrowheads are defined once per state (`arrow-pending`, `arrow-accepted`, `arrow-edited`, `arrow-rejected`). Each path gets `class="line <state> [primary]"`. CSS makes the others dashed and the primary solid and slightly thicker. All of it is pale enough to read through.

---

## 4.7 `ReviewFlow.tsx` and `SignDialog.tsx`

### `ReviewFlow`

A three-item `<ol>`. Each `<li class="flow-step">` has a `data-state` that sets a CSS custom property `--state`, which colours the top border and the number disc:

| Step | `data-state` |
| --- | --- |
| Draft | `done` (tooltip: "Extracted by groq/… · catalog 1.0") |
| Check | `fail` if any check fails, else `warn` if any warns, else `pass` |
| Review and sign | `done` if signed, `ready` if every reviewable field has a decision, else `active` |

"Reviewable" means the catalog fields present in this case's extraction, the same set the server requires before signing. The Check summary button toggles the list of `checks` for this case, and the sign button or "View summary" opens `SignDialog`.

### `SignDialog`

A native `<dialog>` opened with `showModal()` (with a fallback that sets `open` for environments without modal support, such as jsdom). It closes on Escape (`onCancel`), on a click on the backdrop, or with the X button.

Everything shown is **computed from props**: no model and no extra request.

```ts
const rows = catalog.fields.filter((s) => patient.fields[s.id]).map((spec) => {
  const field = patient.fields[spec.id], review = reviews[patient.case_index + "/" + spec.id];
  const model = field.status === "extracted" ? displayValue(spec, field.value) : field.status === "conflict" ? "Conflicting values" : "Not stated";
  const final = review?.action === "edited" ? displayValue(spec, review.value) : model;
  return { spec, review, model, final };
});
```

- **About this report** groups rows by section, leaving out rejected rows and "Not stated".
- **Your decisions** counts the three actions and lists edits (`<s>model</s> → <b>final</b>`) and rejections.
- **Checks** lists each check that did not pass, or "All checks passed".
- **The form** requires the checkbox and a trimmed name (`maxLength 80`). The name is saved in `localStorage["folio.reviewer"]`. The dialog closes only if `sign()` resolves `true`.
- With `sign` absent (already signed), the same dialog is the read-only record with "Signed by … on …".

---

## 4.8 `AskPanel.tsx`: the streaming assistant

### State

| State | Meaning |
| --- | --- |
| `status` | `{live}` from `GET /api/assistant` ("Connecting…" until it arrives) |
| `thread` | `Turn[]`: `{question, about, scope, live, answer?, error?, stopped?}` |
| `draft`, `scoped`, `pending` | The input text, the "About <field>" checkbox, a question in flight |
| `controller` (ref) | The `AbortController` of the current request, for Stop and unmount |

### Suggestions

`suggestions(spec, field)` returns questions built from the catalog **label** and the field's status. For example, "Why is Dose unknown?" for an unknown field, or "Does anything in the report contradict this Age (years)?" for an extracted one. "Summarize this report in three sentences." is always last and always whole-report. No field ID or field-specific wording is hard-coded, which is why this is an extension point in the agent map.

### Asking and reading the stream

```ts
const history = thread.filter((t) => t.answer && !t.answer.guard).slice(-MAX_HISTORY)   // ≤ 3, refusals excluded
                      .map((t) => ({ question: t.question, answer: t.answer!.answer }));
setThread((all) => [...all, { question: text, about, scope, live: "" }]);
const response = await fetch(`/api/documents/${documentId}/ask/stream`, { method: "POST", body: JSON.stringify({ question: text, ...scope, history }), signal });
if (!response.ok || !response.body) { /* show the server's message: an HTTP error before the stream */ return; }
const reader = response.body.getReader(), decoder = new TextDecoder();
let buffer = "", finished = false;
while (!finished) {
  const { value, done } = await reader.read();
  buffer += decoder.decode(value, { stream: !done });
  const parsed = parseEvents(done ? buffer + "\n\n" : buffer);   // flush a final event without a blank line
  buffer = parsed.rest;
  for (const event of parsed.events) {
    const data = JSON.parse(event.data);
    if (event.name === "delta") update((t) => ({ ...t, live: t.live + data.text }));
    if (event.name === "done")  update((t) => ({ ...t, answer: data }));
    if (event.name === "error") update((t) => ({ ...t, error: data.message }));
  }
  finished = done;
}
```

- **Why `fetch` and not `EventSource`?** `EventSource` can only send GET requests without a body. The question, scope and history need a POST.
- **`parseEvents(buffer)`** splits on blank lines and returns complete events plus the unfinished tail, because a network chunk can end in the middle of an event. It handles `event:` and multi-line `data:` fields (`AskPanel.test.tsx` checks a partial tail).
- **`TextDecoder` with `stream: true`** keeps a multi-byte character that is split across chunks intact.
- **`update`** always patches the last turn, so state updates stay simple and ordered.
- An abort marks the turn `stopped`; a network failure shows "The desk could not reach the server."; a stream that ends without `done` or `error` says so.

### Rendering an answer

While streaming, the turn shows `t.live` with a blinking caret. When `done` arrives, `answer.answer` replaces it, the chips become links, the unverified warning appears, and follow-ups show under the last turn only.

`RichText` turns lines that start with `-`, `•` or `*` into a `<ul>` and other lines into `<p>`. `Inline` then tokenizes each line with one regular expression:

```ts
const INLINE = /(\*\*[^*\n]+\*\*|==[^=\n]+==|\[\d+(?:\s*,\s*\d+)*\])/g;
// "**54**"  → <strong>54</strong>
// "==…=="   → <span class="ask-hl">…</span>
// "[8, 22]" → two chips: a button for each resolved citation, "8?" for an unresolved one,
//             and a plain pending chip while the answer is still streaming
```

This is deliberately not a Markdown library. Only three constructs are recognised, and everything else stays plain text, so no HTML from the model can ever be rendered. Clicking a chip calls `onCite(span)`; `App` passes it to `Source` as `cited`, which outlines and scrolls to that passage.

Guarded answers (`guard: "out_of_scope"` or `"uncited"`) render as a plain grey bubble with an icon and are excluded from later history.

---

## 4.9 `WorkspaceDialog.tsx` and `Comparison.tsx`

`WorkspaceDialog` is one native `<dialog>` with three faces chosen by `name` and local `pair` state:

- **Library:** a filter box (matching ID or title, case-insensitive), one button per report showing cases, reviewed and signed counts, a tick on the open one, and the duplicate pairs with **Compare**.
- **Shortcuts:** the J/K/A/R/? list.
- **Compare:** `Comparison` for the chosen pair. Opening from the top bar starts directly on the active pair.

`Comparison` fetches both details in parallel and refuses to compare if either no longer has exactly one case ("The reports changed after this pair was indexed…"). The table compares a normalized form of each field (`JSON.stringify([status, sorted value, conflict note])`), so list order does not create a false "Differs".

---

## 4.10 Styling: `style.css`

### Organisation

One stylesheet, sectioned by component, with **one class prefix per component** (`.flow-*`, `.field-*`, `.ask-*`, `.sign-*`, `.connector`, `.paper-*`, `.source-*`). States are expressed with **attributes** (`data-decision`, `data-active`, `data-state`, `data-status`, `aria-pressed`, `aria-expanded`) rather than extra class names. The markup stays semantic, the tests can query the same attributes, and a new state means one new selector.

### Layout: fit to the window

```css
#root { height: 100dvh; display: flex; flex-direction: column; }        /* the page never scrolls */
.workbench { flex: 1; min-height: 0; position: relative; display: grid;
             grid-template-columns: minmax(0, 1.03fr) minmax(0, 1fr); gap: 20px; }
.workbench.asking { grid-template-columns: minmax(0, 1.03fr) minmax(0, 1fr) minmax(300px, 0.82fr); }
.paper-scroll, .fields-scroll { overflow: auto; flex: 1; min-height: 0; overscroll-behavior: contain; }
```

`min-height: 0` on the flex and grid children is what lets the inner panes scroll instead of stretching the page. `position: relative` on the workbench is the coordinate origin for the connector's SVG.

### The colour language in CSS

| State | Sentence (`mark[role="button"]`) | Selected sentence | Row edge (`.field[data-decision]`) | Arrow stroke |
| --- | --- | --- | --- | --- |
| To judge | `#fdf9e8`, underline `#efe3b6` | `#faf0cd`, `#d8bd68` | — | `#dcc27a` |
| Accepted | `#f1f8f3`, `#c3e0cc` | `#e3f1e7`, `#7db590` | green inset | `#94c7a3` |
| Edited | `#f5f3fc`, `#d2cbef` | `#ebe7f8`, `#9d91d6` | `#c2b9ea` inset | `#b2a8e2` |
| Rejected | `#fcf2f0`, `#efcbc4` | `#f8e5e1`, `#d69085` | red inset | `#e0a99f` |

The underline is an inset `box-shadow` with `box-decoration-break: clone`, so it repeats on every line of a wrapped sentence. The selected state is "the same colour, one step stronger", never a different hue, so the decision colour is always readable.

**Quiet mode** (`.workbench.quiet`, Highlights off) removes the background and underline of every sentence except the selected field's, and fades the other superscripts to 35% opacity. `App` also stops rendering `Connector`.

### Breakpoints and accessibility

| Width | Change |
| --- | --- |
| ≤ 1250 px | With the assistant open, back to two columns; the assistant spans the full width below, 70% of the viewport tall |
| ≤ 900 px | Tighter padding; field rows drop the chevron column |
| ≤ 700 px | One column; panes take their natural height and the page scrolls; the connector hides itself because the panes no longer sit side by side |

`prefers-reduced-motion` stops the chat caret's blinking. Interactive marks have `role="button"`, `tabIndex={0}` and Enter/Space handlers. Buttons that toggle carry `aria-pressed` or `aria-expanded`. Live regions (`role="status"`, `aria-live`) announce loading, streaming and passage navigation.

---

## 4.11 UI tests

| File | What it checks |
| --- | --- |
| `App.test.tsx` | Loading and empty library states; the reason for a case-free document; retry after a failed load; saving through the API updates progress; the catalog-drift banner; a transcribed scan and its link; a signed case is locked and names the signer; the highlights switch is remembered |
| `Source.test.tsx` | Every cited passage is highlighted while a later citation is targeted; code-point addressing; clicking a quote selects its field |
| `Fields.test.tsx` | Conflicts and unknowns appear under Needs attention and keep their alternatives; a catalog field missing from the extraction is shown |
| `FieldEditor.test.tsx` | A typed number is submitted for an added catalog field |
| `ReviewFlow.test.tsx` | The slim strip with plain-language checks and progress; the sign summary and agreement; passage superscripts select their field; evidence colours once all its fields are decided; the strongest decision wins |
| `AskPanel.test.tsx` | Live writing, then linked chips and follow-ups; a refusal inside the stream and an HTTP error before it; event parsing with a partial tail; outlining a cited passage outside any field's evidence; a guarded refusal is excluded from history |
| `Comparison.test.tsx` | Both reports are compared and the table can filter to differences |

The tests stub `fetch` with small fake responses and render real components in jsdom. Where jsdom lacks a browser feature, the test or the component provides a small fallback: `localStorage` is stubbed with `vi.stubGlobal`, and `<dialog>` falls back to the `open` attribute.

---

## 4.12 Adding a UI feature, the right way

1. Create `ui/Name.tsx` exporting one component with typed props. Read data through `types.ts` helpers, and take any field knowledge from the `catalog` prop, never from a hard-coded ID.
2. Create `ui/Name.test.tsx` beside it (render, act, assert on roles and text).
3. Render it from `App.tsx`, passing what it needs. Do not change other components' props.
4. Style it under a new class prefix at the end of `style.css`, using `data-*` attributes for states.
5. Run `npm test`, `npx tsc --noEmit`, `npm run build`, refresh the browser, then run `npm run verify`.
