import type { AppUser } from "~/auth/auth.server";
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from "~/domain/language";

const COOKIE = "__Host-idioma";
const YEAR_S = 365 * 24 * 60 * 60;

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

/** The language picked on this browser, if any. */
export function cookieLanguage(request: Request): Language | undefined {
  const cookies = (request.headers.get("Cookie") ?? "").split(/;\s*/);
  const value = cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return isLanguage(value) ? value : undefined;
}

export const languageCookie = (language: Language) =>
  `${COOKIE}=${language}; Max-Age=${YEAR_S}; Path=/; HttpOnly; Secure; SameSite=Lax`;

/** The browser's favorite among ours; English when it asks only for others. */
function browserLanguage(request: Request): Language {
  const header = request.headers.get("Accept-Language")?.trim();
  if (!header || header === "*") return DEFAULT_LANGUAGE;
  const [favorite] = header
    .split(",")
    .map((item) => {
      const [tag, ...params] = item.trim().toLowerCase().split(/\s*;\s*/);
      const q = params.find((p) => p.startsWith("q="));
      const language = LANGUAGES.find((l) => l.slice(0, 2) === tag.split("-")[0]);
      return { language, q: q ? Number(q.slice(2)) : 1 };
    })
    .filter(({ language, q }) => language && q > 0)
    .sort((a, b) => b.q - a.q);
  return favorite?.language ?? "en";
}

/** The account's choice, else this browser's, else what the browser asks for. */
export const requestLanguage = (request: Request, user: Pick<AppUser, "language"> | null): Language =>
  user?.language ?? cookieLanguage(request) ?? browserLanguage(request);

export const saveLanguage = (d1: D1Database, userId: string, language: Language) =>
  d1.prepare("UPDATE user SET language = ?2 WHERE id = ?1").bind(userId, language).run();
