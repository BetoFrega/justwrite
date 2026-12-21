import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { DEFAULT_LANGUAGE } from "./domain/language";
import { SiteHeader } from "./ui/site-header";
import { useLanguage, useStrings } from "./ui/use-strings";
import "./app.css";

const font = (file: string) =>
  ({ rel: "preload", href: `/fonts/${file}`, as: "font", type: "font/woff2", crossOrigin: "anonymous" }) as const;

export const links: Route.LinksFunction = () => [font("archivo.woff2"), font("source-serif-4.woff2")];

// The site shows only the default language for now; everything that follows the reader's reads this.
export const loader = () => ({ language: DEFAULT_LANGUAGE });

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
  return <Outlet />;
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
