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

/** "confirm-email" is for who is signed in: the provider they already use tells the site their address. */
export async function goToProvider(to: "sign-in/social" | "link-social" | "confirm-email", provider: Provider) {
  const confirmEmail = to === "confirm-email";
  const { url } = await postAuth(confirmEmail ? "link-social" : to, { provider, confirmEmail });
  if (url) window.location.assign(url);
}
