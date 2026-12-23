import { data, Form } from "react-router";

import { envContext } from "~/context";
import { offLinkUser, turnReminderOff } from "~/reminder/reminder.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/lembrete";

export const meta = ({ matches }: Route.MetaArgs) => [
  { title: `${stringsOf(matches).reminder.off} · justwrite` },
  { name: "referrer", content: "no-referrer" },
];

async function linkedUser({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
  const user = await offLinkUser(context.get(envContext), new URL(request.url).searchParams);
  if (!user) throw data(null, { status: 404 });
  return user;
}

/** Opening the link changes nothing: mail scanners open every link. */
export async function loader(args: Route.LoaderArgs) {
  await linkedUser(args);
  return null;
}

/** The link's signature is the permission. Mail apps post here too, from no origin (RFC 8058). */
export async function action(args: Route.ActionArgs) {
  await turnReminderOff(args.context.get(envContext).DB, await linkedUser(args));
  return { off: true };
}

export default function ReminderOff({ actionData }: Route.ComponentProps) {
  const t = useStrings().reminder;
  return (
    <>
      <SiteHeader />
      <main className="pagina legal">
        <h1>{actionData ? t.isOff : t.off}</h1>
        {actionData ? (
          <p>{t.isOffWhat}</p>
        ) : (
          <Form method="post" className="ajuste">
            <button type="submit" className="btn">
              {t.off}
            </button>
          </Form>
        )}
      </main>
    </>
  );
}
