import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Eye,
  EyeOff,
  ChevronDown,
  FileStack,
  FileText,
  FolderOpen,
  Keyboard,
  Layers3,
  ListFilter,
  MessageSquareText,
  PanelRight,
  ScanText,
  ShieldCheck,
} from "lucide-react";
import { Source } from "./Source";
import { WorkspaceDialog, type DialogName } from "./WorkspaceDialog";
import type { Pair } from "./Comparison";
import { Fields } from "./Fields";
import { AskPanel } from "./AskPanel";
import { ReviewFlow } from "./ReviewFlow";
import { Connector } from "./Connector";
import type { Catalog, Detail, Review, Span, Summary, Value } from "./types";
import { fieldFor, needsAttention } from "./types";

/**
 * Calls the API and parses its JSON reply. A failed request throws an Error
 * carrying the server's message, so the desk can show the real reason.
 */
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      body?.message ?? `Request failed (HTTP ${response.status})`,
    );
  }
  return response.json();
}
/** A readable message for anything that was thrown. */
const describe = (err: unknown) =>
  err instanceof Error ? err.message : "Request failed";
/**
 * The review desk. Loads the catalog, the report list and the duplicate pairs,
 * then the selected report's detail; holds the selection, filter and dialog
 * state; and saves decisions and sign-offs through the REST API. Everything
 * else on screen is derived from that state on each render.
 */
