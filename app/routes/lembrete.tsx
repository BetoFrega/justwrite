import { data, Form, Link } from "react-router";

import { envContext } from "~/context";
import { readReminderLink, turnReminderOff, turnReminderOn } from "~/reminder/reminder.server";
import { SiteHeader } from "~/ui/site-header";
import { requestLanguage } from "~/ui/language.server";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/lembrete";

export const meta = ({ matches, loaderData }: Route.MetaArgs) => {
  const { keep, off } = stringsOf(matches).reminder;
  return [{ title: `${loaderData?.wish === "keep" ? keep : off} · justwrite` }];
};

async function readLink({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
  const link = await readReminderLink(context.get(envContext), new URL(request.url).searchParams);
  if (!link) throw data(null, { status: 404 });
  return link;
}

/** Opening the link changes nothing: mail scanners open every link. */
export async function loader(args: Route.LoaderArgs) {
  const { wish } = await readLink(args);
  return { wish };
}

/** The link's signature is the permission. Mail apps post here too, from no origin (RFC 8058). */
export async function action(args: Route.ActionArgs) {
  const { userId, wish } = await readLink(args);
  const { DB } = args.context.get(envContext);
  if (wish === "keep") await turnReminderOn(DB, userId, requestLanguage(args.request, null));
  else await turnReminderOff(DB, userId);
  return { done: true };
}

export default function ReminderLink({ loaderData, actionData }: Route.ComponentProps) {
  const { reminder: t, account } = useStrings();
  const [button, done, what] = loaderData.wish === "keep" ? [t.keep, t.isKept, t.isKeptWhat] : [t.off, t.isOff, t.isOffWhat];
  return (
    <>
      <SiteHeader />
      <main className="pagina legal">
        <h1>{actionData ? done : button}</h1>
        {actionData ? (
          <>
            <p>{what}</p>
            <p>
              <Link to="/conta">{account.heading}</Link>
            </p>
          </>
        ) : (
          <Form method="post" className="ajuste">
            <button type="submit" className="btn">
              {button}
            </button>
          </Form>
        )}
      </main>
    </>
  );
}
