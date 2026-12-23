import type { GithubProfile } from "better-auth/social-providers";

import { findForbiddenChars, normalizeText } from "~/domain/text";

export const MAX_NAME_CODE_POINTS = 100;
// GitHub logins: letters, digits and single hyphens, at most 39 characters.
const LOGIN = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
// No GitHub account predates the site's launch.
const GITHUB_LAUNCH = Date.UTC(2007, 9, 1);

/** The GitHub user behind a token, and their primary address when GitHub confirmed it. */
export async function fetchGithubProfile(accessToken: string | undefined) {
  const get = async (path: string): Promise<unknown> => {
    const headers = { Authorization: `Bearer ${accessToken}`, "User-Agent": "justwrite" };
    const response = await fetch(`https://api.github.com/${path}`, { headers });
    return response.ok ? response.json() : null;
  };
  const [profile, emails] = await Promise.all([get("user"), get("user/emails")]);
  const primary = Array.isArray(emails) && emails.find((e) => e.primary === true && e.verified === true);
  return profile ? { profile: profile as GithubProfile, email: primary ? String(primary.email) : undefined } : null;
}

export type GithubUserFields = {
  name: string;
  email: string;
  emailVerified: false;
  image: undefined;
  githubLogin: string;
  githubCreatedAt: Date | null;
};

/**
 * Maps the GitHub /user response, which is untrusted input, to user-row fields.
 * Throws when the id or login is unusable, so sign-in fails instead of storing them.
 */
export function githubProfileToUser(profile: Record<string, unknown>): GithubUserFields {
  const { id, login } = profile;
  if (!(typeof id === "number" && Number.isSafeInteger(id) && id > 0)) {
    throw new Error("Perfil do GitHub sem id válido.");
  }
  if (!(typeof login === "string" && LOGIN.test(login))) {
    throw new Error("Perfil do GitHub sem login válido.");
  }
  return {
    name: cleanName(profile.name) || login,
    // For an account without a confirmed address. Better Auth needs a unique email, so this one
    // is synthetic and undeliverable (RFC 2606 .invalid), keyed by the stable GitHub id.
    email: `github-${id}@justwrite.invalid`,
    emailVerified: false,
    image: undefined,
    githubLogin: login,
    githubCreatedAt: parseCreatedAt(profile.created_at),
  };
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = normalizeText(raw);
  const forbidden = new Set(findForbiddenChars(text).map((c) => c.index));
  let kept = "";
  let index = 0;
  for (const char of text) {
    if (!forbidden.has(index)) kept += char;
    index += char.length;
  }
  const oneLine = kept.replace(/\s+/g, " ").trim();
  return Array.from(oneLine).slice(0, MAX_NAME_CODE_POINTS).join("").trim();
}

function parseCreatedAt(raw: unknown): Date | null {
  if (typeof raw !== "string" || !ISO_DATE_TIME.test(raw)) return null;
  const time = Date.parse(raw);
  return Number.isNaN(time) || time < GITHUB_LAUNCH ? null : new Date(time);
}
