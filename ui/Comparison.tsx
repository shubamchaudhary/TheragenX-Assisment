import { useEffect, useState } from "react";
import type { Catalog, Detail, Field, FieldSpec } from "./types";
import { displayValue } from "./types";

/** A candidate duplicate pair from `duplicates.json`. */
export interface Pair {
  document_ids: string[];
  confidence: string;
  reason: string;
}
/** A field's value as shown in the comparison table. */
function result(spec: FieldSpec, field?: Field) {
  if (!field) return "Missing field";
  return field.status === "extracted"
    ? displayValue(spec, field.value)
    : field.status === "conflict"
      ? "Conflict"
      : "Unknown";
}
/**
 * A normalized form used for Match or Differs: status, value (lists sorted) and
 * the note of a conflict.
 */
function comparable(field?: Field) {
  if (!field) return "";
  const value = Array.isArray(field.value)
    ? [...field.value].sort()
    : field.value;
  return JSON.stringify([
    field.status,
    value,
    field.status === "conflict" ? field.note : "",
  ]);
}
/**
 * Two reports side by side, with a table of every catalog field marked Match or
 * Differs.
 */
export function Comparison({
  pair,
  catalog,
}: {
  pair: Pair;
  catalog: Catalog;
}) {
  const [detail, setDetail] = useState<Detail[]>([]),
    [error, setError] = useState(""),
    [diffOnly, setDiffOnly] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      pair.document_ids.map(async (id) => {
        const response = await fetch(
          "/api/documents/" + encodeURIComponent(id),
          { signal: controller.signal },
        );
        if (!response.ok)
          throw new Error("A source report could not be loaded.");
        return (await response.json()) as Detail;
      }),
    )
      .then((d) => {
        if (!controller.signal.aborted) setDetail(d);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [pair]);
  if (error)
    return (
      <p className="empty" role="alert">
        {error}
      </p>
    );
  if (detail.length < 2)
    return (
      <p className="empty" role="status">
        Loading comparison…
      </p>
    );
  if (detail.some((d) => d.extraction.cases.length !== 1))
    return <p className="empty" role="alert">The reports changed after this pair was indexed. Replay the reports to refresh the comparison.</p>;
  const [a, b] = detail.map((d) => d.extraction.cases[0].fields);
  return (
    <div className="comparison">
      <p>{pair.reason}</p>
      <div className="paired-sources">
        {detail.map((d) => (
          <article key={d.id}>
            <h3>
              {d.id} · {d.title}
            </h3>
            <pre>{d.text}</pre>
          </article>
        ))}
      </div>
      <label className="diff-toggle">
        <input
          type="checkbox"
          checked={diffOnly}
          onChange={(e) => setDiffOnly(e.target.checked)}
        />
        Show differences only
      </label>
      <table>
        <thead>
          <tr>
            <th>Field</th>
            <th>{detail[0].id}</th>
            <th>{detail[1].id}</th>
            <th>Comparison</th>
          </tr>
        </thead>
        <tbody>
          {catalog.fields.map((spec) => {
            const same = comparable(a[spec.id]) === comparable(b[spec.id]);
            if (diffOnly && same) return null;
            return (
              <tr key={spec.id}>
                <th>{spec.label}</th>
                <td>{result(spec, a[spec.id])}</td>
                <td>{result(spec, b[spec.id])}</td>
                <td>{same ? "Match" : "Differs"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
