import { LegalPage } from "~/legal/page";
import { stringsOf } from "~/ui/strings";
import type { Route } from "./+types/termos";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).legal.Terms} · justwrite` }];

export default function Terms() {
  return <LegalPage name="Terms" />;
}
