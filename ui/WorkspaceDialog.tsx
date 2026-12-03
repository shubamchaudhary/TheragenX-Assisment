import { useRef, useEffect, useState } from "react";
import { Check, Copy, Search, X } from "lucide-react";
import { Comparison } from "./Comparison";
import type { Pair } from "./Comparison";
import type { Catalog, Summary } from "./types";

/** Which face of the workspace dialog is open. */
export type DialogName = "library" | "keys" | "compare";
interface Props {
  name: DialogName;
  catalog?: Catalog;
  docs: Summary[];
  selectedId: string;
  pairs: Pair[];
  initialPair?: Pair;
  busy: boolean;
  choose: (id: string) => void;
  close: () => void;
}
/**
 * One modal for the document library (search and duplicate pairs), the keyboard
 * shortcuts, and the duplicate comparison.
 */
export function WorkspaceDialog({
  name,
  catalog,
  docs,
  selectedId,
  pairs,
  initialPair,
  busy,
  choose,
  close,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [pair, setPair] = useState(initialPair);
  useEffect(() => {
    const d = modal.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  const title = pair
    ? "Compare reports"
    : name === "keys"
      ? "Keyboard shortcuts"
      : "Document library";
  const filtered = docs.filter((d) =>
    (d.id + " " + d.title).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <dialog
      ref={modal}
      className={pair ? "wide-dialog" : ""}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === modal.current) close();
      }}
    >
      <div className="dialog-header">
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {pair && catalog ? (
        <Comparison pair={pair} catalog={catalog} />
      ) : name === "keys" ? (
        <div className="keys">
          {[
            ["J", "Next field"],
            ["K", "Previous field"],
            ["A", "Accept selected field"],
            ["R", "Reject selected field"],
            ["?", "Show shortcuts"],
          ].map(([key, action]) => (
            <p key={key}>
              <kbd>{key}</kbd>
              {action}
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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="doc-list">
            {filtered.map((d) => (
              <button key={d.id} disabled={busy} onClick={() => choose(d.id)}>
                <b>{d.id}</b>
                <span>
                  {d.title}
                  <small>
                    {d.caseCount} {d.caseCount === 1 ? "case" : "cases"} ·{" "}
                    {d.reviewed} reviewed
                    {d.signed ? ` · ${d.signed} signed` : ""}
                  </small>
                </span>
                {selectedId === d.id && <Check size={16} />}
              </button>
            ))}
            {!filtered.length && <p>No matching reports.</p>}
          </div>
          {pairs.length > 0 && (
            <section className="pair-links">
              <h3>Potential duplicates</h3>
              {pairs.map((p) => (
                <button
                  key={p.document_ids.join("/")}
                  onClick={() => setPair(p)}
                >
                  <Copy size={14} />
                  {p.document_ids.join(" and ")} · Compare
                </button>
              ))}
            </section>
          )}
        </>
      )}
    </dialog>
  );
}
