import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "./App";

const cat = {
  catalog_version: "sample",
  sections: [{ id: "sample", label: "Sample group" }],
  fields: [
    { id: "sample", type: "string", section: "sample", label: "Catalog label" },
  ],
};
const doc = {
  id: "DEMO",
  title: "Sample report",
  caseCount: 1,
  flags: [],
  reviewed: 0,
};
const data = {
  id: "DEMO",
  text: "Example text.",
  revision: "revision",
  reviews: {},
  extraction: {
    cases: [
      {
        case_index: 0,
        label: "Example",
        fields: { sample: { status: "unknown", note: "Missing evidence." } },
      },
    ],
    flags: [],
  },
};
beforeAll(() => {
  HTMLDialogElement.prototype.close = vi.fn();
  HTMLDialogElement.prototype.showModal = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mockApi(documents: unknown[], detail: unknown = data) {
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    let body: unknown;
    if (path === "/api/catalog") body = cat;
    else if (path === "/api/documents") body = documents;
    else if (init?.method === "PATCH")
      body = { "0/sample": { action: "accepted" } };
    else body = detail;
    return new Response(JSON.stringify(body));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
it("shows the loading and empty library states", async () => {
  mockApi([]);
  render(<App />);
  expect(screen.getByRole("status").textContent).toContain("Loading");
  expect(await screen.findByText("No reports to review")).toBeTruthy();
});
it("shows a reason for a case-free document", async () => {
  mockApi([doc], {
    ...data,
    extraction: { cases: [], flags: ["no_adverse_event"] },
  });
  render(<App />);
  expect(await screen.findByText("No case to review")).toBeTruthy();
  expect(screen.getByText("no adverse event")).toBeTruthy();
});
it("provides retry after a failed load", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("Source unavailable")),
  );
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Source unavailable",
  );
  mockApi([]);
  fireEvent.click(screen.getByText("Try again"));
  expect(await screen.findByText("No reports to review")).toBeTruthy();
});
it("saves a decision through the review API and updates progress", async () => {
  const fetch = mockApi([doc]);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
  await waitFor(() => expect(screen.getByText("1 / 1")).toBeTruthy());
  const call = fetch.mock.calls.find(([, init]) => init?.method === "PATCH");
  expect(call?.[0]).toBe("/api/documents/DEMO/cases/0/fields/sample");
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    action: "accepted",
    revision: "revision",
    previous: null,
  });
});
it("explains when the extraction predates the active catalog", async () => {
  mockApi([doc], {
    ...data,
    extraction: {
      catalog_version: "older",
      flags: [],
      cases: [{ case_index: 0, label: "Example", fields: {} }],
    },
  });
  render(<App />);
  const note = await screen.findByText(/Extraction predates the active catalog/);
  expect(note.parentElement?.textContent).toContain("catalog older");
  expect(note.parentElement?.textContent).toContain(
    "Not evaluated: Catalog label",
  );
});
it("marks a transcribed scan and links to the original", async () => {
  mockApi([doc], { ...data, format: "PDF", transcribed: true });
  render(<App />);
  expect(
    await screen.findByText("Machine transcription of a scan"),
  ).toBeTruthy();
  expect(
    screen.getByText("Open the scan").getAttribute("href"),
  ).toBe("/api/documents/DEMO/original");
});
it("locks a signed case and says who signed it", async () => {
  mockApi([doc], {
    ...data,
    signoffs: {
      "0": {
        reviewer: "Dr Reviewer",
        signedAt: "2026-11-25T10:00:00Z",
        checksPassed: 5,
        checksTotal: 5,
      },
    },
    checks: [[]],
  });
  render(<App />);
  expect(await screen.findByText(/Signed by Dr Reviewer/)).toBeTruthy();
  expect(screen.getByText(/Decisions on this case are locked/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
});
it("turns the report highlights and arrows off and remembers it", async () => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
  });
  mockApi([doc]);
  const view = render(<App />);
  const toggle = await screen.findByRole("button", { name: /Highlights on/ });
  expect(view.container.querySelector(".workbench.quiet")).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByRole("button", { name: /Highlights off/ })).toBeTruthy();
  expect(view.container.querySelector(".workbench.quiet")).not.toBeNull();
  expect(stored.get("folio.highlights")).toBe("off");
});
