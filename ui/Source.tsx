import { Fragment, useEffect, useMemo, useRef } from "react";
import type { Field } from "./types";

interface Props {
  text: string;
  fields: Record<string, Field>;
  selected: string;
  passageIndex?: number;
  onSelect: (id: string) => void;
}
export function Source({
  text,
  fields,
  selected,
  passageIndex = 0,
  onSelect,
}: Props) {
  const paper = useRef<HTMLDivElement>(null);
  const selectedPassages = fields[selected]?.provenance ?? [];
  const focus = selectedPassages[passageIndex] ?? selectedPassages[0];
  const pieces = useMemo(() => {
    const chars = Array.from(text);
    const spans = Object.entries(fields).flatMap(([id, f]) =>
      (f.provenance ?? []).map((p) => ({ ...p, id })),
    );
    const edges = [
      ...new Set([0, chars.length, ...spans.flatMap((s) => [s.start, s.end])]),
    ].sort((a, b) => a - b);
    return edges.slice(0, -1).map((start, i) => ({
      start,
      text: chars.slice(start, edges[i + 1]).join(""),
      ids: spans
        .filter((s) => s.start <= start && s.end >= edges[i + 1])
        .map((s) => s.id),
    }));
  }, [text, fields]);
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
  }, [pieces, selected, passageIndex]);
  return (
    <div className="paper-text" ref={paper}>
      {pieces.map((p) => {
        if (!p.ids.length) return <Fragment key={p.start}>{p.text}</Fragment>;
        const active = p.ids.includes(selected);
        return (
          <mark
            role="button"
            tabIndex={0}
            data-active={active}
            data-focus={!!focus && p.start === focus.start}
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
      })}
    </div>
  );
}
