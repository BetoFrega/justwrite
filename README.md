# justwrite

Treino diário de escrita criativa em [justwrite.frega.dev](https://justwrite.frega.dev).

Todo dia, todo mundo recebe o mesmo desafio: um tema e de 5 a 10 restrições. Você escreve, envia e pode pedir uma crítica: um professor de escrita criativa, no nível do seu texto, confere se você cumpriu as restrições e sugere melhorias. Depois você reescreve.

As decisões do primeiro incremento estão em [docs/decisoes-incremento-1.md](docs/decisoes-incremento-1.md).

## Desenvolvimento

Roda num Cloudflare Worker com React Router. Precisa de Node 22.

```bash
npm install
cp .dev.vars.example .dev.vars                 # preencha com os dados do seu OAuth app do GitHub
npx wrangler d1 migrations apply DB --local    # cria as tabelas no D1 local
npm run dev        # servidor local em http://localhost:5173
npm run typecheck
npm test
npm run build
```

Depois de mudar `app/db/schema.ts`, gere a migração com `npx drizzle-kit generate` e aplique com o comando acima.

## Regras no Rulark

O [Rulark](https://rulark.frega.workers.dev) guarda as Regras do produto e mostra quais já estão na `main`, em produção e testadas. Ao implementar uma, ponha a Regra e a versão no nome do teste que a prova, como `(JW-001 v1)`, e uma linha `Implements JW-001 v1` na descrição do pull request.

## Deploy

Os passos que só o dono das contas faz para pôr o site no ar (banco D1, OAuth app do GitHub, plano Workers Paid para o modelo, segredos, testes depois do deploy) estão em [docs/deploy.md](docs/deploy.md). Depois do primeiro deploy, cada merge na `main` publica pelo GitHub Actions, se os testes passarem.
