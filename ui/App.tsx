import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  FileStack,
  FileText,
  FolderOpen,
  Keyboard,
  Layers3,
  ListFilter,
  PanelRight,
  ScanText,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { Source } from "./Source";
import { Fields } from "./Fields";
import type { Catalog, Detail, Review, Summary, Value } from "./types";
import { needsAttention } from "./types";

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
const describe = (err: unknown) =>
  err instanceof Error ? err.message : "Request failed";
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
  const [dialog, setDialog] = useState<"library" | "keys" | null>(null),
    [search, setSearch] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog]);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setReady(false);
    Promise.all([
      request<Catalog>("/api/catalog", { signal: controller.signal }),
      request<Summary[]>("/api/documents", { signal: controller.signal }),
    ])
      .then(([cat, list]) => {
        if (controller.signal.aborted) return;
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
          select(Object.keys(d.extraction.cases[0]?.fields ?? {})[0] ?? "");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(describe(e));
      });
    return () => controller.abort();
  }, [id, retry]);
  const patient = data?.extraction.cases[patientNo];
  const visible =
    catalog?.fields.filter(
      (s) =>
        patient?.fields[s.id] &&
        (!attention || needsAttention(patient.fields[s.id])),
    ) ?? [];
  const riskCount = Object.values(patient?.fields ?? {}).filter(
    needsAttention,
  ).length;
  const index = docs.findIndex((d) => d.id === id);
  const total = (data?.extraction.cases ?? []).reduce(
    (n, c) => n + Object.keys(c.fields).length,
    0,
  );
  const reviewed = Object.keys(data?.reviews ?? {}).length;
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
  async function save(action: Review["action"], value?: Value) {
    if (!data || !patient || !selected || busy) return false;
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
  const switchCase = (n: number) => {
    setPatientNo(n);
    setAttention(false);
    select(catalog?.fields[0]?.id ?? "");
  };
  const switchFilter = (risk: boolean) => {
    setAttention(risk);
    if (!patient) return;
    const choices =
      catalog?.fields.filter(
        (s) =>
          patient.fields[s.id] &&
          (!risk || needsAttention(patient.fields[s.id])),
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
            onClick={() => {
              setSearch("");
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
            <div className="eyebrow">
              <span className="live-dot" />
              REVIEW WORKSPACE
            </div>
            <h1>Case review</h1>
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
                  setSearch("");
                  setDialog("library");
                }}
              >
                <FileStack size={15} />
                {id}
                <span>/ {docs.length} reports</span>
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
            <div className="workbench">
              <section className="panel source-panel">
                <div className="panel-title">
                  <span className="tile">
                    <BookOpen size={18} />
                  </span>
                  <h2>Source document</h2>
                  <span className="filetype">{data.text ? "TXT" : "PDF"}</span>
                </div>
                <div className="source-meta">
                  <FileText size={14} />
                  <b>{id}</b>
                  <span> / </span>
                  {data.text ? "Original report" : "Scanned document"}
                </div>
                <div className="paper-scroll">
                  {data.text ? (
                    <Source
                      text={data.text}
                      fields={patient?.fields ?? {}}
                      selected={selected}
                      onSelect={(k) => pickField(k, true)}
                    />
                  ) : (
                    <div className="empty">
                      <ScanText />
                      <h3>Image-only report</h3>
                      <p>No text transcript is available.</p>
                    </div>
                  )}
                </div>
                <div className="source-footer">
                  <span className="legend-mark" />
                  Selected evidence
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
            </div>
          )
        )}
      </main>
      <dialog
        ref={modal}
        onCancel={() => setDialog(null)}
        onClick={(e) => {
          if (e.target === modal.current) setDialog(null);
        }}
        aria-label={
          dialog === "keys" ? "Keyboard shortcuts" : "Document library"
        }
      >
        <div className="dialog-header">
          <h2>
            {dialog === "keys" ? "Keyboard shortcuts" : "Document library"}
          </h2>
          <button aria-label="Close dialog" onClick={() => setDialog(null)}>
            <X size={17} />
          </button>
        </div>
        {dialog === "keys" ? (
          <div className="keys">
            {[
              ["J", "Next field"],
              ["K", "Previous field"],
              ["A", "Accept selected field"],
              ["R", "Reject selected field"],
              ["?", "Show shortcuts"],
            ].map(([k, t]) => (
              <p key={k}>
                <kbd>{k}</kbd>
                {t}
              </p>
            ))}
          </div>
        ) : (
          <>
            <label className="search">
              <Search size={16} />
              <input
                placeholder="Find a report…"
                aria-label="Find a report"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="doc-list">
              {docs
                .filter((d) =>
                  (d.id + " " + d.title)
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((d) => (
                  <button
                    key={d.id}
                    disabled={busy}
                    onClick={() => {
                      setId(d.id);
                      setDialog(null);
                    }}
                  >
                    <b>{d.id}</b>
                    <span>
                      {d.title}
                      <small>
                        {d.caseCount} {d.caseCount === 1 ? "case" : "cases"} ·{" "}
                        {d.reviewed} reviewed
                      </small>
                    </span>
                    {id === d.id && <Check size={16} />}
                  </button>
                ))}
              {!docs.some((d) =>
                (d.id + " " + d.title)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              ) && <p>No matching reports.</p>}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
