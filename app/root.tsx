import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  type ShouldRevalidateFunctionArgs,
} from "react-router";

import type { Route } from "./+types/root";
import { getUser } from "./auth/auth.server";
import { isOwner } from "./auth/owner.server";
import { envContext, executionContext } from "./context";
import { settleCredits } from "./credits/credits.server";
import { sellsCredits } from "./credits/purchases.server";
import { freeRoastsLeft, planRoastsLeft } from "./roast/roast.server";
import { keepsPage } from "./texts/editor.client-action";
import { countPending } from "./texts/public.server";
import { cookieLanguage, requestLanguage, saveLanguage } from "./ui/language.server";
import { SiteFooter } from "./ui/site-footer";
import { SiteHeader } from "./ui/site-header";
import { useLanguage, useStrings } from "./ui/use-strings";
import "./app.css";

const font = (file: string) =>
  ({ rel: "preload", href: `/fonts/${file}`, as: "font", type: "font/woff2", crossOrigin: "anonymous" }) as const;

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  font("archivo.woff2"),
  font("source-serif-4.woff2"),
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await getUser(request, env);
  // Someone who picked a language before signing in: the account takes that choice.
  const picked = cookieLanguage(request);
  if (user && !user.language && picked) {
    context.get(executionContext).waitUntil(saveLanguage(env.DB, user.id, picked));
  }
  return { language: requestLanguage(request, user), me: user && (await whoIs(env, user.id)) };
}

/** What the header shows of the user. */
async function whoIs(env: Env, userId: string) {
  const now = new Date();
  const [credits, freeLeft, planLeft, owner] = await Promise.all([
    settleCredits(env.DB, userId, now),
    freeRoastsLeft(env.DB, userId, now),
    planRoastsLeft(env.DB, userId, now),
    isOwner(env, userId),
  ]);
  return { credits, freeLeft, planLeft, sells: sellsCredits(env), owner, toReview: owner ? await countPending(env.DB) : 0 };
}
/**
 * The header's balance follows the pages' own: it loads again after a form, on another page and when a page
 * refreshes. Not between the versions of a text, which would wait for it. Never after a refusal or
 * offline: a failed load would take the editor away.
 */
export const shouldRevalidate = (args: ShouldRevalidateFunctionArgs) => {
  const { formMethod, currentUrl, nextUrl, actionResult, defaultShouldRevalidate } = args;
  if (!defaultShouldRevalidate || keepsPage(args) || actionResult?.result?.error || !navigator.onLine) return false;
  return (formMethod ?? "GET") !== "GET" || currentUrl.pathname !== nextUrl.pathname || currentUrl.search === nextUrl.search;
};

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={useLanguage()}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <>
      <Outlet />
      <SiteFooter />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const t = useStrings().crash;
  let message = t.oops;
  let details = t.unexpected;
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "404" : t.error;
    details =
      error.status === 404
        ? t.notFound
        : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <>
      <title>{`${details} · justwrite`}</title>
      <SiteHeader />
      <main className="faixa erro">
        <div className="plano">
          <h1>
            <strong>{message}</strong>
          </h1>
        </div>
        <div className="borda" aria-hidden="true" />
        <div className="papel">
          <p>{details}</p>
          <a className="btn vazado" href="/">
            {t.back}
          </a>
          {stack && (
            <pre>
              <code>{stack}</code>
            </pre>
          )}
        </div>
      </main>
    </>
  );
}
