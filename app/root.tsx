import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { SiteHeader } from "./ui/site-header";
import "./app.css";

const font = (file: string) =>
  ({ rel: "preload", href: `/fonts/${file}`, as: "font", type: "font/woff2", crossOrigin: "anonymous" }) as const;

export const links: Route.LinksFunction = () => [font("archivo.woff2"), font("source-serif-4.woff2")];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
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
  let message = "Ops!";
  let details = "Ocorreu um erro inesperado.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "404" : "Erro";
    details =
      error.status === 404
        ? "A página não foi encontrada."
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
            Voltar para hoje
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
