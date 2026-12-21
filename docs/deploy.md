# Deploy em produção

Passos que só o dono da conta Cloudflare e do GitHub faz, na ordem, para colocar o justwrite em https://justwrite.frega.dev. Cada passo diz o que rodar, o que conferir depois e como desfazer.

Rode tudo na raiz do repositório, com Node 22 e `npm ci` já feito. Os comandos usam o Wrangler do projeto (`npx wrangler`), que exige login: rode `npx wrangler login` uma vez, se ainda não rodou.

## 1. Confira a conta

```bash
npx wrangler whoami
```

**Confira:** aparece a conta onde está a zona `frega.dev`. Se aparecerem várias contas, guarde o Account ID da certa e exporte `CLOUDFLARE_ACCOUNT_ID=<id>` antes dos próximos comandos.

**Confira também:** se outro Worker da conta usa `ratelimits`, o `namespace_id` dele não pode ser `1001`. Esse número fica no `wrangler.jsonc`; dois Workers com o mesmo número dividem os contadores do limite de login. Se houver conflito, troque o número aqui por outro inteiro livre.

**Desfazer:** nada a desfazer.

## 2. Crie o banco D1

```bash
npx wrangler d1 create justwrite
```

Copie o `database_id` que o comando imprime e cole no lugar de `00000000-0000-0000-0000-000000000000` em `wrangler.jsonc`. Faça commit dessa troca: o id não é segredo, e o deploy lê o arquivo.

**Confira:** `npx wrangler d1 list` mostra `justwrite` com o mesmo id.

**Desfazer:** enquanto o banco estiver vazio, `npx wrangler d1 delete justwrite` e volte o placeholder.

## 3. Aplique as migrações no banco remoto

```bash
npx wrangler d1 migrations apply DB --remote
```

**Confira:** `npx wrangler d1 migrations list DB --remote` responde que não há migrações pendentes, e `npx wrangler d1 execute DB --remote --command "select count(*) from prompt"` mostra os prompts de reserva da migração `0003`.

**Desfazer:** o D1 guarda histórico (7 dias no plano Workers Free, 30 no Paid). Anote a hora antes de aplicar; `npx wrangler d1 time-travel restore DB --timestamp=<essa hora em RFC 3339>` volta o banco para ela.

## 4. Crie o OAuth app do GitHub

Abra https://github.com/settings/applications/new e preencha:

- **Application name:** justwrite
- **Homepage URL:** `https://justwrite.frega.dev`
- **Authorization callback URL:** `https://justwrite.frega.dev/api/auth/callback/github`
- **Enable Device Flow:** desmarcado

Depois de **Register application**, copie o **Client ID** e gere um **Client secret** (ele só aparece uma vez). O app não tem campo de escopos: o código pede só `read:user`.

**Confira:** a página do app mostra exatamente essas duas URLs.

**Desfazer:** **Delete application** no fim da página do app.

## 5. Assine o Workers Paid e confira o modelo

Tudo que usa IA (geração de prompts, julgamento e os dois tipos de roast) chama um modelo só, direto no Workers AI: `MODEL` em `app/ai/model.ts`, hoje `@cf/moonshotai/kimi-k2.6`. A página do modelo diz que ele não roda no plano Workers Free: a conta precisa do **Workers Paid**. Sem ele, a geração de prompts e todo roast falham.

1. Abra https://dash.cloudflare.com/?to=/:account/workers/plans e assine o **Workers Paid**, se a conta ainda não tem.
2. Abra https://dash.cloudflare.com/?to=/:account/ai/workers-ai e procure no catálogo o modelo de `MODEL`.

O uso é cobrado na fatura da conta, sem saldo pré-pago. O que limita o gasto são os tetos no código (ver Custos esperados).

