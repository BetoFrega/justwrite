import { envContext } from "~/context";
import { createAuth, isPublicAuthPath } from "~/auth/auth.server";
import type { Route } from "./+types/api.auth";

function handle({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
  if (!isPublicAuthPath(new URL(request.url).pathname)) {
    return new Response("Not Found", { status: 404 });
  }
  return createAuth(context.get(envContext)).handler(request);
}

export const loader = handle;
export const action = handle;
