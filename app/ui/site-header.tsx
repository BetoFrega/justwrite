import { Link, NavLink, useLocation, useRouteLoaderData } from "react-router";

import type { loader } from "~/root";
import { LanguageSwitch } from "./language-switch";
import { useStrings } from "./use-strings";

/** The same on every page: the places of the site, what the user has left for roasts, and the language. */
export function SiteHeader() {
  const me = useRouteLoaderData<typeof loader>("root")?.me;
  const strings = useStrings();
  const t = strings.nav;
  const { pathname } = useLocation();
  const balance = me && [me.freeLeft > 0 && t.free(me.freeLeft), me.planLeft > 0 && t.plan(me.planLeft), strings.credits(me.credits)].filter(Boolean).join(" · ");
  return (
    <header className="topo">
      <Link className="marca" to="/" aria-label="justwrite">
        <img src="/logo.svg" width="101" height="107" alt="" />
      </Link>
      {me && (
        <nav aria-label={t.label}>
          <NavLink to="/" end>
            {t.today}
          </NavLink>
          <NavLink to="/textos">{t.texts}</NavLink>
          <NavLink to="/temas">{t.read}</NavLink>
          {/* Credits are a part of the account. */}
          <Link to="/conta" aria-current={/^\/(conta|creditos)/.test(pathname) ? "page" : undefined}>
            {t.account}
          </Link>
          {me.owner && (
            <NavLink to="/denuncias">
              {t.reports}
              {me.toReview > 0 && ` (${me.toReview})`}
            </NavLink>
          )}
        </nav>
      )}
      <div className="quem">
        {me && (me.sells ? <Link to="/creditos">{balance}</Link> : <span>{balance}</span>)}
        {!me && pathname !== "/" && <Link to="/">{t.signIn}</Link>}
      </div>
      <LanguageSwitch />
    </header>
  );
}
