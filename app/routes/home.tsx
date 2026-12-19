import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "justwrite" },
    { name: "description", content: "Treino diário de escrita criativa." },
  ];
}

export default function Home() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-3xl font-bold">justwrite</h1>
      <p className="mt-2">Treino diário de escrita criativa.</p>
    </main>
  );
}
