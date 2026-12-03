import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Ban,
  CornerDownLeft,
  CornerDownRight,
  MessageSquareText,
  ShieldAlert,
  Square,
  TextQuote,
  X,
} from "lucide-react";
import type { Field, FieldSpec, Span } from "./types";

export interface Citation extends Span {
  passage?: number;
}
/**
 * The server's final answer: the text with [n] citations, the resolved
 * passages, suggested follow-ups, and any guardrail that applied.
 */
export interface Answer {
  answer: string;
  citations: Citation[];
  dropped: number;
  unresolved?: number[];
  unverified?: string[];
  followups?: string[];
  guard?: "out_of_scope" | "uncited";
  model: string;
  recorded: boolean;
}
interface Scope {
  caseIndex: number | null;
  fieldId: string | null;
}
/**
 * One question in the thread: what was asked and about which field, the text
 * streamed so far, and the final answer or error.
 */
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

interface Rich {
  answer?: Answer;
  cited?: Span;
  onCite: (span: Span) => void;
}
const INLINE = /(\*\*[^*\n]+\*\*|==[^=\n]+==|\[\d+(?:\s*,\s*\d+)*\])/g;

/** **bold**, ==highlight== and [n] passage chips. Everything else stays plain text. */
function Inline({ text, answer, cited, onCite }: Rich & { text: string }) {
  const byPassage = new Map(
    (answer?.citations ?? []).map((c) => [c.passage, c]),
  );
  return (
    <>
      {text.split(INLINE).map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part))
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (/^==[^=]+==$/.test(part))
          return (
            <span key={i} className="ask-hl">
              {part.slice(2, -2)}
            </span>
          );
        const ref = /^\[([\d,\s]+)\]$/.exec(part);
        if (!ref) return <Fragment key={i}>{part}</Fragment>;
        return (
          <Fragment key={i}>
            {ref[1].split(",").map((n) => {
              const passage = Number(n.trim());
              const c = byPassage.get(passage);
              if (!answer)
                return (
                  <span key={n} className="ref-chip pending">
                    <TextQuote size={10} />
                    {passage}
                  </span>
                );
              return c ? (
                <button
                  key={n}
                  className="ref-chip"
                  aria-label={`Passage ${passage}`}
                  aria-pressed={
                    cited?.start === c.start && cited?.end === c.end
                  }
                  title={c.quote}
                  onClick={() => onCite(c)}
                >
                  <TextQuote size={10} />
                  {passage}
                </button>
              ) : (
                <span
                  key={n}
                  className="ref-chip missing"
                  title="Not found in the report, so not linked"
                >
                  {passage}?
                </span>
              );
            })}
          </Fragment>
        );
      })}
    </>
  );
}

/** Paragraphs and "- " bullet lists, each line rendered with {@link Inline}. */
function RichText({ text, ...rich }: Rich & { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length)
      blocks.push(
        <ul key={blocks.length}>
          {bullets.map((b, i) => (
            <li key={i}>
              <Inline text={b} {...rich} />
            </li>
          ))}
        </ul>,
      );
    bullets = [];
  };
  for (const line of text.split("\n")) {
    const bullet = /^\s*[-•*]\s+(.*)$/.exec(line);
    if (bullet) bullets.push(bullet[1]);
    else {
      flush();
      if (line.trim())
        blocks.push(
          <p key={blocks.length}>
            <Inline text={line} {...rich} />
          </p>,
        );
    }
  }
  flush();
  return <div className="ask-text">{blocks}</div>;
}

/**
 * The "Ask the report" column: a short conversation about the open report.
 * Answers are written out as they stream, cite passages as clickable chips, and
 * end with suggested follow-up questions.
 */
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
  const [status, setStatus] = useState<{ live: boolean }>();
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
      .then((s) => !abort.signal.aborted && setStatus({ live: !!s.live }))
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
  /** Applies a change to the newest turn. */
  const update = (patch: (t: Turn) => Turn) =>
    setThread((all) => [...all.slice(0, -1), patch(all[all.length - 1])]);

  /**
   * Sends a question with up to three earlier answered turns, then reads the
   * server-sent events: `delta` text as it arrives, then the final `done`
   * answer, or an `error`.
   */
  async function ask(question: string, scope: Scope, about: string) {
    const text = question.trim();
    if (!text || pending) return;
    const history = thread
      .filter((t) => t.answer && !t.answer.guard)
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

  /**
   * Asks about the selected field, or about the whole report when the scope is
   * off or the question is a whole-report one.
   */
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
          ? "Connecting…"
          : status.live
            ? "Live"
            : "Offline · recorded answers"}
        {thread.length > 0 && !pending && (
          <button className="ask-clear" onClick={() => setThread([])}>
            New conversation
          </button>
        )}
      </div>
      <div className="ask-thread" aria-live="polite">
        {thread.length === 0 && (
          <div className="ask-intro">
            <p>Ask about this report. Every answer cites its passages.</p>
            <p className="ask-caution">Advisory only. It never changes a field.</p>
          </div>
        )}
        {thread.map((t, i) => {
          const a = t.answer;
          return (
            <article className="ask-turn" key={i}>
              <p className="ask-question">
                <span>{t.about}</span>
                {t.question}
              </p>
              {a?.guard ? (
                <div className="ask-answer guarded" data-guard={a.guard}>
                  {a.guard === "out_of_scope" ? (
                    <Ban size={14} />
                  ) : (
                    <ShieldAlert size={14} />
                  )}
                  <p>{a.answer}</p>
                </div>
              ) : a || t.live ? (
                <div className="ask-answer" data-streaming={!a}>
                  <RichText
                    text={a?.answer ?? t.live}
                    answer={a}
                    cited={cited}
                    onCite={onCite}
                  />
                  {!a && !t.error && !t.stopped && (
                    <span className="ask-caret" aria-hidden="true" />
                  )}
                  {a?.unverified?.length ? (
                    <p className="ask-warning">
                      <ShieldAlert size={12} />
                      Not found in the report: {a.unverified.join(", ")}. Check
                      before relying on it.
                    </p>
                  ) : null}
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
              {t === last && a?.followups?.length ? (
                <div
                  className="ask-followups"
                  aria-label="Suggested follow-ups"
                >
                  {a.followups.map((q) => (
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
          );
        })}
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
