import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, MessageSquareText, Quote, X } from "lucide-react";
import type { Field, FieldSpec, Span } from "./types";

export interface Citation extends Span {
  passage?: number;
}
interface Answer {
  answer: string;
  citations: Citation[];
  dropped: number;
  model: string;
  recorded: boolean;
}
interface Turn {
  question: string;
  about: string;
  answer?: Answer;
  error?: string;
}
interface Props {
  documentId: string;
  caseIndex?: number;
  caseLabel?: string;
  spec?: FieldSpec;
  field?: Field;
  cited?: Span;
  onCite: (span: Span) => void;
  close: () => void;
}

interface Suggestion {
  text: string;
  wholeReport?: boolean;
}
/** Suggested questions come from the selected field's catalog label and status. */
export function suggestions(spec?: FieldSpec, field?: Field): Suggestion[] {
  const whole = {
    text: "Summarize this report in three sentences.",
    wholeReport: true,
  };
  if (!spec || !field) return [whole];
  const label = spec.label;
  const about = (...texts: string[]) => [...texts.map((text) => ({ text })), whole];
  if (field.notEvaluated) return about(`Does the report state ${label}?`);
  if (field.status === "conflict")
    return about(`What are the conflicting values for ${label}?`);
  if (field.status === "unknown")
    return about(
      `Why is ${label} unknown?`,
      `Does the report state ${label} anywhere?`,
    );
  return about(
    `Does anything in the report contradict this ${label}?`,
    `What should I double-check before accepting ${label}?`,
  );
}

export function AskPanel({
  documentId,
  caseIndex,
  caseLabel,
  spec,
  field,
  cited,
  onCite,
  close,
}: Props) {
  const [status, setStatus] = useState<{ live: boolean; model?: string }>();
  const [thread, setThread] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [scoped, setScoped] = useState(true);
  const [pending, setPending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/assistant", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => !controller.signal.aborted && setStatus(s))
      .catch(() => !controller.signal.aborted && setStatus({ live: false }));
    return () => controller.abort();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [thread, pending]);
  const fieldScope = scoped && spec && caseIndex !== undefined;
  async function ask(question: string, wholeReport = false) {
    const text = question.trim();
    if (!text || pending) return;
    const useField = !wholeReport && fieldScope;
    const about = useField
      ? `${spec!.label} · ${caseLabel ?? "Case " + (caseIndex! + 1)}`
      : "Whole report";
    setThread((t) => [...t, { question: text, about }]);
    setDraft("");
    setPending(true);
    let turn: Turn = { question: text, about };
    try {
      const response = await fetch(
        `/api/documents/${encodeURIComponent(documentId)}/ask`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: text,
            caseIndex: useField ? caseIndex : null,
            fieldId: useField ? spec!.id : null,
          }),
        },
      );
      const body = await response.json().catch(() => null);
      turn = response.ok
        ? { ...turn, answer: body as Answer }
        : {
            ...turn,
            error: body?.message ?? `Request failed (HTTP ${response.status})`,
          };
    } catch {
      turn = { ...turn, error: "The desk could not reach the server." };
    } finally {
      setThread((t) => [...t.slice(0, -1), turn]);
      setPending(false);
    }
  }
  return (
    <section className="panel ask-panel" aria-label="Ask the report">
      <div className="panel-title">
        <span className="tile">
          <MessageSquareText size={18} />
        </span>
        <h2>Ask the report</h2>
        <button
          className="icon-button ask-close"
          aria-label="Close the assistant"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      <div className="ask-status" role="status">
        <i data-live={!!status?.live} />
        {status === undefined
          ? "Checking the model…"
          : status.live
            ? `Live · ${status.model}`
            : "Offline · recorded answers only"}
      </div>
      <div className="ask-thread">
        {thread.length === 0 && (
          <div className="ask-intro">
            <p>
              Ask about this report. Answers come only from its numbered
              passages and cite them, so you can check each one on the left.
            </p>
            <p className="ask-caution">
              The assistant can be wrong and never changes a field. Your review
              decision stays yours.
            </p>
          </div>
        )}
        {thread.map((t, i) => (
          <article className="ask-turn" key={i}>
            <p className="ask-question">
              <span>{t.about}</span>
              {t.question}
            </p>
            {t.answer ? (
              <div className="ask-answer">
                <p>{t.answer.answer}</p>
                {t.answer.citations.length > 0 && (
                  <ul aria-label="Cited passages">
                    {t.answer.citations.map((c) => (
                      <li key={c.start}>
                        <button
                          aria-pressed={
                            cited?.start === c.start && cited?.end === c.end
                          }
                          onClick={() => onCite(c)}
                        >
                          <Quote size={11} />
                          {c.passage ? <b>¶{c.passage}</b> : null}
                          <span>{c.quote}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {t.answer.dropped > 0 && (
                  <p className="ask-meta">
                    {t.answer.dropped} citation
                    {t.answer.dropped === 1 ? "" : "s"} could not be located in
                    the report and {t.answer.dropped === 1 ? "was" : "were"}{" "}
                    removed.
                  </p>
                )}
                <p className="ask-meta">
                  {t.answer.recorded ? "Recorded answer" : "Live answer"} ·{" "}
                  {t.answer.model}
                </p>
              </div>
            ) : t.error ? (
              <p role="alert" className="ask-error">
                {t.error}
              </p>
            ) : (
              <p className="ask-meta" aria-live="polite">
                Reading the report…
              </p>
            )}
          </article>
        ))}
        <div ref={end} />
      </div>
      <div className="ask-compose">
        <div className="ask-chips">
          {suggestions(fieldScope ? spec : undefined, field).map((q) => (
            <button
              key={q.text}
              disabled={pending}
              onClick={() => ask(q.text, q.wholeReport)}
            >
              {q.text}
            </button>
          ))}
        </div>
        {spec && caseIndex !== undefined && (
          <label className="ask-scope">
            <input
              type="checkbox"
              checked={scoped}
              onChange={(e) => setScoped(e.target.checked)}
            />
            About {spec.label}
          </label>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
        >
          <textarea
            aria-label="Question"
            value={draft}
            maxLength={500}
            rows={2}
            placeholder="Ask a question about this report"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(draft);
              }
            }}
          />
          <button
            className="solid"
            type="submit"
            aria-label="Send question"
            disabled={pending || !draft.trim()}
          >
            <CornerDownLeft size={15} />
          </button>
        </form>
      </div>
    </section>
  );
}
