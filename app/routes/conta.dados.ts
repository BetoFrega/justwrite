import { requireUser } from "~/auth/auth.server";
import { exportData } from "~/auth/export.server";
import { envContext } from "~/context";
import type { Route } from "./+types/conta.dados";

/** The user's data as a JSON file. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  return new Response(JSON.stringify(await exportData(env.DB, user.id), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="justwrite.json"',
      "Cache-Control": "no-store",
    },
  });
}
