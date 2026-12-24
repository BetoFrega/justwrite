import { useState } from "react";
import { Link } from "react-router";

import { goToProvider, PROVIDER_NAMES } from "~/ui/providers";
import { useStrings } from "~/ui/use-strings";
import type { MailSettings } from "./reminder.server";

/** Answers the reminder from any page. Without an address, a yes goes on to the provider, which confirms it. */
export function useReminder({ address, provider }: MailSettings, onAnswer?: () => void) {
  const [answer, setAnswer] = useState<"yes" | "no" | "failed" | "sending">();
  async function send(wants: boolean) {
    setAnswer("sending");
    try {
      const response = await fetch("/conta/lembrete", { method: "POST", body: new URLSearchParams({ quer: wants ? "sim" : "nao" }) });
      // Signed out, the server redirects.
      if (response.status !== 204) throw new Error(`HTTP ${response.status}`);
      if (wants && !address) {
        await goToProvider("confirm-email", provider);
        // For who comes back without confirming.
        return setAnswer(undefined);
      }
      setAnswer(wants ? "yes" : "no");
      onAnswer?.();
    } catch {
      setAnswer("failed");
    }
  }
  return { answer, send };
}

/** The answer takes the place of the button that had the focus, and is read aloud. */
const focus = (element: HTMLElement | null) => element?.focus();

/** Tells of the change in the policy, for `mail.news`. */
export function AddressNews({ mail }: { mail: MailSettings }) {
  const t = useStrings();
  return <Link to="/privacidade">{mail.address ? t.reminder.addressKept : t.reminder.addressToBeKept}</Link>;
}

/** The daily reminder, where people write, until they say yes or no. */
export function ReminderOffer({ mail }: { mail: MailSettings }) {
  const t = useStrings();
  const { answer, send } = useReminder(mail);
  const busy = answer === "sending";
  if (answer === "yes") {
    return (
      <div className="pendente" tabIndex={-1} ref={focus}>
        <p>{t.reminder.offerOn(mail.address!)}</p>
        <Link to="/conta">{t.reminder.offerChange}</Link>
      </div>
    );
  }
  if (answer === "no") {
    return (
      <div className="pendente" tabIndex={-1} ref={focus}>
        <p>{t.reminder.offerOff}</p>
      </div>
    );
  }
  if (mail.answered) return null;
  return (
    <div className="pendente oferta">
      <p>
        <strong>{mail.paused ? t.reminder.offerPaused : t.reminder.offer}</strong> {mail.address ? t.reminder.offerTo(mail.address) : t.reminder.offerConfirm(PROVIDER_NAMES[mail.provider])}{" "}
        {mail.news && <AddressNews mail={mail} />}
      </p>
      <div>
        <button type="button" className="btn" disabled={busy} onClick={() => send(true)}>
          {t.reminder.offerYes}
        </button>
        <button type="button" className="lk" disabled={busy} onClick={() => send(false)}>
          {t.reminder.offerNo}
        </button>
      </div>
      {answer === "failed" && <p role="alert">{t.errors.not_saved}</p>}
    </div>
  );
}
