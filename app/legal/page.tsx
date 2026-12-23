import type { Language } from "~/domain/language";
import { SiteHeader } from "~/ui/site-header";
import { useLanguage, useStrings } from "~/ui/use-strings";
import { UPDATED } from "./contact";
import * as en from "./en";
import * as pt from "./pt";

const DOCUMENTS: Record<Language, typeof pt> = { "pt-BR": pt, en };

/** A legal document in the reader's language, open to anyone: Google requires reading it without signing in. */
export function LegalPage({ name }: { name: "Privacy" | "Terms" }) {
  const t = useStrings().legal;
  const Document = DOCUMENTS[useLanguage()][name];
  return (
    <>
      <SiteHeader />
      <main className="pagina legal">
        <h1>{t[name]}</h1>
        <p className="sub">{t.updated(UPDATED)}</p>
        <Document />
      </main>
    </>
  );
}
