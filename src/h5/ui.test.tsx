import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Remote } from "./hooks";
import { RemoteList } from "./ui";

afterEach(cleanup);

const remote = (state: Partial<Remote<unknown>>): Remote<unknown> => ({
  data: undefined,
  error: undefined,
  loading: false,
  reload: () => undefined,
  ...state,
});

function shown(state: Partial<Remote<unknown>>, count: number): string {
  render(
    <RemoteList remote={remote(state)} count={count} empty={<p>empty</p>}>
      <p>rows</p>
    </RemoteList>,
  );
  return document.body.textContent ?? "";
}

describe("RemoteList", () => {
  it("shows an error only while there is nothing to show", () => {
    expect(shown({ error: new Error("boom") }, 0)).toContain("boom");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    cleanup();
    expect(shown({ error: new Error("boom"), data: {} }, 2)).toBe("rows");
  });

  it("shows loading before the first data, then empty or rows", () => {
    expect(shown({ loading: true }, 0)).toBe("Loading…");
    cleanup();
    expect(shown({ loading: true, data: {} }, 0)).toBe("empty");
    cleanup();
    expect(shown({ data: {} }, 3)).toBe("rows");
  });
});
