import { Form } from "react-router";

import { useStrings } from "./use-strings";

/** Deletes for good, after a ticked box. The whole page reloads, so nothing deleted stays on screen. */
export function ConfirmDelete({ button }: { button: string }) {
  return (
    <Form method="post" reloadDocument className="ajuste">
      <input type="hidden" name="intent" value="excluir" />
      <label>
        <input type="checkbox" required /> {useStrings().account.sure}
      </label>
      <button type="submit" className="btn">
        {button}
      </button>
    </Form>
  );
}
