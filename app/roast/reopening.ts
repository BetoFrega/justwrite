/**
 * Reloads an open page's data `delay` ms from now, when the hourly cap on paid roasts makes room for
 * another. Offline then, it waits for the connection: a reload would only bring the error page.
 * Returns the way to call it off.
 */
export function reloadOnReopening(delay: number, reload: () => void): () => void {
  const timer = setTimeout(() => {
    if (navigator.onLine) reload();
    else addEventListener("online", reload, { once: true });
  }, delay);
  return () => {
    clearTimeout(timer);
    removeEventListener("online", reload);
  };
}
