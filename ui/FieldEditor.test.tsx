import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FieldEditor } from "./FieldEditor";
import type { FieldType } from "./types";
afterEach(cleanup);
it.each<[FieldType, string]>([
  ["coded", "SELECT"],
  ["coded_multi", "SELECT"],
  ["date", "INPUT"],
  ["integer", "INPUT"],
  ["string_list", "TEXTAREA"],
])("renders a catalog %s control", (type, tag) => {
  render(
    <FieldEditor
      spec={{
        id: "added",
        label: "New catalog field",
        type,
        section: "group",
        options: [{ code: "item", label: "Catalog option" }],
      }}
      busy={false}
      save={() => {}}
      cancel={() => {}}
    />,
  );
  const control = screen.getByLabelText("New catalog field");
  expect(control.tagName).toBe(tag);
  if (type === "coded_multi")
    expect((control as HTMLSelectElement).multiple).toBe(true);
  if (type === "date") expect((control as HTMLInputElement).type).toBe("date");
});
it("submits a typed number for an added catalog field", () => {
  const save = vi.fn();
  render(
    <FieldEditor
      spec={{ id: "added", label: "Count", type: "integer", section: "demo" }}
      busy={false}
      save={save}
      cancel={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText("Count"), { target: { value: "7" } });
  fireEvent.click(screen.getByText("Save edit"));
  expect(save).toHaveBeenCalledWith(7);
});
