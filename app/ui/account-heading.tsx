import { NavLink } from "react-router";

import { SignOut } from "./sign-out";
import { useStrings } from "./use-strings";

/** The top of the account's pages: the settings and, while they are for sale, the credits. */
export function AccountHeading({ sells }: { sells: boolean }) {
  const { account: t } = useStrings();
  return (
    <div className="topo-conta">
      <h1>{t.heading}</h1>
      <div>
        {sells && (
          <nav className="abas" aria-label={t.heading}>
            <NavLink to="/conta">{t.settings}</NavLink>
            <NavLink to="/creditos">{t.credits}</NavLink>
          </nav>
        )}
        <SignOut />
      </div>
    </div>
  );
}
