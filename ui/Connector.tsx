import { useEffect, useState, type RefObject } from "react";

const STATES = ["pending", "accepted", "edited", "rejected"] as const;

interface Arrow {
  id: string;
  /** The field's own state: pending until decided, then its decision. */
  state: (typeof STATES)[number];
  /** The field the reviewer has selected. */
  primary: boolean;
  d: string;
}
interface Fan {
  x: number;
  y: number;
  arrows: Arrow[];
}

/**
 * Draws an arrow from the selected passage in the report to every field row that cites it, each in
 * that field's own colour. The arrows follow both panes as they scroll; an arrow whose row is out
 * of view is left out, and nothing is drawn when the panes are stacked on a narrow screen.
 */
export function Connector({
  root,
  selected,
  redraw,
}: {
  root: RefObject<HTMLElement | null>;
  selected: string;
  /** Changes whenever the layout or a decision may have changed. */
  redraw: unknown;
}) {
  const [fan, setFan] = useState<Fan | null>(null);
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    let frame = 0;
    const measure = (): Fan | null => {
      const paper = box.querySelector(".paper-scroll");
      const list = box.querySelector(".fields-scroll");
      const mark =
        box.querySelector<HTMLElement>(
          '.paper-text mark[data-active="true"][data-focus="true"]',
        ) ??
        box.querySelector<HTMLElement>('.paper-text mark[data-active="true"]');
      if (!paper || !list || !mark) return null;
      const outer = box.getBoundingClientRect();
      const p = paper.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      if (l.left < p.right) return null; // stacked panes
      const rects = mark.getClientRects();
      const end = rects[rects.length - 1] ?? mark.getBoundingClientRect();
      // Leave along the underline, so the line never strikes through the words that follow.
      const y1 = end.bottom - 1.5;
      if (y1 < p.top || y1 > p.bottom) return null;
      const x = Math.min(end.right, p.right - 4) - outer.left + 3;
      const y = y1 - outer.top;
      const arrows: Arrow[] = [];
      for (const id of (mark.dataset.fields ?? "").split(" ").filter(Boolean)) {
        const field = document.getElementById("field-" + id);
        const row = field?.querySelector(".field-row");
        if (!field || !row || !box.contains(row)) continue;
        const r = row.getBoundingClientRect();
        const y2 = r.top + Math.min(r.height, 34) / 2;
        if (y2 < l.top || y2 > l.bottom) continue;
        const x2 = r.left - outer.left + 1;
        const y2r = y2 - outer.top;
        const bend = Math.max(40, (x2 - x) / 2);
        const decision = field.getAttribute("data-decision");
        arrows.push({
          id,
          state: STATES.includes(decision as Arrow["state"])
            ? (decision as Arrow["state"])
            : "pending",
          primary: id === selected,
          d: `M ${x} ${y} C ${x + bend} ${y}, ${x2 - bend} ${y2r}, ${x2} ${y2r}`,
        });
      }
      // Draw the selected field's arrow last so it sits on top.
      arrows.sort((a, b) => Number(a.primary) - Number(b.primary));
      return arrows.length ? { x, y, arrows } : null;
    };
    const draw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setFan(measure()));
    };
    // Measure at once for a new selection; scrolling and resizing are throttled to frames.
    setFan(measure());
    // The source pane scrolls the evidence into view after it renders; measure again after that.
    const settle = window.setTimeout(() => setFan(measure()), 120);
    box.addEventListener("scroll", draw, true);
    window.addEventListener("resize", draw);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    observer?.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      box.removeEventListener("scroll", draw, true);
      window.removeEventListener("resize", draw);
      observer?.disconnect();
    };
  }, [root, selected, redraw]);
  if (!fan) return null;
  return (
    <svg className="connector" aria-hidden="true">
      <defs>
        {STATES.map((state) => (
          <marker
            key={state}
            id={"arrow-" + state}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path className={"tip " + state} d="M 0 0 L 10 5 L 0 10 z" />
          </marker>
        ))}
      </defs>
      {fan.arrows.map((a) => (
        <path
          key={a.id}
          className={"line " + a.state + (a.primary ? " primary" : "")}
          d={a.d}
          markerEnd={`url(#arrow-${a.state})`}
        />
      ))}
      <circle className="start" cx={fan.x} cy={fan.y} r={2.5} />
    </svg>
  );
}
