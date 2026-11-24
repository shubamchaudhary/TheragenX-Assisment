import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Source } from "./Source";
afterEach(cleanup);
it("addresses Unicode code points and lets a quote select its field", () => {
  const pick = vi.fn();
  render(
    <Source
      text="📄 dose 8"
      fields={{
        quantity: {
          status: "extracted",
          provenance: [{ start: 2, end: 8, quote: "dose 8" }],
        },
      }}
      selected=""
      onSelect={pick}
    />,
  );
  const quote = screen.getByRole("button", { name: "dose 8" });
  fireEvent.click(quote);
  expect(pick).toHaveBeenCalledWith("quantity");
  expect(quote.textContent).toBe("dose 8");
});
