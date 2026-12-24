/** Pages that need an account and can be opened by a link. Nothing else is a place to go back to after signing in. */
const PAGE = /^\/(?:textos|temas|conta|denuncias)(?:\/\w+)*(?:\?[\w=&-]*)?$/;

export const backPath = (path: unknown): string | undefined =>
  typeof path === "string" && PAGE.test(path) ? path : undefined;

/** The sign-in page, which returns to the page asked for. */
export function signInUrl(request: Request): string {
  const { pathname, search } = new URL(request.url);
  const back = request.method === "GET" ? backPath(pathname + search) : undefined;
  return back ? `/?${new URLSearchParams({ volta: back })}` : "/";
}