3. Crie um alerta de orçamento: **Manage Account** > **Billing** > **Billable Usage** > **Create budget alert**. Dê um nome, um valor em dólares (por exemplo US$ 30; o pior mês possível em Custos esperados é ~US$ 170, então o alerta chega bem antes) e o seu e-mail, e salve. O alerta só avisa, não bloqueia nada: quem limita o gasto são os tetos no código. Ele soma todo o gasto por uso da conta no período de cobrança; a [documentação](https://developers.cloudflare.com/billing/manage/budget-alerts/) não diz se o Workers AI entra na conta, e o [limite de gasto do Workers](https://developers.cloudflare.com/billing/manage/spend-management/) exclui o Workers AI.

**Confira:** o modelo aparece no catálogo, a conta mostra o plano Workers Paid, e o alerta aparece em **Billable Usage**.

**Desfazer:** cancele o Workers Paid na mesma página de planos.

## 6. Primeiro deploy, com os segredos

O Wrangler recusa o primeiro deploy sem os segredos de `secrets.required`, e `wrangler secret put` só funciona depois que o Worker existe. Por isso o primeiro deploy envia os segredos num arquivo temporário, fora do repositório:

```bash
umask 077
printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -base64 48)" > ~/justwrite.secrets.env
```

Abra `~/justwrite.secrets.env` num editor e acrescente duas linhas, com os valores do passo 4:

```
GITHUB_CLIENT_ID=<Client ID>
GITHUB_CLIENT_SECRET=<Client secret>
```

Depois faça o deploy e apague o arquivo:

```bash
npm run build && npx wrangler deploy --secrets-file ~/justwrite.secrets.env
rm ~/justwrite.secrets.env
```

O deploy cria o Worker, o Durable Object `PromptGenerator` e o Custom Domain `justwrite.frega.dev`. Como a zona `frega.dev` está na mesma conta, a Cloudflare cria o registro DNS e o certificado sozinha. Se já existir um registro DNS para `justwrite.frega.dev` (por exemplo um CNAME antigo), apague-o em **DNS > Records** antes: o Custom Domain não é criado por cima dele. Se a zona não estiver nessa conta da Cloudflare, o Custom Domain não é criado: adicione `frega.dev` à conta e troque os nameservers no registrador antes de seguir.

Daqui em diante, os deploys são só `npm run deploy`, e um segredo muda com `npx wrangler secret put <NOME>` (cria e publica uma versão nova na hora).

**Confira:**

- `npx wrangler secret list` mostra os três nomes.
- `curl -sI https://justwrite.frega.dev` responde `200` com `content-security-policy` e `strict-transport-security`.
- https://dash.cloudflare.com/?to=/:account/workers-and-pages, Worker `justwrite`, aba **Settings > Domains & Routes**, mostra `justwrite.frega.dev` como Custom Domain.

**Desfazer:** `npx wrangler rollback` volta para a versão anterior. No primeiro deploy não há anterior: para tirar o site do ar sem perder dados, remova o Custom Domain em **Domains & Routes**. `npx wrangler delete` apaga o Worker e os dados do Durable Object; use só se quiser recomeçar do zero.

## 7. Testes de fumaça

Faça na ordem, com uma conta GitHub com mais de 30 dias (ela ganha o bônus de créditos):

1. **Home:** https://justwrite.frega.dev abre, com o prompt de hoje, sem erros no console do navegador.
2. **Login:** **Entrar com GitHub** leva ao GitHub, que pede só acesso de leitura ao perfil, e volta logado para a home.
3. **Escrever e enviar:** escreva um texto, espere o autosave e envie. O texto aparece em https://justwrite.frega.dev/textos.
4. **Roast grátis:** peça o roast grátis de hoje do texto enviado. Ele chega em alguns segundos, e depois dele a página oferece só o roast extra, por 1 crédito.
5. **Roast extra:** peça um roast extra. O saldo no topo da página cai 1 crédito.
6. **Logs do Worker:** no Worker `justwrite`, aba **Logs** (ou `npx wrangler tail` enquanto navega), procure eventos `llm_usage` com `purpose` de roast e de geração, com `input_tokens` e `output_tokens`, e eventos `generation_round_done` ou `generation_round_failed`.

Se o login falhar, confira primeiro as duas URLs do OAuth app e os segredos (`npx wrangler secret list`).

## 8. Suíte de injeção contra o modelo (pendente)

A suíte de prompt injection (`scripts/roast-injection-live.ts`) já chama o modelo de `MODEL`, mas ainda não rodou contra ele: os resultados em `docs/roast-injection-results.md` são do Gemma, o modelo anterior. Ela custa dinheiro (estimativa: ~US$ 0,20 por rodada, 37 chamadas), então você decide quando. Rode de novo sempre que o bake-off trocar o modelo. O comando está no começo do script; ele precisa de um token da API com permissão de Workers AI.

## Custos esperados

Os tetos abaixo estão no código. Os preços vêm da página do kimi-k2.6 na documentação do Workers AI: US$ 0,95 por milhão de tokens de entrada e US$ 4,00 por milhão de saída, com o raciocínio cobrado como saída. O modelo exige o Workers Paid, que tem assinatura mensal própria; confira os valores atuais antes de confiar neles. Os valores por chamada são **estimativas** a partir desses preços, supondo uns 3 caracteres de pt-BR por token.

| O quê | Teto no código | Custo estimado |
| --- | --- | --- |
| Geração de prompts | 2 rodadas por dia (`MAX_ROUNDS_PER_DAY`), cada uma com 2 chamadas, raciocínio ligado (`max_completion_tokens` 12.000 e 8.000); depois de 2 dias seguidos sem sucesso, espera 3 dias | até ~US$ 0,09 por rodada, ~US$ 0,18 por dia |
| Roast (grátis e pago) | raciocínio desligado, `max_completion_tokens` 1.500 | até ~US$ 0,01 por roast pago (texto de até 6.000 caracteres) e ~US$ 0,015 por roast grátis (texto de até 20.000); ~US$ 0,004 num roast típico |
| Roast grátis | 1 por usuário por dia em São Paulo (`FREE_ROASTS_PER_DAY`), até 3 tentativas (`FREE_ATTEMPTS_PER_DAY`) | até ~US$ 0,05 por usuário por dia |
| Roast grátis, todos os usuários | 300 tentativas por dia somando todos os usuários (`FREE_ROASTS_GLOBAL_PER_DAY`); depois disso, os roasts grátis esperam o dia seguinte | até ~US$ 4,50 por dia, ~US$ 1,20 num dia típico no teto |
| Roast pago | 100 por dia somando todos os usuários (`PAID_ROASTS_PER_DAY`), 5 por texto | até ~US$ 1 por dia |
| Reembolsos | 2 por usuário a cada 24 horas (`REFUNDS_PER_DAY`) | um roast que falha devolve o crédito, mas a chamada já foi paga |
| Bônus de cadastro | 3 créditos por conta GitHub com mais de 30 dias, até 50 bônus por mês (`BONUSES_PER_MONTH`) | até 150 roasts pagos por mês, ~US$ 1,50 no pior caso |

Sem o AI Gateway e sem saldo pré-pago, nada fora do código limita o gasto: o uso entra na fatura da conta. Com os tetos acima, o pior dia fica em ~US$ 5,70 (roast grátis no teto, roast pago no teto e geração) e o pior mês em ~US$ 170, além da assinatura do Workers Paid. O alerta de orçamento do passo 5 avisa antes disso.
