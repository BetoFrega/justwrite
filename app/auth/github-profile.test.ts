import { describe, expect, test } from "vitest";

import { githubProfileToUser } from "./github-profile";

const profile = {
  id: 583231,
  login: "octocat",
  name: "  The Octocat  ",
  email: "octocat@github.com",
  avatar_url: "https://avatars.githubusercontent.com/u/583231",
  created_at: "2011-01-25T18:44:36Z",
};

test("maps a GitHub profile to user fields, with a synthetic email and no avatar", () => {
  expect(githubProfileToUser(profile)).toEqual({
    name: "The Octocat",
    email: "github-583231@justwrite.invalid",
    emailVerified: false,
    image: undefined,
    githubLogin: "octocat",
    githubCreatedAt: new Date("2011-01-25T18:44:36Z"),
  });
});

test("strips invisible and control characters from the name and clamps it to 100 code points", () => {
  const name = "Ana\u202E\u200B\nMaria " + "x".repeat(200);
  const { name: cleaned } = githubProfileToUser({ ...profile, name });
  expect(cleaned).toBe(`Ana Maria ${"x".repeat(90)}`);
});

test("falls back to the login when the name is missing or only invisible characters", () => {
  expect(githubProfileToUser({ ...profile, name: null }).name).toBe("octocat");
  expect(githubProfileToUser({ ...profile, name: "\u200B\u2066 " }).name).toBe("octocat");
});

describe("stores no creation date when created_at is malformed", () => {
  test.each([
    ["missing", undefined],
    ["not ISO", "25/01/2011"],
    ["impossible date", "2011-13-45T18:44:36Z"],
    ["before GitHub existed", "1970-01-01T00:00:00Z"],
  ])("%s", (_, created_at) => {
    expect(githubProfileToUser({ ...profile, created_at }).githubCreatedAt).toBeNull();
  });
});

test("rejects a profile whose login or id GitHub would never send", () => {
  expect(() => githubProfileToUser({ ...profile, login: "octo cat<script>" })).toThrow(
    "Perfil do GitHub sem login válido.",
  );
  expect(() => githubProfileToUser({ ...profile, id: "583231" })).toThrow(
    "Perfil do GitHub sem id válido.",
  );
});
