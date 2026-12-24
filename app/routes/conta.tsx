import { data, Form, Link, redirect, useRevalidator } from "react-router";

import { getUser, requireUser } from "~/auth/auth.server";
import { signInUrl } from "~/auth/back";
import { signInsOf } from "~/auth/connect.server";
import { deleteAccount } from "~/auth/delete-account.server";
import { cleanName, MAX_NAME_CODE_POINTS } from "~/auth/github-profile";
import { envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { sellsCredits } from "~/credits/purchases.server";
import { AddressNews, useReminder } from "~/reminder/offer";
import { mailSettings, type MailSettings } from "~/reminder/reminder.server";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { ConfirmDelete } from "~/ui/confirm-delete";
import { PROVIDER_NAMES, useProvider } from "~/ui/providers";
import { SignOut } from "~/ui/sign-out";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/conta";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).account.heading} · justwrite` }];

/** Signed out, the page only says goodbye to who just deleted their account. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await getUser(request, env);
  const { searchParams } = new URL(request.url);
  if (!user && !searchParams.has("excluida")) throw redirect(signInUrl(request));
  return {
    name: user?.name ?? null,
    signIns: user ? await signInsOf(env, user.id) : [],
    mail: user ? await mailSettings(env.DB, user.id, new Date()) : null,
    // Shown only while credits are for sale.
    credits: user && sellsCredits(env) ? await settleCredits(env.DB, user.id, new Date()) : null,
    notice: connectNotice(searchParams),
  };
}

/** What came of connecting a second provider, from where api.auth.ts and Better Auth send the user back. */
function connectNotice(params: URLSearchParams): "done" | "taken" | "other" | "failed" | null {
  if (params.has("conectada")) return "done";
  if (!params.has("erro")) return null;
  if (params.get("erro") === "outra") return "other";
  return params.get("error") === "account_already_linked_to_different_user" ? "taken" : "failed";
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  if (fields.intent === "excluir") {
    requireFields(fields, ["intent"]);
    await deleteAccount(env.DB, user.id, new Date());
    // Drafts not saved yet wait in this browser's storage.
    return redirect("/conta?excluida", { status: 303, headers: { "Clear-Site-Data": '"storage"' } });
  }
  requireFields(fields, ["intent", "nome"]);
  const name = cleanName(fields.nome);
  if (fields.intent !== "nome" || !name) throw data("Pedido inválido.", { status: 400 });
  await env.DB.prepare("UPDATE user SET name = ?2 WHERE id = ?1").bind(user.id, name).run();
  return { saved: true };
}

export default function Account({ loaderData: { name, signIns, mail, credits, notice }, actionData }: Route.ComponentProps) {
  const { account: t, connect, reminder, buying, credits: count } = useStrings();
  const provider = useProvider();
  if (name === null || !mail) {
    return (
      <>
        <SiteHeader />
        <main className="pagina legal">
          <h1>{t.gone}</h1>
          <p>{t.goneWhat}</p>
        </main>
      </>
    );
  }
  return (
    <>
      <SiteHeader nav>
        <SignOut />
      </SiteHeader>
      <main className="pagina conta">
        <h1>{t.heading}</h1>
        {notice && <p role={notice === "done" ? "status" : "alert"}>{connect[notice]}</p>}
        <section>
          <h2>{t.name}</h2>
          <div>
            <p>{t.nameWhy}</p>
            <Form method="post" className="ajuste">
              <input type="hidden" name="intent" value="nome" />
              <input name="nome" aria-label={t.name} defaultValue={name} maxLength={MAX_NAME_CODE_POINTS} pattern=".*\S.*" required />
              <button type="submit" className="btn vazado">
                {t.saveName}
              </button>
              <span role="status">{actionData && t.nameSaved}</span>
            </Form>
          </div>
        </section>
        <section>
          <h2>{connect.heading}</h2>
          <div>
            {signIns.length > 1 && <p>{connect.why}</p>}
            <ul className="logins">
              {signIns.map(({ provider: way, connected }) => (
                <li key={way}>
                  <b>{PROVIDER_NAMES[way]}</b>
                  {connected ? (
                    <span>{connect.connected}</span>
                  ) : (
                    <button type="button" className="btn vazado" disabled={provider.busy} onClick={() => provider.go("link-social", way)}>
                      {connect.go(PROVIDER_NAMES[way])}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {provider.failed && <p role="alert">{connect.failed}</p>}
          </div>
        </section>
        <section>
          <h2>{reminder.heading}</h2>
          <div>
            {mail.address ? (
              <>
                <p>
                  <b>{mail.address}</b>
                </p>
                <p>{reminder.addressWhy}</p>
              </>
            ) : (
              <p>{reminder.noAddress(PROVIDER_NAMES[mail.provider])}</p>
            )}
            {mail.news && (
              <p>
                <AddressNews mail={mail} />
              </p>
            )}
            <ul className="logins">
              <li>
                <div>
                  <b>{reminder.daily}</b>
                  <p>{reminder.dailyWhat}</p>
                </div>
                <ReminderSwitch mail={mail} />
              </li>
              <li>
                <div>
                  <b>{reminder.notices}</b>
                  <p>{reminder.noticesWhat}</p>
                </div>
                <span>{reminder.always}</span>
              </li>
            </ul>
          </div>
        </section>
        {credits !== null && (
          <section>
            <h2>{buying.heading}</h2>
            <div>
              <p>
                <b>{count(credits)}</b>
              </p>
              <p>
                <Link to="/creditos">{buying.manage}</Link>
              </p>
            </div>
          </section>
        )}
        <section>
          <h2>{t.data}</h2>
          <div>
            <p>{t.dataWhat}</p>
            <p>
              <a href="/conta/dados">{t.download}</a>
            </p>
          </div>
        </section>
        <section>
          <h2>{t.deleting}</h2>
          <div>
            <p>{t.what}</p>
            {credits !== null && <p>{buying.beforeDeleting}</p>}
            <p>{t.stays}</p>
            <ConfirmDelete button={t.delete} />
          </div>
        </section>
      </main>
    </>
  );
}

function ReminderSwitch({ mail }: { mail: MailSettings }) {
  const t = useStrings();
  const { revalidate } = useRevalidator();
  const { answer, send } = useReminder(mail, revalidate);
  // Turned on but with nowhere to write to, it still asks for the address.
  const on = mail.reminder && mail.address !== null;
  return (
    <div>
      <button type="button" className="btn vazado" disabled={answer === "sending"} onClick={() => send(!on)}>
        {on ? t.reminder.turnOff : t.reminder.turnOn}
      </button>
      {answer === "failed" && <p role="alert">{t.errors.not_saved}</p>}
    </div>
  );
}
