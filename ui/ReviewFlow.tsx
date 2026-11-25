import { useState } from "react";
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleX,
  Lock,
  PenLine,
  TriangleAlert,
} from "lucide-react";
import type { Catalog, Check, Patient, Review, Signoff } from "./types";
import { fieldFor } from "./types";

interface Props {
  catalog: Catalog;
  patient: Patient;
  checks: Check[];
  reviews: Record<string, Review>;
  signoff?: Signoff;
  provenance: string;
  busy: boolean;
  sign: (reviewer: string) => Promise<boolean>;
}

const NAME_KEY = "folio.reviewer";
const icons = {
  pass: <CircleCheck size={14} />,
  warn: <TriangleAlert size={14} />,
  fail: <CircleX size={14} />,
};

/** Draft, then Check, then Review and sign, for the selected case. */
export function ReviewFlow({
  catalog,
  patient,
  checks,
  reviews,
  signoff,
  provenance,
  busy,
  sign,
}: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(
    () => globalThis.localStorage?.getItem(NAME_KEY) ?? "",
  );
  const fields = catalog.fields.map((s) => fieldFor(patient, s));
  const proposed = fields.filter((f) => f.status === "extracted").length;
  const unknown = fields.filter((f) => f.status === "unknown").length;
  const conflicts = fields.filter((f) => f.status === "conflict").length;
  const passed = checks.filter((c) => c.status === "pass").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.length - passed - failed;
  const reviewable = catalog.fields.filter((s) => patient.fields[s.id]);
  const decided = reviewable.filter(
    (s) => reviews[patient.case_index + "/" + s.id],
  ).length;
  const ready = decided === reviewable.length && reviewable.length > 0;
  const checkState = failed ? "fail" : warned ? "warn" : "pass";

  return (
    <section className="flow" aria-label="Case review flow">
      <ol>
        <li className="flow-step" data-state="done" title={provenance}>
          <span className="flow-num">1</span>
          <div>
            <b>Draft</b>
            <span>
              {proposed} of {catalog.fields.length} values proposed
              {unknown ? ` · ${unknown} unknown` : ""}
              {conflicts ? ` · ${conflicts} conflict` : ""}
            </span>
          </div>
        </li>
        <li className="flow-step" data-state={checkState}>
          <span className="flow-num">2</span>
          <div>
            <b>Check</b>
            <button
              className="flow-link"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {passed} of {checks.length} checks passed
              {failed ? ` · ${failed} failed` : warned ? ` · ${warned} to review` : ""}
              {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
        </li>
        <li
          className="flow-step"
          data-state={signoff ? "done" : ready ? "ready" : "active"}
        >
          <span className="flow-num">
            {signoff ? <BadgeCheck size={15} /> : 3}
          </span>
          <div>
            <b>Review and sign</b>
            {signoff ? (
              <span>
                <Lock size={11} /> Signed by {signoff.reviewer} ·{" "}
                {new Date(signoff.signedAt).toLocaleString()}
              </span>
            ) : ready ? (
              <form
                className="flow-sign"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const reviewer = name.trim();
                  if (!reviewer) return;
                  globalThis.localStorage?.setItem(NAME_KEY, reviewer);
                  await sign(reviewer);
                }}
              >
                <input
                  aria-label="Reviewer name"
                  placeholder="Your name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
                <button className="solid" disabled={busy || !name.trim()}>
                  <PenLine size={13} />
                  Sign case
                </button>
              </form>
            ) : (
              <span>
                {decided} of {reviewable.length} fields decided
              </span>
            )}
          </div>
        </li>
      </ol>
      {open && (
        <ul className="flow-checks" aria-label="Checks">
          {checks.map((c) => (
            <li key={c.id} data-status={c.status}>
              {icons[c.status]}
              <b>{c.label}</b>
              <span>{c.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
