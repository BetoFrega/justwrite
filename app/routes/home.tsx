import { Link } from "react-router";

import { getUser } from "~/auth/auth.server";
import { envContext, executionContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { DEFAULT_LANGUAGE } from "~/domain/language";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { Constraints, credits, Editor, formatDay, PromptPlane, stateLabel } from "~/texts/editor";
import { editorAction } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "justwrite" },
    { name: "description", content: "Treino diário de escrita criativa." },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  refillQueueInBackground(env, context.get(executionContext), DEFAULT_LANGUAGE);
  const user = await getUser(request, env);
  const loginFailed = new URL(request.url).searchParams.get("erro") === "login";
  const now = new Date();
  const prompt = await getTodaysPrompt(env.DB, DEFAULT_LANGUAGE, now);
  const shown = {
    id: prompt.id,
    theme: prompt.theme,
    constraints: constraintTexts(prompt, prompt.language),
    wordRange: wordRange(prompt),
    day: now,
  };
  if (!user) return { user: null, loginFailed, today: { prompt: shown, text: null } };
  const text = await getText(env.DB, user.id, { promptId: prompt.id }, now);
  return {
    user: { name: user.name, credits: await settleCredits(env.DB, user.id, now) },
    loginFailed,
    today: {
      prompt: shown,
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
  if (!user) return <Landing loginFailed={loginFailed} prompt={today.prompt} />;
  return (
    <>
      <SiteHeader nav>
        <span className="nome">{user.name}</span>
        <span>{credits(user.credits)}</span>
        <button type="button" onClick={signOut}>
          Sair
        </button>
      </SiteHeader>
      <main>
        <TodaysPrompt {...today} outcome={actionData} />
      </main>
    </>
  );
}

type Today = Route.ComponentProps["loaderData"]["today"];

/** Signed out: today's theme as the plane, what the practice is, and the way in. */
function Landing({ loginFailed, prompt }: { loginFailed: boolean; prompt: Today["prompt"] }) {
  return (
    <>
      <SiteHeader />
      <main>
        <div className="faixa">
          <div className="plano">
            <p className="tema">{prompt.theme}</p>
            <p className="data">
              <b>{formatDay(prompt.day)}</b>
              <span>tema de hoje</span>
            </p>
          </div>
          <div className="borda" aria-hidden="true" />
          <div className="papel convite">
            <h1>Treino diário de escrita criativa.</h1>
            <p>
              Todo dia sai um tema com algumas restrições. Você escreve, envia e recebe um roast: uma crítica
              feita por IA que aponta o que funcionou e o que faltou.
            </p>
            {loginFailed && <p role="alert">Não deu para entrar com o GitHub. Tente de novo.</p>}
            <button type="button" className="btn" onClick={signIn}>
              Entrar com GitHub
            </button>
          </div>
        </div>
        <section className="faixa hoje" aria-labelledby="restricoes">
          <h2 id="restricoes">Restrições de hoje</h2>
          <ol className="regras papel">
            {prompt.constraints.map((constraint) => (
              <li key={constraint}>{constraint}</li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}

function TodaysPrompt({ prompt, text, outcome }: Today & { outcome: Route.ComponentProps["actionData"] }) {
  const status = text && (
    <p>
      <Link to={`/textos/${text.id}`}>{stateLabel(text.state)}</Link>
    </p>
  );
  if (text?.state.status === "locked") {
    return (
      <PromptPlane prompt={prompt}>
        <h2 className="titulo">{text.title || "Sem título"}</h2>
        <div className="estado">{status}</div>
        <Constraints constraints={prompt.constraints} />
      </PromptPlane>
    );
  }
  return <Editor key={prompt.id} prompt={prompt} draft={text ?? { title: "", body: "" }} outcome={outcome} status={status} />;
}
