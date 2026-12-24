import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("textos", "routes/textos.tsx"),
  route("textos/:id", "routes/textos.$id.tsx"),
  route("textos/:id/excluir", "routes/textos.$id.excluir.tsx"),
  route("temas", "routes/temas.tsx"),
  route("temas/:id", "routes/temas.$id.tsx"),
  route("temas/:id/:texto", "routes/temas.$id.$texto.tsx"),
  route("denuncias", "routes/denuncias.tsx"),
  route("conta", "routes/conta.tsx"),
  route("conta/lembrete", "routes/conta.lembrete.ts"),
  route("conta/dados", "routes/conta.dados.ts"),
  route("creditos", "routes/creditos.tsx"),
  route("lembrete", "routes/lembrete.tsx"),
  route("privacidade", "routes/privacidade.tsx"),
  route("termos", "routes/termos.tsx"),
  route("rascunho", "routes/rascunho.ts"),
  route("idioma", "routes/idioma.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
  route("api/stripe", "routes/api.stripe.ts"),
  route("*", "routes/$.tsx"),
] satisfies RouteConfig;
