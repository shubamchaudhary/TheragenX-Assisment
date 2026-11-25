import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReviewFlow } from "./ReviewFlow";
import { Source } from "./Source";
import type { Catalog, Check, Patient } from "./types";

afterEach(cleanup);
const catalog: Catalog = {
  catalog_version: "t",
  sections: [{ id: "s", label: "Section" }],
  fields: [
    { id: "a", label: "First", section: "s", type: "integer" },
    { id: "b", label: "Second", section: "s", type: "integer" },
  ],
};
const patient: Patient = {
  case_index: 0,
  label: "Case",
  fields: {
    a: { status: "extracted", value: 1, confidence: "high" },
    b: { status: "unknown" },
  },
};
const checks: Check[] = [
  { id: "x", label: "All values are in the expected form", status: "pass", detail: "" },
  { id: "y", label: "May be the same case as report B", status: "warn", detail: "Compare the two before signing." },
];

it("shows a slim flow with plain-language checks and review progress", () => {
  render(
    <ReviewFlow
      documentId="D99"
      title="Example report"
      catalog={catalog}
      patient={patient}
      checks={checks}
      reviews={{ "0/a": { action: "accepted" } }}
      provenance="Extracted by m · catalog t"
      busy={false}
      sign={vi.fn()}
    />,
  );
  expect(screen.queryByText(/proposed/)).toBeNull();
  expect(screen.getByText("1/2 decided")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Review and sign/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /1 to look at/ }));
  const duplicate = screen.getByText("May be the same case as report B");
  expect(duplicate.closest("li")?.getAttribute("data-status")).toBe("warn");
  expect(screen.getByText(/Compare the two before signing/)).toBeTruthy();
  expect(screen.getByText("All values are in the expected form")).toBeTruthy();
});

it("summarizes the case and asks for agreement before signing", async () => {
  const sign = vi.fn(async () => true);
  const view = render(
    <ReviewFlow
      documentId="D99"
      title="Example report"
      catalog={catalog}
      patient={patient}
      checks={checks}
      reviews={{
        "0/a": { action: "edited", value: 2 },
        "0/b": { action: "rejected" },
      }}
      provenance=""
      busy={false}
      sign={sign}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Review and sign/ }));
  const dialog = screen.getByRole("dialog", { name: "Sign this case" });
  expect(dialog.textContent).toContain("D99 · Example report · Case");
  expect(dialog.textContent).toContain("First: 2");
  expect(dialog.textContent).toContain("0 accepted1 edited1 rejected");
  expect(screen.getByText("May be the same case as report B")).toBeTruthy();
  const agree = screen.getByRole("button", { name: /Agree and sign/ });
  fireEvent.change(screen.getByLabelText("Reviewer name"), {
    target: { value: "Dr A" },
  });
  expect(agree.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(agree.hasAttribute("disabled")).toBe(false);
  fireEvent.click(agree);
  await vi.waitFor(() => expect(sign).toHaveBeenCalledWith("Dr A"));

  view.rerender(
    <ReviewFlow
      documentId="D99"
      title="Example report"
      catalog={catalog}
      patient={patient}
      checks={checks}
      reviews={{ "0/a": { action: "accepted" }, "0/b": { action: "accepted" } }}
      signoff={{
        reviewer: "Dr A",
        signedAt: "2026-11-25T10:00:00Z",
        checksPassed: 1,
        checksTotal: 2,
      }}
      provenance=""
      busy={false}
      sign={sign}
    />,
  );
  expect(screen.getByText(/Signed by Dr A/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "View summary" }));
  const record = screen.getByRole("dialog", { name: "Signed case summary" });
  expect(record.textContent).toContain("Decisions on this case are locked");
  expect(screen.queryByRole("button", { name: /Agree and sign/ })).toBeNull();
});

it("numbers each cited passage where it ends, and selects its field", () => {
  const onSelect = vi.fn();
  render(
    <Source
      text="One. Two."
      selected=""
      onSelect={onSelect}
      passages={[
        [0, 4],
        [5, 9],
      ]}
      fields={{
        later: {
          status: "extracted",
          provenance: [{ start: 5, end: 9, quote: "Two." }],
        },
      }}
    />,
  );
  const number = screen.getByTitle("Passage 2");
  expect(number.textContent).toBe("2");
  expect(screen.queryByTitle("Passage 1")).toBeNull();
  fireEvent.click(number);
  expect(onSelect).toHaveBeenCalledWith("later");
});

it("colours evidence whose fields are all decided", () => {
  render(
    <Source
      text="One. Two."
      selected=""
      onSelect={() => {}}
      decisions={{ first: "accepted", both: "edited" }}
      fields={{
        first: { status: "extracted", provenance: [{ start: 0, end: 4, quote: "One." }] },
        open: { status: "extracted", provenance: [{ start: 5, end: 9, quote: "Two." }] },
      }}
    />,
  );
  expect(
    screen.getByRole("button", { name: "One." }).getAttribute("data-decision"),
  ).toBe("accepted");
  expect(
    screen.getByRole("button", { name: "Two." }).getAttribute("data-decision"),
  ).toBeNull();
});

it("shows the strongest decision once every field citing a passage is decided", () => {
  render(
    <Source
      text="Age 67, male."
      selected="age"
      onSelect={() => {}}
      decisions={{ age: "edited", sex: "rejected" }}
      fields={{
        age: { status: "extracted", provenance: [{ start: 0, end: 13, quote: "Age 67, male." }] },
        sex: { status: "extracted", provenance: [{ start: 0, end: 13, quote: "Age 67, male." }] },
      }}
    />,
  );
  const shared = screen.getByRole("button", { name: "Age 67, male." });
  expect(shared.getAttribute("data-decision")).toBe("rejected");
  expect(shared.getAttribute("data-fields")).toBe("age sex");
});
