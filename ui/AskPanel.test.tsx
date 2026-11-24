import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AskPanel } from "./AskPanel";
import { Source } from "./Source";
import type { FieldSpec } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const spec: FieldSpec = {
  id: "reading",
  label: "Reading",
  section: "group",
  type: "integer",
};
function mockAsk(response: unknown, status = 200) {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) =>
    path === "/api/assistant"
      ? new Response(JSON.stringify({ live: false, model: null }))
      : new Response(JSON.stringify(response), { status }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("asks about the selected field and turns citations into source links", async () => {
  const fetch = mockAsk({
    answer: "The header says 54 but the narrative says 45.",
    citations: [{ start: 9, end: 40, quote: "This 45-year-old man.", passage: 2 }],
    dropped: 1,
    model: "provider/model",
    recorded: true,
  });
  const onCite = vi.fn();
  render(
    <AskPanel
      documentId="DEMO"
      caseIndex={0}
      caseLabel="Mr X"
      spec={spec}
      field={{ status: "extracted", value: 54, confidence: "high" }}
      onCite={onCite}
      close={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("Offline · recorded answers only"),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByText("Does anything in the report contradict this Reading?"),
  );
  expect(
    await screen.findByText("The header says 54 but the narrative says 45."),
  ).toBeTruthy();
  const call = fetch.mock.calls.find(([path]) => path.endsWith("/ask"));
  expect(call?.[0]).toBe("/api/documents/DEMO/ask");
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    question: "Does anything in the report contradict this Reading?",
    caseIndex: 0,
    fieldId: "reading",
  });
  expect(screen.getByText("Reading · Mr X")).toBeTruthy();
  expect(screen.getByText(/1 citation could not be located/)).toBeTruthy();
  expect(screen.getByText(/Recorded answer · provider\/model/)).toBeTruthy();
  fireEvent.click(screen.getByText("This 45-year-old man."));
  expect(onCite).toHaveBeenCalledWith(
    expect.objectContaining({ start: 9, end: 40 }),
  );
});

it("asks about the whole report and shows an offline refusal", async () => {
  const fetch = mockAsk(
    { message: "No recorded answer for this question." },
    503,
  );
  render(
    <AskPanel
      documentId="DEMO"
      caseIndex={0}
      spec={spec}
      field={{ status: "unknown" }}
      onCite={vi.fn()}
      close={vi.fn()}
    />,
  );
  expect(screen.getByText("Why is Reading unknown?")).toBeTruthy();
  fireEvent.click(screen.getByText("Summarize this report in three sentences."));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "No recorded answer",
  );
  await waitFor(() => {
    const call = fetch.mock.calls.find(([path]) => path.endsWith("/ask"));
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      caseIndex: null,
      fieldId: null,
    });
  });
});

it("outlines and focuses a cited passage outside any field's evidence", () => {
  render(
    <Source
      text="One. Two."
      selected="observation"
      onSelect={() => {}}
      cited={{ start: 5, end: 9, quote: "Two." }}
      fields={{
        observation: {
          status: "extracted",
          provenance: [{ start: 0, end: 4, quote: "One." }],
        },
      }}
    />,
  );
  const mark = screen.getByText("Two.");
  expect(mark.getAttribute("data-cited")).toBe("true");
  expect(mark.getAttribute("data-focus")).toBe("true");
  expect(
    screen.getByRole("button", { name: "One." }).getAttribute("data-focus"),
  ).toBe("false");
});
