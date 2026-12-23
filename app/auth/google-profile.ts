import { cleanName } from "./github-profile";

/**
 * Maps the claims of a Google ID token to user-row fields. Throws without a usable id, so
 * sign-in fails instead of storing it.
 */
export function googleProfileToUser({ sub, name }: { sub?: unknown; name?: unknown }) {
  if (!(typeof sub === "string" && /^\d{1,255}$/.test(sub))) throw new Error("Perfil do Google sem id válido.");
  return {
    name: cleanName(name) || "justwriter",
    // Synthetic, as for GitHub, when there is no confirmed address.
    email: `google-${sub}@justwrite.invalid`,
    emailVerified: false,
    image: undefined,
    // The column is NOT NULL, and dropping that means rebuilding a table others cascade from.
    githubLogin: "",
  };
}
