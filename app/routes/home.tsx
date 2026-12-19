import { getUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "justwrite" },
    { name: "description", content: "Treino diário de escrita criativa." },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = await getUser(request, context.get(envContext));
  const loginFailed = new URL(request.url).searchParams.get("erro") === "login";
  return { user: user && { name: user.name }, loginFailed };
}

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

export default function Home({ loaderData }: Route.ComponentProps) {
  const { user, loginFailed } = loaderData;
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
          {user.name}{" "}
          <button type="button" onClick={signOut}>
            Sair
          </button>
        </p>
      ) : (
        <button type="button" className="mt-4" onClick={signIn}>
          Entrar com GitHub
        </button>
      )}
    </main>
  );
}
