import { Link, useRouteLoaderData } from "react-router";

import { useStrings } from "./use-strings";

export function SiteFooter() {
  const { legal: t, account } = useStrings();
  const signedIn = useRouteLoaderData<{ signedIn: boolean }>("root")?.signedIn;
  return (
    <footer className="rodape">
      <Link to="/privacidade">{t.Privacy}</Link>
      <Link to="/termos">{t.Terms}</Link>
      {signedIn && <Link to="/conta">{account.heading}</Link>}
    </footer>
  );
}
