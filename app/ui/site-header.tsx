import { Link, NavLink } from "react-router";

import { LanguageSwitch } from "./language-switch";
import { useStrings } from "./use-strings";

/** The logo and, for a signed-in user, the places they write and read in. */
export function SiteHeader({ nav = false, children }: { nav?: boolean; children?: React.ReactNode }) {
  const t = useStrings().nav;
  return (
    <header className="topo">
      <Link className="marca" to="/" aria-label="justwrite">
        <img src="/logo.svg" width="101" height="107" alt="" />
      </Link>
      {nav && (
        <nav aria-label={t.label}>
          <NavLink to="/" end>
            {t.today}
          </NavLink>
          <NavLink to="/textos">{t.texts}</NavLink>
          <NavLink to="/temas">{t.read}</NavLink>
          <NavLink to="/conta">{t.account}</NavLink>
        </nav>
      )}
      {children && <div className="quem">{children}</div>}
      <LanguageSwitch />
    </header>
  );
}
