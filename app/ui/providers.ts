import type { Provider } from "~/auth/connect.server";

export const PROVIDER_NAMES = { github: "GitHub", google: "Google" };

export async function postAuth(path: string, body: object) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Falha na autenticação (${response.status}).`);
  return response.json() as Promise<{ url?: string }>;
}

export async function goToProvider(path: "sign-in/social" | "link-social", provider: Provider) {
  const { url } = await postAuth(path, { provider });
  if (url) window.location.assign(url);
}