export function App() {
  const [catalog, setCatalog] = useState<Catalog>(),
    [docs, setDocs] = useState<Summary[]>([]);
  const [id, setId] = useState(""),
    [data, setData] = useState<Detail>(),
    [patientNo, setPatientNo] = useState(0);
  const [selected, select] = useState(""),
    [attention, setAttention] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [saveError, setSaveError] = useState(""),
    [ready, setReady] = useState(false),
    [retry, setRetry] = useState(0);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [asking, setAsking] = useState(false),
    [cited, setCited] = useState<Span>();
  const activePair = pairs.find((p) => p.document_ids.includes(id));
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setReady(false);
    Promise.all([
      request<Catalog>("/api/catalog", { signal: controller.signal }),
      request<Summary[]>("/api/documents", { signal: controller.signal }),
      request<{ groups: Pair[] }>("/api/duplicates", {
        signal: controller.signal,
      }),
    ])
      .then(([cat, list, duplicates]) => {
        if (controller.signal.aborted) return;
        setPairs(duplicates.groups ?? []);
        setCatalog(cat);
        setDocs(list);
        setId((cur) =>
          list.some((d) => d.id === cur) ? cur : (list[0]?.id ?? ""),
        );
        setReady(true);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(describe(e));
      });
    return () => controller.abort();
  }, [retry]);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setData(undefined);
    setSaveError("");
    setError("");
    setPatientNo(0);
    setAttention(false);
    select("");
    request<Detail>("/api/documents/" + encodeURIComponent(id), {
      signal: controller.signal,
    })
      .then((d) => {
        if (!controller.signal.aborted) {
          setData(d);
          const entries = Object.entries(d.extraction.cases[0]?.fields ?? {});
          select(
            (entries.find(([, field]) => field.provenance?.length) ??
              entries[0])?.[0] ?? "",
          );
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(describe(e));
      });
    return () => controller.abort();
  }, [id, retry]);
  const patient = data?.extraction.cases[patientNo];
  const [passageIndex, setPassageIndex] = useState(0);
  const passageCount = patient?.fields[selected]?.provenance?.length ?? 0;
  useEffect(() => {
    setPassageIndex(0);
    setCited(undefined);
  }, [id, patientNo, selected]);
  const selectedSpec = catalog?.fields.find((s) => s.id === selected);
  /** Catalog fields shown under the current filter, in catalog order. */
  const visible =
    (patient &&
      catalog?.fields.filter(
        (s) => !attention || needsAttention(fieldFor(patient, s)),
      )) ||
    [];
  /**
   * How many fields need attention: not extracted, or below high confidence.
   */
  const riskCount =
    (patient &&
      catalog?.fields.filter((s) => needsAttention(fieldFor(patient, s)))
        .length) ||
    0;
  /**
   * Labels of catalog fields missing from the extraction (the catalog changed
   * after the run).
   */
  const notEvaluated = new Set(
    (data?.extraction.cases ?? []).flatMap((c) =>
      (catalog?.fields ?? [])
        .filter((s) => !c.fields[s.id])
        .map((s) => s.label),
    ),
  );
  const extractedWith = data?.extraction.catalog_version;
  const catalogDrift =
    notEvaluated.size > 0 ||
    (!!extractedWith && !!catalog && extractedWith !== catalog.catalog_version);
  const index = docs.findIndex((d) => d.id === id);
  const total = (data?.extraction.cases ?? []).reduce(
    (n, c) => n + Object.keys(c.fields).length,
    0,
  );
  const reviewed = Object.keys(data?.reviews ?? {}).length;
  /**
   * Selects a field. When the selection comes from the report or the keyboard,
   * its row is scrolled into view, and the attention filter is cleared if it
   * would hide that row.
   */
  function pickField(key: string, fromPaper = false) {
    if (fromPaper && patient && !needsAttention(patient.fields[key]))
      setAttention(false);
    select(key);
    if (fromPaper)
      requestAnimationFrame(() =>
        document
          .getElementById("field-" + key)
          ?.scrollIntoView({ block: "nearest", behavior: "instant" }),
      );
  }
  const signoff = patient && data?.signoffs?.[String(patient.case_index)];
  const bench = useRef<HTMLDivElement>(null);
  const [highlights, setHighlights] = useState(
    () => globalThis.localStorage?.getItem("folio.highlights") !== "off",
  );
  /** Turns highlight colours and arrows on or off and remembers the choice. */
  const toggleHighlights = () =>
    setHighlights((on) => {
      globalThis.localStorage?.setItem("folio.highlights", on ? "off" : "on");
      return !on;
    });
  /**
   * The selected case's decisions keyed by field ID, used to colour the report.
   */
  const decisions = Object.fromEntries(
    Object.entries(data?.reviews ?? {})
      .filter(([key]) => patient && key.startsWith(patient.case_index + "/"))
      .map(([key, review]) => [key.slice(key.indexOf("/") + 1), review.action]),
  );
  /**
   * Signs the selected case under the reviewer's name. Returns true when the
   * server accepted the sign-off.
   */
  async function sign(reviewer: string) {
    if (!data || !patient || busy) return false;
    const sourceId = data.id;
    setBusy(true);
    setSaveError("");
    try {
      const signoffs = await request<Detail["signoffs"]>(
        `/api/documents/${encodeURIComponent(sourceId)}/cases/${patient.case_index}/sign`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: data.revision, reviewer }),
        },
      );
      setData((d) => (d?.id === sourceId ? { ...d, signoffs } : d));
      setDocs((list) =>
        list.map((d) =>
          d.id === sourceId
            ? { ...d, signed: Object.keys(signoffs ?? {}).length }
            : d,
        ),
      );
      return true;
    } catch (e) {
      setSaveError(describe(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  /**
   * Saves a decision for the selected field. It sends the report revision and
   * the decision the reviewer last saw, so a stale page gets a 409 instead of
   * overwriting someone else's change; the server's reply then replaces the
   * local decisions. Returns true when saved.
   */
  async function save(action: Review["action"], value?: Value) {
    if (!data || !patient || !selected || busy) return false;
    if (signoff) {
      setSaveError("This case is signed, so its decisions are locked.");
      return false;
    }
    if (!patient.fields[selected]) {
      setSaveError(
        "This field is not in the extraction yet. Replay with the active catalog, then review it.",
      );
      return false;
    }
    const key = patient.case_index + "/" + selected;
    const sourceId = data.id;
    setBusy(true);
    setSaveError("");
    try {
      const reviews = await request<Record<string, Review>>(
        `/api/documents/${encodeURIComponent(sourceId)}/cases/${patient.case_index}/fields/${encodeURIComponent(selected)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            value,
            revision: data.revision,
            previous: data.reviews[key] ?? null,
          }),
        },
      );
      setData((d) => (d?.id === sourceId ? { ...d, reviews } : d));
      setDocs((list) =>
        list.map((d) =>
          d.id === sourceId
            ? { ...d, reviewed: Object.keys(reviews).length }
            : d,
        ),
      );
      return true;
    } catch (e) {
      setSaveError(describe(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    /**
     * Keyboard shortcuts: J and K move between visible fields, A accepts, R
     * rejects, ? shows help. Ignored while typing, saving or in a dialog.
     */
    const press = (e: KeyboardEvent) => {
      if (
        dialog ||
        busy ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      const at = visible.findIndex((f) => f.id === selected);
      if ((e.key === "j" || e.key === "k") && visible.length) {
        e.preventDefault();
        pickField(
          visible[
            (at + (e.key === "j" ? 1 : -1) + visible.length) % visible.length
          ].id,
          true,
        );
      }
      if (e.key === "a" && selected) void save("accepted");
      if (e.key === "r" && selected) void save("rejected");
      if (e.key === "?") setDialog("keys");
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  /** Shows another patient of the same report and selects its first field. */
  const switchCase = (n: number) => {
    setPatientNo(n);
    setAttention(false);
    select(catalog?.fields[0]?.id ?? "");
  };
  /**
   * Switches between all fields and fields needing attention, keeping a visible
   * field selected.
   */
  const switchFilter = (risk: boolean) => {
    setAttention(risk);
    if (!patient) return;
    const choices =
      catalog?.fields.filter(
        (s) => !risk || needsAttention(fieldFor(patient, s)),
      ) ?? [];
    if (!choices.some((s) => s.id === selected)) select(choices[0]?.id ?? "");
  };
  return (
    <>
      <header className="top">
        <div className="brand">
          <span>
            <Layers3 size={22} />
          </span>
          Folio
        </div>
        <span className="divider" />
        <span className="product">Case intake</span>
        <div className="top-actions">
          <button
            aria-pressed={asking}
            onClick={() => {
              setAsking((open) => !open);
              setCited(undefined);
            }}
          >
            <MessageSquareText size={16} />
            Ask the report
          </button>
          {activePair && (
            <button onClick={() => setDialog("compare")}>
              Compare reports
            </button>
          )}
          <button
            onClick={() => {
              setDialog("library");
            }}
          >
            <FolderOpen size={16} />
            Document library
          </button>
          <button
            className="icon-button"
            aria-label="Keyboard shortcuts"
            onClick={() => setDialog("keys")}
          >
            <Keyboard size={18} />
          </button>
        </div>
      </header>
      <main>
        <div className="heading">
          <div>
            <h1>Case review</h1>
            {data && <p className="report-title">{data.title}</p>}
          </div>
          {docs.length > 0 && (
            <div className="navigator">
              <button
                aria-label="Previous document"
                disabled={index <= 0 || busy}
                onClick={() => setId(docs[index - 1].id)}
              >
                <ArrowLeft />
              </button>
              <button
                className="choose"
                onClick={() => {
                  setDialog("library");
                }}
              >
                <FileStack size={15} />
                {id}
                <span>
                  / {docs.length} {docs.length === 1 ? "report" : "reports"}
                </span>
                <ChevronDown size={13} />
              </button>
              <button
                aria-label="Next document"
                disabled={index >= docs.length - 1 || busy}
                onClick={() => setId(docs[index + 1].id)}
              >
                <ArrowRight />
              </button>
            </div>
          )}
        </div>
        {error ? (
          <div role="alert" className="empty">
            <h2>Couldn’t load the workspace</h2>
            <p>{error}</p>
            <button onClick={() => setRetry((v) => v + 1)}>Try again</button>
          </div>
        ) : !ready || (!data && id) ? (
          <div role="status" className="empty">
            Loading case files…
          </div>
        ) : !docs.length ? (
          <div className="empty">
            <FolderOpen />
            <h2>No reports to review</h2>
            <p>Run extraction or replay to populate the document library.</p>
          </div>
        ) : (
          data &&
          catalog && (
            <>
              {patient && (
                <ReviewFlow
                  key={data.id + "-" + patientNo}
                  documentId={data.id}
                  title={data.title}
                  catalog={catalog}
                  patient={patient}
                  checks={data.checks?.[patientNo] ?? []}
                  reviews={data.reviews}
                  signoff={signoff || undefined}
                  provenance={`Extracted by ${data.extraction.model ?? "the model"} · catalog ${data.extraction.catalog_version ?? catalog.catalog_version}`}
                  busy={busy}
                  sign={sign}
                />
              )}
              <div
                className={
                  "workbench" +
                  (asking ? " asking" : "") +
                  (highlights ? "" : " quiet")
                }
                ref={bench}
              >
                {highlights && (
                  <Connector
                    root={bench}
                    selected={selected}
                    redraw={[
                      id,
                      patientNo,
                      passageIndex,
                      attention,
                      asking,
                      cited?.start,
                      Object.keys(data.reviews).length,
                    ].join("|")}
                  />
                )}
                <section className="panel source-panel">
                  <div className="panel-title">
                    <span className="tile">
                      <BookOpen size={18} />
                    </span>
                    <h2>Source document</h2>
                    <button
                      className="highlight-toggle"
                      aria-pressed={highlights}
                      title={
                        highlights
                          ? "Hide the highlight colours and arrows"
                          : "Show the highlight colours and arrows"
                      }
                      onClick={toggleHighlights}
                    >
                      {highlights ? <Eye size={13} /> : <EyeOff size={13} />}
                      Highlights {highlights ? "on" : "off"}
                    </button>
                    <span className="filetype">{data.format}</span>
                  </div>
                  <div className="source-meta">
                    <FileText size={14} />
                    <b>{id}</b>
                    <span> / </span>
                    {data.format === "PDF"
                      ? data.transcribed
                        ? "Machine transcription of a scan"
                        : "Scanned document"
                      : "Original report"}
                    {data.transcribed && (
                      <a
                        className="scan-link"
                        href={`/api/documents/${encodeURIComponent(data.id)}/original`}
                        target="_blank"
                        rel="noreferrer"
                        title="A vision model transcribed this scan. Compare quotes with the original before accepting."
                      >
                        Open the scan
                      </a>
                    )}
                    {data.extraction.flags.includes(
                      "embedded_instruction_ignored",
                    ) && (
                      <span
                        className="excluded-note"
                        title="A paragraph addressed to automated systems was excluded from the model input. The original report is displayed below."
                      >
                        Instruction excluded
                      </span>
                    )}
                  </div>
                  <div className="paper-scroll">
                    {data.text ? (
                      <Source
                        text={data.text}
                        fields={patient?.fields ?? {}}
                        selected={selected}
                        passageIndex={passageIndex}
                        cited={cited}
                        passages={data.passages}
                        decisions={decisions}
                        onSelect={(k) => pickField(k, true)}
                      />
                    ) : (
                      <div className="empty">
                        <ScanText />
                        <h3>
                          {data.format === "PDF"
                            ? "Image-only report"
                            : "No readable text"}
                        </h3>
                        <p>No text transcript is available.</p>
                      </div>
                    )}
                  </div>
                  <div className="source-footer">
                    <span className="legend-mark" />
                    To judge
                    <span className="legend-mark accepted" />
                    Accepted
                    <span className="legend-mark edited" />
                    Edited
                    <span className="legend-mark rejected" />
                    Rejected
                    {passageCount > 1 && (
                      <div className="passage-nav">
                        <button
                          aria-label="Previous evidence passage"
                          disabled={passageIndex === 0}
                          onClick={() =>
                            setPassageIndex((i) => Math.max(0, i - 1))
                          }
                        >
                          <ArrowLeft size={12} />
                        </button>
                        <span aria-live="polite">
                          {passageIndex + 1} of {passageCount}
                        </span>
                        <button
                          aria-label="Next evidence passage"
                          disabled={passageIndex >= passageCount - 1}
                          onClick={() =>
                            setPassageIndex((i) =>
                              Math.min(passageCount - 1, i + 1),
                            )
                          }
                        >
                          <ArrowRight size={12} />
                        </button>
                      </div>
                    )}
                    <span className="source-count">
                      {Array.from(data.text).length.toLocaleString()} characters
                    </span>
                  </div>
                </section>
                <section className="panel fields-panel">
                  <div className="panel-title">
                    <span className="tile">
                      <PanelRight size={18} />
                    </span>
                    <h2>Extracted fields</h2>
                    {data.extraction.cases.length > 1 ? (
                      <select
                        aria-label="Select patient"
                        value={patientNo}
                        onChange={(e) => switchCase(Number(e.target.value))}
                      >
                        {data.extraction.cases.map((c, i) => (
                          <option key={i} value={i}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      patient && <span className="case-tag">Case 1 of 1</span>
                    )}
                  </div>
                  {patient ? (
                    <>
                      <div className="filters">
                        <button
                          aria-pressed={!attention}
                          onClick={() => switchFilter(false)}
                        >
                          All fields <b>{catalog.fields.length}</b>
                        </button>
                        <button
                          aria-pressed={attention}
                          onClick={() => switchFilter(true)}
                        >
                          <ListFilter size={14} />
                          Needs attention <b>{riskCount}</b>
                        </button>
                      </div>
                      {catalogDrift && (
                        <div role="status" className="catalog-note">
                          <b>Extraction predates the active catalog.</b>{" "}
                          {extractedWith &&
                            extractedWith !== catalog.catalog_version &&
                            `It was validated with catalog ${extractedWith}; the desk shows ${catalog.catalog_version}. `}
                          {notEvaluated.size > 0 &&
                            `Not evaluated: ${[...notEvaluated].join(", ")}. `}
                          Run replay with the active catalog to re-validate
                          every field.
                        </div>
                      )}
                      {saveError && (
                        <div role="alert" className="save-error">
                          {saveError}{" "}
                          <button onClick={() => setRetry((v) => v + 1)}>
                            Reload
                          </button>
                        </div>
                      )}
                      <div className="fields-scroll">
                        <Fields
                          key={id + "-" + patientNo}
                          catalog={catalog}
                          patient={patient}
                          selected={selected}
                          select={select}
                          attention={attention}
                          reviews={data.reviews}
                          save={save}
                          busy={busy}
                          ask={() => setAsking(true)}
                          passages={data.passages}
                          locked={!!signoff}
                        />
                      </div>
                      <div className="progress">
                        <ShieldCheck size={16} />
                        <span>
                          <b>
                            {reviewed} / {total}
                          </b>{" "}
                          reviewed
                        </span>
                        <progress
                          aria-label="Review progress"
                          value={reviewed}
                          max={total}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="empty">
                      <FileText />
                      <h3>No case to review</h3>
                      <p>
                        {data.extraction.flags
                          .map((f) => f.replaceAll("_", " "))
                          .join(" · ") ||
                          "The report did not establish the four case elements."}
                      </p>
                    </div>
                  )}
                </section>
                {asking && (
                  <AskPanel
                    key={data.id}
                    documentId={data.id}
                    caseIndex={patient?.case_index}
                    caseLabel={patient?.label}
                    spec={patient ? selectedSpec : undefined}
                    field={
                      patient && selectedSpec
                        ? fieldFor(patient, selectedSpec)
                        : undefined
                    }
                    cited={cited}
                    onCite={setCited}
                    close={() => {
                      setAsking(false);
                      setCited(undefined);
                    }}
                  />
                )}
              </div>
            </>
          )
        )}
      </main>
      {dialog && (
        <WorkspaceDialog
          name={dialog}
          catalog={catalog}
          docs={docs}
          selectedId={id}
          pairs={pairs}
          initialPair={dialog === "compare" ? activePair : undefined}
          busy={busy}
          choose={(next) => {
            setId(next);
            setDialog(null);
          }}
          close={() => setDialog(null)}
        />
      )}
    </>
  );
}
