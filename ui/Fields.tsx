import { useState } from "react";
import {
  Check,
  ChevronRight,
  Link2,
  MessageSquareText,
  Lock,
  Pencil,
  TextQuote,
  X,
} from "lucide-react";
import { displayValue, fieldFor, needsAttention, passageOf } from "./types";
import type {
  Catalog,
  Field,
  FieldSpec,
  Patient,
  Review,
  Value,
} from "./types";
import { FieldEditor } from "./FieldEditor";

/**
 * "high confidence", "medium confidence", "unknown" or "conflict", for
 * tooltips.
 */
export const statusLabel = (field: Field) =>
  field.status === "extracted"
    ? field.confidence + " confidence"
    : field.status;
interface Props {
  catalog: Catalog;
  patient: Patient;
  selected: string;
  select: (id: string) => void;
  attention: boolean;
  reviews: Record<string, Review>;
  save: (action: Review["action"], value?: Value) => Promise<boolean>;
  busy: boolean;
  /** Opens the assistant about the selected field. */
  ask?: () => void;
  /** Passage bounds, so each row names the passages it cites. */
  passages?: [number, number][];
  /** The case is signed: decisions are locked. */
  locked?: boolean;
}
/**
 * The fields of one case, grouped by catalog section. The selected row opens to
 * show its evidence, its note and the Accept, Reject, Edit and Ask actions.
 */
export function Fields({
  catalog,
  patient,
  selected,
  select,
  attention,
  reviews,
  save,
  busy,
  ask,
  passages,
  locked = false,
}: Props) {
  const [editing, setEditing] = useState("");
  /** The distinct passage numbers a field cites, for its source pill. */
  const sources = (f: { provenance?: { start: number }[] }) => [
    ...new Set(
      (f.provenance ?? [])
        .map((span) => passageOf(passages, span))
        .filter((n): n is number => n !== undefined),
    ),
  ];
  /**
   * One field row: label, value (the reviewer's edit when there is one), cited
   * passages, confidence and decision.
   */
  const renderRow = (s: FieldSpec) => {
    const f = fieldFor(patient, s);
    const review = reviews[patient.case_index + "/" + s.id];
    const active = selected === s.id;
    const label = f.notEvaluated
      ? "Not evaluated"
      : f.status === "extracted"
        ? displayValue(s, f.value)
        : f.status === "conflict"
          ? "Conflicting values"
          : "Unknown";
    return (
      <div
        className={"field" + (active ? " active" : "")}
        key={s.id}
        id={"field-" + s.id}
        data-decision={review?.action}
      >
        <button
          className="field-row"
          onClick={() => {
            select(s.id);
            setEditing("");
          }}
          aria-expanded={active}
        >
          <span className="field-label">{s.label}</span>
          <span
            className={
              "field-value " + (review?.action === "edited" ? "edited" : "")
            }
          >
            {review?.action === "edited"
              ? displayValue(s, review.value)
              : label}
            {sources(f).length > 0 && (
              <span
                className="src-pill"
                title={`Cited passage${sources(f).length === 1 ? "" : "s"} ${sources(f).join(", ")}`}
              >
                <TextQuote size={10} />
                {sources(f)[0]}
                {sources(f).length > 1 ? ` +${sources(f).length - 1}` : ""}
              </span>
            )}
          </span>
          <span
            className={"signal " + (f.confidence ?? f.status)}
            title={f.notEvaluated ? "Not in this extraction" : statusLabel(f)}
          >
            <i />
            {f.notEvaluated ? "not evaluated" : (f.confidence ?? f.status)}
          </span>
          <ChevronRight size={13} className="row-arrow" />
        </button>
        {review && (
          <span className={"decision " + review.action}>
            {review.action === "edited" ? "Reviewer edit" : review.action}
          </span>
        )}
        {active && (
          <div className="field-detail">
            <div className="evidence-note">
              <Link2 size={14} />
              <span>
                {f.provenance?.length
                  ? `${f.provenance.length} source passage${f.provenance.length === 1 ? "" : "s"} highlighted`
                  : "No source passage"}
              </span>
            </div>
            {f.note && <p>{f.note}</p>}
            {review?.action === "edited" && <p>Model value · {label}</p>}
            {locked ? (
              <p className="locked-note">
                <Lock size={12} /> Signed. Decisions on this case are locked.
              </p>
            ) : f.notEvaluated ? null : editing === s.id ? (
              <FieldEditor
                spec={s}
                initial={review?.action === "edited" ? review.value : f.value}
                busy={busy}
                save={async (v) => {
                  if (await save("edited", v)) setEditing("");
                }}
                cancel={() => setEditing("")}
              />
            ) : (
              <div className="actions">
                <button
                  className="accept"
                  disabled={busy}
                  onClick={() => save("accepted")}
                >
                  <Check />
                  Accept
                </button>
                <button disabled={busy} onClick={() => save("rejected")}>
                  <X />
                  Reject
                </button>
                <button disabled={busy} onClick={() => setEditing(s.id)}>
                  <Pencil />
                  Edit
                </button>
                {ask && (
                  <button className="ask-action" onClick={ask}>
                    <MessageSquareText />
                    Ask
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };
  const shown = catalog.fields.filter(
    (s) => !attention || needsAttention(fieldFor(patient, s)),
  );
  return (
    <>
      {shown.length === 0 && (
        <div className="empty">
          <Check />
          <h3>All fields have high confidence</h3>
        </div>
      )}
      {catalog.sections.map((section) => {
        const group = shown.filter((s) => s.section === section.id);
        return (
          group.length > 0 && (
            <section className="group" key={section.id}>
              <h3>
                {section.label}
                <span>{group.length}</span>
              </h3>
              {group.map(renderRow)}
            </section>
          )
        );
      })}
    </>
  );
}
