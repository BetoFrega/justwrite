import { data } from "react-router";

/** An address with no page. As a route it gets the root's data, so the 404 keeps the reader's language and places. */
export function loader() {
  throw data(null, { status: 404 });
}

export default function Nowhere() {
  return null;
}
