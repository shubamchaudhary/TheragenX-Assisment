import { useEffect, useState, type RefObject } from "react";

interface Line {
  /** The selected field's decision, which colours the line; absent while still to judge. */
  decision: string | null;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Draws a curve from the selected field's evidence in the report to its row in the field list.
 * The line follows both panes as they scroll and disappears when either end is out of view or
 * the panes are stacked on a narrow screen.
 */
export function Connector({
  root,
  selected,
  redraw,
}: {
  root: RefObject<HTMLElement | null>;
  selected: string;
  /** Changes whenever the layout may have moved, such as a new document or filter. */
  redraw: unknown;
}) {
  const [line, setLine] = useState<Line | null>(null);
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    let frame = 0;
    const measure = () => {
      const paper = box.querySelector(".paper-scroll");
      const list = box.querySelector(".fields-scroll");
      const marks = box.querySelectorAll<HTMLElement>(
        '.paper-text mark[data-active="true"]',
      );
      const mark =
        box.querySelector<HTMLElement>(
          '.paper-text mark[data-active="true"][data-focus="true"]',
        ) ?? marks[0];
      const field = selected
        ? document.getElementById("field-" + selected)
        : null;
      const row = field?.querySelector(".field-row");
      if (!paper || !list || !mark || !row || !box.contains(row)) return null;
      const outer = box.getBoundingClientRect();
      const p = paper.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      if (l.left < p.right) return null; // stacked panes
      const rects = mark.getClientRects();
      const end = rects[rects.length - 1] ?? mark.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const y1 = end.top + end.height / 2;
      const y2 = r.top + Math.min(r.height, 34) / 2;
      if (y1 < p.top || y1 > p.bottom || y2 < l.top || y2 > l.bottom) return null;
      const x1 = Math.min(end.right, p.right - 4) - outer.left + 3;
      const y1r = y1 - outer.top;
      const x2 = r.left - outer.left + 2;
      const y2r = y2 - outer.top;
      const bend = Math.max(40, (x2 - x1) / 2);
      return {
        decision: field?.getAttribute("data-decision") ?? null,
        d: `M ${x1} ${y1r} C ${x1 + bend} ${y1r}, ${x2 - bend} ${y2r}, ${x2} ${y2r}`,
        x1,
        y1: y1r,
        x2,
        y2: y2r,
      };
    };
    const draw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setLine(measure()));
    };
    // Measure at once for a new selection; scrolling and resizing are throttled to frames.
    setLine(measure());
    // The source pane scrolls the evidence into view after it renders; measure again after that.
    const settle = window.setTimeout(() => setLine(measure()), 120);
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
  if (!line) return null;
  return (
    <svg
      className={"connector" + (line.decision ? " " + line.decision : "")}
      aria-hidden="true"
    >
      <path d={line.d} />
      <circle cx={line.x1} cy={line.y1} r={3.5} />
      <circle cx={line.x2} cy={line.y2} r={3.5} />
    </svg>
  );
}
