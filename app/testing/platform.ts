import { getPlatformProxy } from "wrangler";

const migrations = import.meta.glob<string>("/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Local bindings with an in-memory D1 that has every migration applied. Dispose it after. */
export async function startPlatform() {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  for (const sql of Object.values(migrations)) {
    for (const statement of sql.split("--> statement-breakpoint")) {
      await proxy.env.DB.prepare(statement).run();
    }
  }
  return proxy;
}
