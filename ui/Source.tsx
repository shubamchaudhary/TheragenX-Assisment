import { Fragment, useEffect, useMemo, useRef } from "react";
import type { Field, Span } from "./types";
import { passageOf } from "./types";

interface Props {
  text: string;
  fields: Record<string, Field>;
  selected: string;
  passageIndex?: number;
  /** A passage cited by the assistant, outlined and scrolled into view. */
  cited?: Span;
  /** Passage bounds; each cited passage gets its number as a superscript where it ends. */
  passages?: [number, number][];
  /** Reviewer decisions by field ID; evidence whose fields are all decided takes their colour. */
  decisions?: Record<string, string>;
  onSelect: (id: string) => void;
}
/**
 * The report text with every cited passage highlighted in its review colour, a
 * passage number after each cited passage, and the selected field's evidence
 * scrolled into view.
 */
export function Source({
  text,
  fields,
  selected,
  passageIndex = 0,
  cited,
  passages,
  decisions = {},
  onSelect,
}: Props) {
  /**
   * A passage stays "to judge" until every field citing it is decided, then shows the strongest
   * decision among them: rejected, then edited, then accepted.
   */
  const decisionOf = (ids: string[]) => {
    const actions = ids.map((id) => decisions[id]);
    if (!ids.length || actions.some((a) => !a)) return undefined;
    if (actions.includes("rejected")) return "rejected";
    return actions.includes("edited") ? "edited" : "accepted";
  };
  const paper = useRef<HTMLDivElement>(null);
  const selectedPassages = fields[selected]?.provenance ?? [];
  const focus = selectedPassages[passageIndex] ?? selectedPassages[0];
  /**
   * The text cut at every citation boundary. Each piece knows which fields
   * cover it, whether the assistant cited it, and which passage numbers end
   * there, so overlapping citations never need nested highlights.
   */
  const pieces = useMemo(() => {
    const chars = Array.from(text);
    const spans = Object.entries(fields).flatMap(([id, f]) =>
      (f.provenance ?? []).map((p) => ({ ...p, id })),
    );
    const bounds = cited ? [cited.start, cited.end] : [];
    const edges = [
      ...new Set([
        0,
        chars.length,
        ...bounds,
        ...spans.flatMap((s) => [s.start, s.end]),
      ]),
    ]
      .filter((n) => n >= 0 && n <= chars.length)
      .sort((a, b) => a - b);
    return edges.slice(0, -1).map((start, i) => ({
      start,
      text: chars.slice(start, edges[i + 1]).join(""),
      ids: spans
        .filter((s) => s.start <= start && s.end >= edges[i + 1])
        .map((s) => s.id),
      cited: !!cited && cited.start <= start && cited.end >= edges[i + 1],
      // Passage numbers whose cited span ends here, each with the fields citing it.
      ends: [
        ...spans
          .filter((s) => s.end === edges[i + 1])
          .reduce((byPassage, s) => {
            const n = passageOf(passages, s);
            if (n !== undefined)
              byPassage.set(n, [...(byPassage.get(n) ?? []), s.id]);
            return byPassage;
          }, new Map<number, string[]>()),
      ],
    }));
  }, [text, fields, cited, passages]);
  const focusStart = cited ? cited.start : focus?.start;
  /**
   * Scrolls only the report pane, and only when the focused passage is near or
   * past its edge.
   */
  useEffect(() => {
    const match = paper.current?.querySelector<HTMLElement>(
      '[data-focus="true"]',
    );
    // Only the source pane scrolls; keep the field under the reviewer's pointer.
    const pane = paper.current?.parentElement;
    if (match && pane && pane.scrollTo) {
      const delta =
        match.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (delta < 24 || delta > pane.clientHeight - 85)
        pane.scrollTo({
          top: pane.scrollTop + delta - 56,
          behavior: "instant",
        });
    }
  }, [pieces, selected, passageIndex, focusStart]);
  return (
    <div className="paper-text" ref={paper}>
      {pieces.map((p) => {
        const focused = focusStart !== undefined && p.start === focusStart;
        const numbers = p.ends.map(([n, ids]) => (
          <sup
            key={"n" + n}
            className="src-num"
            data-active={ids.includes(selected)}
            data-decision={decisionOf(ids)}
            title={`Passage ${n}`}
            onClick={() => onSelect(ids.includes(selected) ? selected : ids[0])}
          >
            {n}
          </sup>
        ));
        return (
          <Fragment key={p.start}>
            {piece(p, focused)}
            {numbers}
          </Fragment>
        );
      })}
    </div>
  );

  /**
   * One piece of text: plain, outlined because the assistant cited it, or a
   * highlight that selects a field citing it when clicked.
   */
  function piece(p: (typeof pieces)[number], focused: boolean) {
        if (!p.ids.length)
          return p.cited ? (
            <mark className="cited" data-cited="true" data-focus={focused} key={p.start}>
              {p.text}
            </mark>
          ) : (
            <Fragment key={p.start}>{p.text}</Fragment>
          );
        const active = p.ids.includes(selected);
        return (
          <mark
            role="button"
            tabIndex={0}
            data-active={active}
            data-decision={decisionOf(p.ids)}
            data-fields={p.ids.join(" ")}
            data-cited={p.cited}
            data-focus={focused}
            key={p.start}
            onClick={() => onSelect(active ? selected : p.ids[0])}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(active ? selected : p.ids[0]);
              }
            }}
          >
            {p.text}
          </mark>
        );
  }
}
