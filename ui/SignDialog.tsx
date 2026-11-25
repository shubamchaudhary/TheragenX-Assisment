import { useEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, PenLine, TriangleAlert, X } from "lucide-react";
import type { Catalog, Check, Patient, Review, Signoff } from "./types";
import { displayValue } from "./types";

interface Props {
  documentId: string;
  title: string;
  catalog: Catalog;
  patient: Patient;
  reviews: Record<string, Review>;
  checks: Check[];
  signoff?: Signoff;
  busy: boolean;
  /** Absent once the case is signed: the dialog is then a read-only record. */
  sign?: (reviewer: string) => Promise<boolean>;
  close: () => void;
}

const NAME_KEY = "folio.reviewer";
const icons = {
  pass: <CircleCheck size={14} />,
  warn: <TriangleAlert size={14} />,
  fail: <CircleX size={14} />,
};

/**
 * The case as it will leave the desk: what the report is about (final values by catalog section),
 * what the reviewer decided, and what the checks found. Signing needs a name and an explicit
 * agreement. Everything here comes from the catalog, the extraction and the decisions; no model.
 */
export function SignDialog({
  documentId,
  title,
  catalog,
  patient,
  reviews,
  checks,
  signoff,
  busy,
  sign,
  close,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(
    () => globalThis.localStorage?.getItem(NAME_KEY) ?? "",
  );
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    const d = modal.current;
    try {
      d?.showModal?.();
    } catch {
      // Already open, or modal dialogs are unsupported; the attribute below still shows it.
    }
    if (d && !d.open) d.setAttribute("open", "");
    return () => {
      if (typeof d?.close === "function") d.close();
      else d?.removeAttribute("open");
    };
  }, []);

  const rows = catalog.fields
    .filter((s) => patient.fields[s.id])
    .map((spec) => {
      const field = patient.fields[spec.id];
      const review = reviews[patient.case_index + "/" + spec.id];
      const model =
        field.status === "extracted"
          ? displayValue(spec, field.value)
          : field.status === "conflict"
            ? "Conflicting values"
            : "Not stated";
      const final =
        review?.action === "edited" ? displayValue(spec, review.value) : model;
      return { spec, review, model, final };
    });
  const counts = { accepted: 0, edited: 0, rejected: 0 };
  rows.forEach((r) => r.review && counts[r.review.action]++);
  const edited = rows.filter((r) => r.review?.action === "edited");
  const rejected = rows.filter((r) => r.review?.action === "rejected");
  const concerns = checks.filter((c) => c.status !== "pass");

  return (
    <dialog
      ref={modal}
      className="sign-dialog"
      aria-label={signoff ? "Signed case summary" : "Sign this case"}
      onCancel={close}
      onClick={(e) => {
        if (e.target === modal.current) close();
      }}
    >
      <div className="dialog-header">
        <h2>{signoff ? "Signed case summary" : "Sign this case"}</h2>
        <button aria-label="Close dialog" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="sign-body">
        <p className="sign-doc">
          <b>{documentId}</b> · {title} · {patient.label}
        </p>

        <h3>About this report</h3>
        <dl className="sign-about">
          {catalog.sections.map((section) => {
            const items = rows.filter(
              (r) =>
                r.spec.section === section.id &&
                r.review?.action !== "rejected" &&
                r.final !== "Not stated",
            );
            return items.length ? (
              <div key={section.id}>
                <dt>{section.label}</dt>
                <dd>
                  {items.map((r, i) => (
                    <span key={r.spec.id}>
                      {i > 0 && " · "}
                      {r.spec.label}: <b>{r.final}</b>
                    </span>
                  ))}
                </dd>
              </div>
            ) : null;
          })}
        </dl>

        <h3>Your decisions</h3>
        <p className="sign-counts">
          <span data-state="accepted">{counts.accepted} accepted</span>
          <span data-state="edited">{counts.edited} edited</span>
          <span data-state="rejected">{counts.rejected} rejected</span>
        </p>
        {(edited.length > 0 || rejected.length > 0) && (
          <ul className="sign-changes">
            {edited.map((r) => (
              <li key={r.spec.id} data-state="edited">
                {r.spec.label}: <s>{r.model}</s> → <b>{r.final}</b>
              </li>
            ))}
            {rejected.map((r) => (
              <li key={r.spec.id} data-state="rejected">
                {r.spec.label}: <s>{r.model}</s> rejected
              </li>
            ))}
          </ul>
        )}

        <h3>Checks</h3>
        {concerns.length === 0 ? (
          <p className="sign-check" data-status="pass">
            {icons.pass} All checks passed
          </p>
        ) : (
          concerns.map((c) => (
            <p key={c.id} className="sign-check" data-status={c.status}>
              {icons[c.status]} {c.label}
            </p>
          ))
        )}

        {signoff ? (
          <p className="sign-done">
            Signed by <b>{signoff.reviewer}</b> on{" "}
            {new Date(signoff.signedAt).toLocaleString()}. Decisions on this
            case are locked.
          </p>
        ) : (
          sign && (
            <form
              className="sign-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const reviewer = name.trim();
                if (!reviewer || !agreed) return;
                globalThis.localStorage?.setItem(NAME_KEY, reviewer);
                if (await sign(reviewer)) close();
              }}
            >
              <label className="sign-agree">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                I have checked every field against the report and agree to sign
                this case.
              </label>
              <div className="sign-actions">
                <input
                  aria-label="Reviewer name"
                  placeholder="Your name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
                <button type="button" onClick={close}>
                  Cancel
                </button>
                <button
                  className="solid"
                  disabled={busy || !agreed || !name.trim()}
                >
                  <PenLine size={13} />
                  Agree and sign
                </button>
              </div>
            </form>
          )
        )}
      </div>
    </dialog>
  );
}
