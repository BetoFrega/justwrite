import { Link } from "react-router";

import { getUser } from "~/auth/auth.server";
import { envContext, executionContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { constraintTexts } from "~/domain/prompt";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { credits, Editor, PromptDetails, stateLabel } from "~/texts/editor";
import { editorAction } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "justwrite" },
    { name: "description", content: "Treino diário de escrita criativa." },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  refillQueueInBackground(env, context.get(executionContext));
  const user = await getUser(request, env);
  const loginFailed = new URL(request.url).searchParams.get("erro") === "login";
  if (!user) return { user: null, loginFailed, today: null };
  const now = new Date();
  const prompt = await getTodaysPrompt(env.DB, now);
  const text = await getText(env.DB, user.id, { promptId: prompt.id }, now);
  return {
    user: { name: user.name, credits: await settleCredits(env.DB, user.id, now) },
    loginFailed,
    today: {
      prompt: { id: prompt.id, theme: prompt.theme, constraints: constraintTexts(prompt) },
      text: text && { id: text.id, title: text.title, body: text.body, state: text.state },
    },
  };
}

export const action = editorAction;

async function postAuth(path: string, body: object) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Falha na autenticação (${response.status}).`);
  return response.json() as Promise<{ url?: string }>;
}

async function signIn() {
  const { url } = await postAuth("sign-in/social", {});
  if (url) window.location.assign(url);
}

async function signOut() {
  await postAuth("sign-out", {});
  window.location.assign("/");
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { user, loginFailed, today } = loaderData;
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-3xl font-bold">justwrite</h1>
      <p className="mt-2">Treino diário de escrita criativa.</p>
      {loginFailed && (
        <p className="mt-4" role="alert">
          Não deu para entrar com o GitHub. Tente de novo.
        </p>
      )}
      {user ? (
        <p className="mt-4">
          {user.name} · {credits(user.credits)} <Link to="/textos">Meus textos</Link>{" "}
          <button type="button" onClick={signOut}>
            Sair
          </button>
        </p>
      ) : (
        <button type="button" className="mt-4" onClick={signIn}>
          Entrar com GitHub
        </button>
      )}
      {today && <TodaysPrompt {...today} outcome={actionData} />}
    </main>
  );
}

type Today = NonNullable<Route.ComponentProps["loaderData"]["today"]>;

function TodaysPrompt({ prompt, text, outcome }: Today & { outcome: Route.ComponentProps["actionData"] }) {
  return (
    <>
      <PromptDetails {...prompt} />
      {text && (
        <p>
          <Link to={`/textos/${text.id}`}>{stateLabel(text.state)}</Link>
        </p>
      )}
      {text?.state.status !== "locked" && (
        <Editor key={prompt.id} promptId={prompt.id} draft={text ?? { title: "", body: "" }} outcome={outcome} />
      )}
    </>
  );
}
