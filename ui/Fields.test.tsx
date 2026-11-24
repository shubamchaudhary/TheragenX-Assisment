import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Fields } from "./Fields";
import type { Catalog, Patient } from "./types";
afterEach(cleanup);
it("shows conflicts and unknowns in the risk filter and preserves the alternatives", () => {
  const catalog: Catalog = {
    catalog_version: "demo",
    sections: [{ id: "group", label: "Measurements" }],
    fields: ["a", "b", "c"].map((id) => ({
      id,
      label: "Reading " + id,
      type: "integer",
      section: "group",
    })),
  };
  const patient: Patient = {
    case_index: 0,
    label: "Patient",
    fields: {
      a: { status: "conflict", note: "8 versus 9" },
      b: { status: "unknown" },
      c: { status: "extracted", value: 3, confidence: "high" },
    },
  };
  render(
    <Fields
      catalog={catalog}
      patient={patient}
      selected="a"
      select={vi.fn()}
      attention
      reviews={{}}
      save={vi.fn()}
      busy={false}
    />,
  );
  expect(screen.getByText("Conflicting values")).toBeTruthy();
  expect(screen.getByText("8 versus 9")).toBeTruthy();
  expect(screen.getByText("Reading b")).toBeTruthy();
  expect(screen.queryByText("Reading c")).toBeNull();
});
