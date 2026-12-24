import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { getUser } from "./auth/auth.server";
import { envContext, executionContext } from "./context";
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
  return { language: requestLanguage(request, user), signedIn: user !== null };
}
// Changing the language, signing in and signing out all reload the page.
export const shouldRevalidate = () => false;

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
