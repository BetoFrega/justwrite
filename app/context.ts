import { createContext } from "react-router";

/** Worker bindings and secrets, set per request in workers/app.ts. */
export const envContext = createContext<Env>();
/** The request's ExecutionContext, for work that outlives the response (ctx.waitUntil). */
export const executionContext = createContext<ExecutionContext>();
/** This request's CSP nonce, set in workers/app.ts and sent in its Content-Security-Policy. */
export const nonceContext = createContext<string>();
/** The country the request came from, by its IP; null where Cloudflare does not say. */
export const countryContext = createContext<string | null>(null);
