import { defineConfig } from "drizzle-kit";

// Generates SQL only. Apply with `wrangler d1 migrations apply DB --local`.
export default defineConfig({
  dialect: "sqlite",
  schema: "./app/db/schema.ts",
  out: "./migrations",
});
