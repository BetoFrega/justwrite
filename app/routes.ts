import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("textos", "routes/textos.tsx"),
  route("textos/:id", "routes/textos.$id.tsx"),
  route("rascunho", "routes/rascunho.ts"),
  route("idioma", "routes/idioma.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
] satisfies RouteConfig;
