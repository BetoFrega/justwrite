import { useRouteLoaderData } from "react-router";

import { DEFAULT_LANGUAGE, type Language } from "~/domain/language";
import { STRINGS, type Strings } from "./strings";

/** The reader's language, from the root loader; the default when that loader failed. */
export const useLanguage = (): Language =>
  useRouteLoaderData<{ language: Language }>("root")?.language ?? DEFAULT_LANGUAGE;

export const useStrings = (): Strings => STRINGS[useLanguage()];

/** The lang attribute for text in a prompt's language, only when it differs from the page's. */
export function useLangOf(language: Language): Language | undefined {
  return language === useLanguage() ? undefined : language;
}
