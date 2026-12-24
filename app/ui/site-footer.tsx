import { Link } from "react-router";

import { useStrings } from "./use-strings";

export function SiteFooter() {
  const { legal: t } = useStrings();
  return (
    <footer className="rodape">
      <Link to="/privacidade">{t.Privacy}</Link>
      <Link to="/termos">{t.Terms}</Link>
    </footer>
  );
}
