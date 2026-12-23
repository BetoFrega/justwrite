import { LegalPage } from "~/legal/page";
import { stringsOf } from "~/ui/strings";
import type { Route } from "./+types/privacidade";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).legal.Privacy} · justwrite` }];

export default function Privacy() {
  return <LegalPage name="Privacy" />;
}
