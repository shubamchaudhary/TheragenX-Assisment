import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Comparison } from "./Comparison";
import type { Catalog } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("compares both reports and filters to fields with different values", async () => {
  const catalog: Catalog = {
    catalog_version: "demo",
    sections: [],
    fields: [
      { id: "a", label: "Same observation", section: "s", type: "string_list" },
      { id: "b", label: "Different observation", section: "s", type: "string" },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      const id = path.split("/").at(-1);
      return new Response(
        JSON.stringify({
          id,
          title: "Report",
          text: "Original " + id,
          extraction: {
            cases: [
              {
                fields: {
                  a: {
                    status: "extracted",
                    value: id === "X" ? ["a", "b"] : ["b", "a"],
                  },
                  b: { status: "extracted", value: id },
                },
              },
            ],
          },
        }),
      );
    }),
  );
  render(
    <Comparison
      catalog={catalog}
      pair={{
        document_ids: ["X", "Y"],
        confidence: "medium",
        reason: "Shared evidence",
      }}
    />,
  );
  expect(await screen.findByText("Original X")).toBeTruthy();
  expect(screen.getByText("Original Y")).toBeTruthy();
  expect(screen.getByText("Same observation")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Show differences only" }),
  );
  expect(screen.queryByText("Same observation")).toBeNull();
  expect(screen.getByText("Different observation")).toBeTruthy();
});
