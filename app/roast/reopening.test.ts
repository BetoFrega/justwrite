import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { reloadOnReopening } from "./reopening";

const page = new EventTarget();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a page left open reloads once when the next paid roast can be asked for (JW-037 v2)", () => {
  vi.stubGlobal("navigator", { onLine: true });
  const reload = vi.fn();
  reloadOnReopening(60_000, reload);

  vi.advanceTimersByTime(59_999);
  expect(reload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(reload).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(600_000);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("offline at that time, it reloads when the connection is back; called off, never", () => {
  vi.stubGlobal("navigator", { onLine: false });
  const reload = vi.fn();
  const left = vi.fn();
  reloadOnReopening(1000, reload);
  const leave = reloadOnReopening(1000, left);

  vi.advanceTimersByTime(1000);
  expect(reload).not.toHaveBeenCalled();
  leave();
  page.dispatchEvent(new Event("online"));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(left).not.toHaveBeenCalled();
});
