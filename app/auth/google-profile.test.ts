import { expect, test } from "vitest";

import { googleProfileToUser } from "./google-profile";

test("a Google name is cleaned, and an empty one gets a stand-in", () => {
  expect(googleProfileToUser({ sub: "1", name: "Ana\u200B" }).name).toBe("Ana");
  expect(googleProfileToUser({ sub: "1", name: "\u200B" }).name).toBe("justwriter");
  expect(googleProfileToUser({ sub: "1" }).name).toBe("justwriter");
});

test("a profile without a usable id is refused", () => {
  expect(() => googleProfileToUser({ sub: "1@x", name: "Ana" })).toThrow();
  expect(() => googleProfileToUser({ name: "Ana" })).toThrow();
});
