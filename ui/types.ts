export type Value = string | number | string[];
export type FieldType =
  | "string"
  | "number"
  | "integer"
  | "date"
  | "coded"
  | "coded_multi"
  | "string_list";
export interface FieldSpec {
  id: string;
  label: string;
  section: string;
  type: FieldType;
  options?: { code: string; label: string }[];
  validation?: { min?: number; max?: number; pattern?: string };
  guidance?: string;
}
export interface Catalog {
  catalog_version: string;
  sections: { id: string; label: string }[];
  fields: FieldSpec[];
}
export interface Span {
  start: number;
  end: number;
  quote: string;
}
export interface Field {
  status: "extracted" | "unknown" | "conflict";
  value?: Value;
  confidence?: "high" | "medium" | "low";
  provenance?: Span[];
  note?: string;
  /** Set by the desk, never by the API: the active catalog has a field this extraction lacks. */
  notEvaluated?: true;
}
export interface Patient {
  case_index: number;
  label: string;
  fields: Record<string, Field>;
}
export interface Review {
  action: "accepted" | "rejected" | "edited";
  value?: Value;
}
export interface Summary {
  id: string;
  title: string;
  caseCount: number;
  flags: string[];
  reviewed: number;
}
export interface Detail {
  format: "TXT" | "PDF";
  id: string;
  title: string;
  text: string;
  /** The text is a vision model's transcript of a scanned report. */
  transcribed?: boolean;
  revision: string;
  extraction: { flags: string[]; cases: Patient[]; catalog_version?: string };
  reviews: Record<string, Review>;
}
export const needsAttention = (f: Field) =>
  f.status !== "extracted" || f.confidence !== "high";
/** A catalog field missing from the extraction is shown, never hidden. */
export const fieldFor = (patient: Patient, spec: FieldSpec): Field =>
  patient.fields[spec.id] ?? {
    status: "unknown",
    notEvaluated: true,
    note: "This field is in the active catalog but not in this extraction. Replay with the active catalog to evaluate it.",
  };
export function displayValue(spec: FieldSpec, value?: Value): string {
  const name = (v: string | number) =>
    spec.options?.find((o) => o.code === v)?.label ?? String(v);
  return Array.isArray(value)
    ? value.map(name).join(", ") || "None reported"
    : value === undefined
      ? "—"
      : name(value);
}
