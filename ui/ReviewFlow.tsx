import { useState } from "react";
import {
  BadgeCheck,
  Check as Tick,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleX,
  Lock,
  PenLine,
  TriangleAlert,
} from "lucide-react";
import type { Catalog, Check, Patient, Review, Signoff } from "./types";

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

/** Draft, then Check, then Review and sign, for the selected case, in one slim row. */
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
  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  const reviewable = catalog.fields.filter((s) => patient.fields[s.id]);
  const decided = reviewable.filter(
    (s) => reviews[patient.case_index + "/" + s.id],
  ).length;
  const ready = decided === reviewable.length && reviewable.length > 0;
  const checkState = failed ? "fail" : warned ? "warn" : "pass";
  const checkSummary = failed
    ? `${failed} need${failed === 1 ? "s" : ""} attention`
    : warned
      ? `${warned} to look at`
      : "All clear";

  return (
    <section className="flow" aria-label="Case review flow">
      <ol>
        <li className="flow-step" data-state="done" title={provenance}>
          <span className="flow-num">
            <Tick size={12} />
          </span>
          <b>Draft</b>
        </li>
        <li className="flow-step" data-state={checkState}>
          <span className="flow-num">2</span>
          <b>Check</b>
          <button
            className="flow-link"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {checkSummary}
            {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </li>
        <li
          className="flow-step"
          data-state={signoff ? "done" : ready ? "ready" : "active"}
        >
          <span className="flow-num">
            {signoff ? <BadgeCheck size={13} /> : 3}
          </span>
          <b>Review and sign</b>
          {signoff ? (
            <span className="flow-note">
              <Lock size={11} /> Signed by {signoff.reviewer},{" "}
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
                <PenLine size={12} />
                Sign case
              </button>
            </form>
          ) : (
            <span className="flow-note">
              {decided}/{reviewable.length} decided
            </span>
          )}
        </li>
      </ol>
      {open && (
        <ul className="flow-checks" aria-label="Checks">
          {checks.map((c) => (
            <li key={c.id} data-status={c.status}>
              {icons[c.status]}
              <span>
                {c.label}
                {c.detail && <small> · {c.detail}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
