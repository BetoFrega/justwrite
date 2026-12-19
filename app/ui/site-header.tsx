import { Link, NavLink } from "react-router";

/** The wordmark and, for a signed-in user, the two places they work in. */
export function SiteHeader({ nav = false, children }: { nav?: boolean; children?: React.ReactNode }) {
  return (
    <header className="topo">
      <Link className="marca" to="/" aria-label="justwrite">
        <span>just</span>
        <span>write</span>
      </Link>
      {nav && (
        <nav aria-label="Principal">
          <NavLink to="/" end>
            hoje
          </NavLink>
          <NavLink to="/textos">meus textos</NavLink>
        </nav>
      )}
      {children && <div className="quem">{children}</div>}
    </header>
  );
}
