import { Fragment, useEffect, useRef, useState } from "react";
import {
  CornerDownLeft,
  CornerDownRight,
  MessageSquareText,
  Quote,
  Square,
  X,
} from "lucide-react";
import type { Field, FieldSpec, Span } from "./types";

export interface Citation extends Span {
  passage?: number;
}
export interface Answer {
  answer: string;
  citations: Citation[];
  dropped: number;
  unresolved?: number[];
  followups?: string[];
  model: string;
  recorded: boolean;
}
interface Scope {
  caseIndex: number | null;
  fieldId: string | null;
}
interface Turn {
  question: string;
  about: string;
  scope: Scope;
  live: string;
  answer?: Answer;
  error?: string;
  stopped?: boolean;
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

const MAX_HISTORY = 3;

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
  const about = (...texts: string[]) => [
    ...texts.map((text) => ({ text })),
    whole,
  ];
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

/** Splits a server-sent event stream into complete events, keeping any partial tail. */
export function parseEvents(buffer: string): {
  events: { name: string; data: string }[];
  rest: string;
} {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  const events = blocks.flatMap((block) => {
    let name = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:"))
        data.push(line.slice(5).replace(/^ /, ""));
    }
    return data.length ? [{ name, data: data.join("\n") }] : [];
  });
  return { events, rest };
}

