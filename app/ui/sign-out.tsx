import { postAuth } from "./providers";
import { useStrings } from "./use-strings";

async function signOut() {
  await postAuth("sign-out", {});
  window.location.assign("/");
}

export function SignOut() {
  return (
    <button type="button" onClick={signOut}>
      {useStrings().nav.signOut}
    </button>
  );
}
