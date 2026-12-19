import { createContext } from "react-router";

/** Worker bindings and secrets, set per request in workers/app.ts. */
export const envContext = createContext<Env>();
/** The request's ExecutionContext, for work that outlives the response (ctx.waitUntil). */
export const executionContext = createContext<ExecutionContext>();
