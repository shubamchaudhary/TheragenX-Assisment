import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AskPanel, parseEvents } from "./AskPanel";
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
const sse = (name: string, data: unknown) =>
  `event:${name}\ndata:${JSON.stringify(data)}\n\n`;
const encode = (text: string) => new TextEncoder().encode(text);
const answer = {
  answer: "It conflicts. The header says 54 [9] but the narrative says 45 [22, 40].",
  citations: [
    { start: 1, end: 8, quote: "Age: 54", passage: 9 },
    { start: 30, end: 60, quote: "This 45-year-old man.", passage: 22 },
  ],
  dropped: 1,
  unresolved: [40],
  followups: ["Which age does the referral letter give?", "Who reported it?"],
  model: "provider/model",
  recorded: true,
};

/** A stream that sends the first delta, then waits for {@code release} before finishing. */
function streamingFetch() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const calls: { path: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/assistant")
      return new Response(JSON.stringify({ live: false, model: null }));
    calls.push({ path, body: JSON.parse(String(init?.body)) });
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(encode(sse("delta", { text: "It conflicts. The hea" })));
        await gate;
        controller.enqueue(
          encode(sse("delta", { text: answer.answer.slice(21) }) + sse("done", answer)),
        );
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  vi.stubGlobal("fetch", fetch);
  return { calls, release };
}

it("writes the answer live, then links inline citations and offers follow-ups", async () => {
  const { calls, release } = streamingFetch();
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
  fireEvent.click(
    screen.getByText("Does anything in the report contradict this Reading?"),
  );
  expect(await screen.findByText("It conflicts. The hea")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop the answer" })).toBeTruthy();
  release();
  const chip = await screen.findByRole("button", { name: "¶22" });
  fireEvent.click(chip);
  expect(onCite).toHaveBeenCalledWith(expect.objectContaining({ start: 30 }));
  expect(screen.getByText("¶40?")).toBeTruthy();
  expect(screen.getByText(/1 citation could not be located/)).toBeTruthy();
  expect(screen.getByText(/Recorded answer · provider\/model/)).toBeTruthy();
  expect(calls[0].path).toBe("/api/documents/DEMO/ask/stream");
  expect(calls[0].body).toEqual({
    question: "Does anything in the report contradict this Reading?",
    caseIndex: 0,
    fieldId: "reading",
    history: [],
  });

  fireEvent.click(screen.getByText("Which age does the referral letter give?"));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1].body).toEqual({
    question: "Which age does the referral letter give?",
    caseIndex: 0,
    fieldId: "reading",
    history: [
      {
        question: "Does anything in the report contradict this Reading?",
        answer: answer.answer,
      },
    ],
  });
});

it("shows a refusal sent inside the stream and an HTTP error before it", async () => {
  const fetch = vi.fn(async (path: string) => {
    if (path === "/api/assistant")
      return new Response(JSON.stringify({ live: false, model: null }));
    return fetch.mock.calls.length < 3
      ? new Response(
          sse("error", { status: 503, message: "No recorded answer for this question." }),
          { headers: { "Content-Type": "text/event-stream" } },
        )
      : new Response(JSON.stringify({ message: "Unknown case or field" }), {
          status: 404,
        });
  });
  vi.stubGlobal("fetch", fetch);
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
  fireEvent.click(screen.getByText("Why is Reading unknown?"));
  expect(await screen.findByText("Unknown case or field")).toBeTruthy();
});

it("parses complete events and keeps a partial tail for the next chunk", () => {
  const first = parseEvents('event:delta\ndata:{"text":"a"}\n\nevent:del');
  expect(first.events).toEqual([{ name: "delta", data: '{"text":"a"}' }]);
  const second = parseEvents(first.rest + 'ta\ndata: {"text":"b"}\n\n');
  expect(second.events).toEqual([{ name: "delta", data: '{"text":"b"}' }]);
  expect(second.rest).toBe("");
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