/** Answer text with each inline [n] or [n, m] reference turned into a passage chip. */
function AnswerText({
  text,
  answer,
  cited,
  onCite,
}: {
  text: string;
  answer?: Answer;
  cited?: Span;
  onCite: (span: Span) => void;
}) {
  const byPassage = new Map(
    (answer?.citations ?? []).map((c) => [c.passage, c]),
  );
  const parts = text.split(/(\[\d+(?:\s*,\s*\d+)*\])/g);
  return (
    <p className="ask-text">
      {parts.map((part, i) => {
        const ref = /^\[(.+)\]$/.exec(part);
        if (!ref || !answer) return <Fragment key={i}>{part}</Fragment>;
        return (
          <Fragment key={i}>
            {ref[1].split(",").map((n) => {
              const passage = Number(n.trim());
              const c = byPassage.get(passage);
              return c ? (
                <button
                  key={n}
                  className="ref-chip"
                  aria-pressed={
                    cited?.start === c.start && cited?.end === c.end
                  }
                  title={c.quote}
                  onClick={() => onCite(c)}
                >
                  ¶{passage}
                </button>
              ) : (
                <span
                  key={n}
                  className="ref-chip missing"
                  title="This citation could not be located in the report"
                >
                  ¶{passage}?
                </span>
              );
            })}
          </Fragment>
        );
      })}
    </p>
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
  const controller = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/assistant", { signal: abort.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => !abort.signal.aborted && setStatus(s))
      .catch(() => !abort.signal.aborted && setStatus({ live: false }));
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [thread]);
  const fieldScope = scoped && spec && caseIndex !== undefined;
  const update = (patch: (t: Turn) => Turn) =>
    setThread((all) => [...all.slice(0, -1), patch(all[all.length - 1])]);

  async function ask(question: string, scope: Scope, about: string) {
    const text = question.trim();
    if (!text || pending) return;
    const history = thread
      .filter((t) => t.answer)
      .slice(-MAX_HISTORY)
      .map((t) => ({ question: t.question, answer: t.answer!.answer }));
    setThread((all) => [...all, { question: text, about, scope, live: "" }]);
    setDraft("");
    setPending(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const response = await fetch(
        `/api/documents/${encodeURIComponent(documentId)}/ask/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, ...scope, history }),
          signal: abort.signal,
        },
      );
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        update((t) => ({
          ...t,
          error: body?.message ?? `Request failed (HTTP ${response.status})`,
        }));
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const parsed = parseEvents(done ? buffer + "\n\n" : buffer);
        buffer = parsed.rest;
        for (const event of parsed.events) {
          const data = JSON.parse(event.data);
          if (event.name === "delta")
            update((t) => ({ ...t, live: t.live + data.text }));
          if (event.name === "done") update((t) => ({ ...t, answer: data }));
          if (event.name === "error")
            update((t) => ({ ...t, error: data.message }));
        }
        finished = done;
      }
      update((t) =>
        t.answer || t.error
          ? t
          : { ...t, error: "The answer stream ended without a result." },
      );
    } catch {
      update((t) =>
        abort.signal.aborted
          ? { ...t, stopped: true }
          : { ...t, error: "The desk could not reach the server." },
      );
    } finally {
      controller.current = null;
      setPending(false);
    }
  }

  const askNew = (question: string, wholeReport = false) => {
    const useField = !wholeReport && fieldScope;
    ask(
      question,
      {
        caseIndex: useField ? caseIndex! : null,
        fieldId: useField ? spec!.id : null,
      },
      useField
        ? `${spec!.label} · ${caseLabel ?? "Case " + (caseIndex! + 1)}`
        : "Whole report",
    );
  };
  const last = thread[thread.length - 1];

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
        {thread.length > 0 && !pending && (
          <button className="ask-clear" onClick={() => setThread([])}>
            New conversation
          </button>
        )}
      </div>
      <div className="ask-thread" aria-live="polite">
        {thread.length === 0 && (
          <div className="ask-intro">
            <p>
              Ask about this report. Answers come only from its numbered
              passages and cite them inline, so you can check each one on the
              left. Follow-up questions keep the conversation's context.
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
            {t.answer || t.live ? (
              <div className="ask-answer" data-streaming={!t.answer}>
                <AnswerText
                  text={t.answer?.answer ?? t.live}
                  answer={t.answer}
                  cited={cited}
                  onCite={onCite}
                />
                {!t.answer && !t.error && !t.stopped && (
                  <span className="ask-caret" aria-hidden="true" />
                )}
                {t.answer && t.answer.citations.length > 0 && (
                  <ul className="ask-sources" aria-label="Cited passages">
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
                {t.answer && t.answer.dropped > 0 && (
                  <p className="ask-meta">
                    {t.answer.dropped} citation
                    {t.answer.dropped === 1 ? "" : "s"} could not be located in
                    the report and {t.answer.dropped === 1 ? "was" : "were"}{" "}
                    not linked.
                  </p>
                )}
                {t.answer && (
                  <p className="ask-meta">
                    {t.answer.recorded ? "Recorded answer" : "Live answer"} ·{" "}
                    {t.answer.model}
                  </p>
                )}
              </div>
            ) : (
              !t.error &&
              !t.stopped && (
                <p className="ask-meta">
                  Reading the report
                  <span className="ask-caret" aria-hidden="true" />
                </p>
              )
            )}
            {t.stopped && <p className="ask-meta">Stopped.</p>}
            {t.error && (
              <p role="alert" className="ask-error">
                {t.error}
              </p>
            )}
            {t === last && t.answer?.followups?.length ? (
              <div className="ask-followups" aria-label="Suggested follow-ups">
                {t.answer.followups.map((q) => (
                  <button
                    key={q}
                    disabled={pending}
                    onClick={() => ask(q, t.scope, t.about)}
                  >
                    <CornerDownRight size={12} />
                    {q}
                  </button>
                ))}
              </div>
            ) : null}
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
              onClick={() => askNew(q.text, q.wholeReport)}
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
            askNew(draft);
          }}
        >
          <textarea
            aria-label="Question"
            value={draft}
            maxLength={500}
            rows={2}
            placeholder={
              thread.some((t) => t.answer)
                ? "Ask a follow-up question"
                : "Ask a question about this report"
            }
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                askNew(draft);
              }
            }}
          />
          {pending ? (
            <button
              type="button"
              className="solid"
              aria-label="Stop the answer"
              onClick={() => controller.current?.abort()}
            >
              <Square size={13} />
            </button>
          ) : (
            <button
              className="solid"
              type="submit"
              aria-label="Send question"
              disabled={!draft.trim()}
            >
              <CornerDownLeft size={15} />
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
