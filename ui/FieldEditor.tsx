import { useId, useState } from "react";
import type { FieldSpec, Value } from "./types";

interface Props {
  spec: FieldSpec;
  initial?: Value;
  save: (value: Value) => void;
  cancel: () => void;
  busy: boolean;
}
/**
 * An editor chosen by the catalog type: text, number, date, select,
 * multi-select, or one value per line. It hands `save` a value of the right
 * JSON type; the server validates it again.
 */
export function FieldEditor({ spec, initial, save, cancel, busy }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string>(
    Array.isArray(initial) ? initial.join("\n") : String(initial ?? ""),
  );
  const [selected, setSelected] = useState<string[]>(
    Array.isArray(initial) ? initial : [],
  );
  const numeric = spec.type === "integer" || spec.type === "number";
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        const value =
          spec.type === "coded_multi"
            ? selected
            : spec.type === "string_list"
              ? draft
                  .split("\n")
                  .map((v) => v.trim())
                  .filter(Boolean)
              : numeric
                ? Number(draft)
                : draft.trim();
        save(value);
      }}
    >
      <label htmlFor={id}>{spec.label}</label>
      {spec.type === "coded" || spec.type === "coded_multi" ? (
        <select
          id={id}
          multiple={spec.type === "coded_multi"}
          required
          value={spec.type === "coded_multi" ? selected : draft}
          onChange={(e) =>
            spec.type === "coded_multi"
              ? setSelected(
                  Array.from(e.target.selectedOptions, (o) => o.value),
                )
              : setDraft(e.target.value)
          }
        >
          {spec.type === "coded" && <option value="">Choose an option</option>}
          {spec.options?.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
      ) : spec.type === "string_list" ? (
        <textarea
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="One value per line"
        />
      ) : (
        <input
          id={id}
          type={numeric ? "number" : spec.type === "date" ? "date" : "text"}
          required
          value={draft}
          min={spec.validation?.min}
          max={spec.validation?.max}
          pattern={spec.validation?.pattern}
          step={spec.type === "integer" ? 1 : "any"}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      <div className="actions">
        <button className="solid" disabled={busy}>
          Save edit
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
