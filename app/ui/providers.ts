import { useState } from "react";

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
type Trip = "sign-in/social" | "link-social" | "confirm-email";

/** `back` is the page to open after signing in. */
export async function goToProvider(to: Trip, provider: Provider, back?: string) {
  const confirmEmail = to === "confirm-email";
  const { url } = await postAuth(confirmEmail ? "link-social" : to, { provider, confirmEmail, back });
  if (url) window.location.assign(url);
}

/** goToProvider for a button: `busy` while the provider's address is on its way, `failed` when it did not come. */
export function useProvider() {
  const [state, setState] = useState<"busy" | "failed">();
  async function go(...trip: Parameters<typeof goToProvider>) {
    setState("busy");
    try {
      await goToProvider(...trip);
      setState(undefined);
    } catch {
      setState("failed");
    }
  }
  return { go, busy: state === "busy", failed: state === "failed" };
}
