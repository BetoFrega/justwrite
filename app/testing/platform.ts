import { getPlatformProxy } from "wrangler";

const migrations = import.meta.glob<string>("/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Local bindings only (never Workers AI), with an in-memory D1 that has every migration applied. */
export async function startPlatform() {
  const proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  for (const sql of Object.values(migrations)) {
    for (const statement of sql.split("--> statement-breakpoint")) {
      await proxy.env.DB.prepare(statement).run();
    }
  }
  return proxy;
}
