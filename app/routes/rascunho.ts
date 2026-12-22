import { redirect } from "react-router";

import { editorAction } from "~/texts/editor.server";
import type { Route } from "./+types/rascunho";

export const loader = () => redirect("/");

/** Saves a draft for the editor's own fetch: no navigation, so no page reload under the writer. */
export const action = async (args: Route.ActionArgs) => Response.json((await editorAction(args)).result);
