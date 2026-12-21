import { useLocation } from "react-router";

import { LANGUAGES, type Language } from "~/domain/language";
import { useLanguage, useStrings } from "./use-strings";

const NAMES: Record<Language, { short: string; full: string }> = {
  "pt-BR": { short: "PT", full: "Português" },
  en: { short: "EN", full: "English" },
};

/** A plain form, so the whole page reloads in the new language, also without JavaScript. */
export function LanguageSwitch() {
  const { pathname, search } = useLocation();
  const current = useLanguage();
  return (
    <form method="post" action="/idioma" className="idioma" role="group" aria-label={useStrings().nav.language}>
      <input type="hidden" name="volta" value={pathname + search} />
      {LANGUAGES.map((language) => (
        <button
          key={language}
          type="submit"
          name="idioma"
          value={language}
          lang={language}
          aria-label={NAMES[language].full}
          aria-pressed={language === current}
        >
          {NAMES[language].short}
        </button>
      ))}
    </form>
  );
}
