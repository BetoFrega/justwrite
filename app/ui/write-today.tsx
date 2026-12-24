import { Link } from "react-router";

import { useStrings } from "./use-strings";

/** An empty list: why it is empty, and the way to start filling it. */
export function WriteToday({ why }: { why: string }) {
  return (
    <div className="vazio">
      <p>{why}</p>
      <Link to="/" className="btn">
        {useStrings().texts.writeToday}
      </Link>
    </div>
  );
}
