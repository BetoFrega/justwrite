import { useEffect, useRef, useState } from "react";

import { normalizeText } from "~/domain/text";
import type { Draft, SaveResult } from "./texts.server";

const AUTOSAVE_EVERY_MS = 3000;
const SAVE_TIMEOUT_MS = 15_000;

export type SaveState = Exclude<SaveResult, { saved: unknown }> | "saved" | "offline" | undefined;
/** What this browser holds until the server has it. base: the server's draft it was typed over. */
type Backup = { base: Draft; draft: Draft };

const clean = (text: string) => normalizeText(text).trim();
export const sameDraft = (a: Draft, b: Draft) => clean(a.title) === clean(b.title) && clean(a.body) === clean(b.body);

/** Pages pass their whole text; the save takes exactly these fields. */
const justDraft = ({ title, body }: Draft): Draft => ({ title, body });

// Storage may be full or blocked; the server copy is the one that counts.
function readBackup(key: string): Backup | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}
function writeBackup(key: string, backup: Backup | undefined) {
  try {
    if (backup) localStorage.setItem(key, JSON.stringify(backup));
    else localStorage.removeItem(key);
  } catch {}
}

/**
 * The text being typed, saved every few seconds and when the page goes away. A failed save never
 * touches the editor: the text waits in this browser, and the next tick tries again. Across tabs
 * the last save wins. `onServer` is the draft the page loaded with.
 */
export function useDraft(userId: string, promptId: number, initial: Draft, onServer: Draft, onSaved: () => void) {
  const key = `rascunho:${userId}:${promptId}`;
  const [draft, setDraft] = useState(() => justDraft(initial));
  const [saveState, setSaveState] = useState<SaveState>();
  const current = useRef(draft);
  const saved = useRef(justDraft(onServer));
  const refused = useRef<Draft>(undefined);
  const saving = useRef(false);

  function edit(change: Partial<Draft>) {
    current.current = { ...current.current, ...change };
    setDraft(current.current);
    const unsaved = !sameDraft(current.current, saved.current);
    writeBackup(key, unsaved ? { base: saved.current, draft: current.current } : undefined);
  }

  async function save(leaving = false) {
    const sending = current.current;
    if (sameDraft(sending, saved.current) || sending === refused.current || (saving.current && !leaving)) return;
    saving.current = true;
    const form = new FormData();
    for (const [name, value] of Object.entries({ intent: "salvar", promptId: String(promptId), ...sending })) {
      form.set(name, value);
    }
    try {
      const signal = AbortSignal.timeout(SAVE_TIMEOUT_MS);
      const response = await fetch("/rascunho", { method: "POST", body: form, keepalive: leaving, signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = (await response.json()) as SaveResult;
      if ("saved" in result) {
        saved.current = sending;
        if (sameDraft(current.current, sending)) writeBackup(key, undefined);
        else writeBackup(key, { base: sending, draft: current.current });
        onSaved();
      } else if (!("error" in result && result.error === "signed_out")) {
        // The same draft would be refused again; the next change is worth another try.
        refused.current = sending;
      }
      setSaveState("saved" in result ? "saved" : result);
    } catch {
      setSaveState("offline");
    } finally {
      saving.current = false;
    }
  }

  /** The save button: also tries again what was refused, and says so when nothing is left to save. */
  function saveNow() {
    refused.current = undefined;
    if (sameDraft(current.current, saved.current)) setSaveState("saved");
    else void save();
  }

  const latestSave = useRef(save);
  latestSave.current = save;
  useEffect(() => {
    const backup = readBackup(key);
    if (backup && sameDraft(backup.base, saved.current) && sameDraft(current.current, saved.current)) {
      current.current = backup.draft;
      setDraft(backup.draft);
    }
    const timer = setInterval(() => latestSave.current(), AUTOSAVE_EVERY_MS);
    const leave = () => void latestSave.current(true);
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [key]);

  return { draft, edit, saveNow, saveState };
}
