/** Pages that need an account and can be opened by a link. Nothing else is a place to go back to after signing in. */
const PAGE = /^\/(?:textos|temas|conta|creditos|denuncias)(?:\/\w+)*(?:\?[\w=&-]*)?$/;

export const backPath = (path: unknown): string | undefined =>
  typeof path === "string" && PAGE.test(path) ? path : undefined;

/** The sign-in page, which returns to the page asked for. A link inside the site asks for its data: /conta.data?_routes=… */
export function signInUrl(request: Request): string {
  const url = new URL(request.url);
  url.searchParams.delete("_routes");
  const back = request.method === "GET" ? backPath(url.pathname.replace(/\.data$/, "") + url.search) : undefined;
  return back ? `/?${new URLSearchParams({ volta: back })}` : "/";
}
