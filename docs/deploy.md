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

## 5. Carregue créditos para o Opus

O Opus roda pelo AI Gateway com Unified Billing, pago com créditos pré-pagos. Sem créditos, a geração de prompts e o roast com Opus falham; o roast grátis (Gemma, no Workers AI) não depende deles.

1. Abra https://dash.cloudflare.com/?to=/:account/ai/ai-gateway.
2. No card **Credits Available**, clique **Manage** e depois **Top-up credits**.
3. Compre um valor pequeno, por exemplo US$ 20. A Cloudflare cobra 5% de taxa sobre a compra.
4. **Não** configure **auto top-up**: quando o saldo acaba, as chamadas ao Opus param, e esse é o teto de gasto.

O cartão precisa ser de crédito ou débito comum, cadastrado direto em **Billing** (PayPal, Apple Pay e Google Pay não valem).

**Confira:** **Credits Available** mostra o saldo.

**Desfazer:** créditos comprados não voltam; só não compre mais.

## 6. Confira o Workers AI

O roast grátis usa `@cf/google/gemma-4-26b-a4b-it` direto no Workers AI, fora do AI Gateway, dentro da cota diária gratuita. Abra https://dash.cloudflare.com/?to=/:account/ai/workers-ai e procure o modelo no catálogo.

**Confira:** o modelo aparece no catálogo. Se ele estiver marcado como exclusivo do plano Workers Paid e a conta for Free, o roast grátis vai falhar até você assinar o Paid.

## 7. Primeiro deploy, com os segredos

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

## 8. Configure o gateway `default`

O código chama o gateway `default`, que a Cloudflare cria na primeira chamada ao Opus. A primeira visita ao site já dispara a geração de prompts, então o gateway aparece logo depois do passo 7. Abra https://dash.cloudflare.com/?to=/:account/ai/ai-gateway, entre em `default` e, em **Settings**:

1. **Logs:** desligue. Os roasts já pedem para não guardar nada; com o padrão desligado, só as chamadas de geração de prompt (que não têm texto de usuário) guardam corpo. Mesmo desligado, o Unified Billing registra metadados e custo de cada chamada, sem os corpos.
2. **Rate limiting:** ligue, por exemplo 30 requisições por minuto, janela fixa. O uso normal fica bem abaixo disso: no máximo 4 chamadas de geração por dia e 100 roasts pagos por dia.
3. **Policies** (substituem os antigos spend limits): crie uma política **Allow until capped** para todo o gateway, com teto diário, por exemplo US$ 12 (acima do pior dia que o código permite, ver Custos esperados), e alertas em 50% e 80%. Configure o e-mail dos alertas em **Settings > Limits > Policy alert notifications**.

Uma política nova leva até 15 minutos para valer. Se o gateway não conseguir ler o gasto atual, ele deixa a requisição passar; o saldo de créditos do passo 5 continua sendo o teto real.

**Confira:** a aba **Logs** de `default` não mostra corpo de nenhuma chamada de roast.

**Desfazer:** cada ajuste volta pelo mesmo lugar.

## 9. Testes de fumaça

Faça na ordem, com uma conta GitHub com mais de 30 dias (ela ganha o bônus de créditos):

1. **Home:** https://justwrite.frega.dev abre, com o prompt de hoje, sem erros no console do navegador.
2. **Login:** **Entrar com GitHub** leva ao GitHub, que pede só acesso de leitura ao perfil, e volta logado para a home.
3. **Escrever e enviar:** escreva um texto, espere o autosave e envie. O texto aparece em https://justwrite.frega.dev/textos.
4. **Roast grátis:** peça um roast do texto enviado. Ele chega em alguns segundos.
5. **Logs do Worker:** no Worker `justwrite`, aba **Logs** (ou `npx wrangler tail` enquanto navega), procure eventos `llm_usage` com `purpose` de roast e de geração, e eventos `generation_round_done` ou `generation_round_failed`.
6. **Custo da primeira geração:** em AI Gateway > `default` > **Analytics**, o custo do primeiro ciclo deve ficar perto de US$ 0,45 ou abaixo.

Se o login falhar, confira primeiro as duas URLs do OAuth app e os segredos (`npx wrangler secret list`).

## 10. Verificação ao vivo do Opus (pendente)

O roast com Opus ainda não rodou contra o modelo real, e a suíte de injeção (`scripts/roast-injection-live.ts`) hoje só chama o Gemma. Fazer isso custa créditos, então você decide se e quando:

- **Um roast com Opus:** no texto do passo 9, peça o roast pago. Confira o evento `roast_done` e o `llm_usage` com o custo nos logs.
- **Suíte de injeção contra o Opus:** exige adaptar o script para chamar o Opus pelo gateway; fica para um PR próprio.

## Custos esperados

Os tetos abaixo estão no código. Os preços por token vêm de comentários do código (US$ 4 por milhão de tokens de entrada e US$ 20 por milhão de saída no Opus 5.5, com o raciocínio cobrado como saída); confira com a tabela atual da Cloudflare antes de confiar neles. Os valores por chamada são estimativas a partir desses preços.

| O quê | Teto no código | Custo estimado |
| --- | --- | --- |
| Geração de prompts | 2 rodadas por dia (`MAX_ROUNDS_PER_DAY`), cada uma com 2 chamadas ao Opus (`max_tokens` 12.000 e 8.000); depois de 2 dias seguidos sem sucesso, espera 3 dias | até ~US$ 0,45 por rodada, ~US$ 0,90 por dia |
| Roast pago (Opus) | 100 por dia somando todos os usuários (`PAID_ROASTS_PER_DAY`), 5 por texto, texto de até 6.000 caracteres, `max_tokens` 4.000 | até ~US$ 0,10 por roast; ~US$ 0,03 num roast típico (~700 tokens de saída); até ~US$ 10 por dia |
| Reembolsos | 2 por usuário a cada 24 horas (`REFUNDS_PER_DAY`) | um roast que falha devolve o crédito, mas a chamada já foi paga |
| Bônus de cadastro | 3 créditos por conta GitHub com mais de 30 dias, até 50 bônus por mês (`BONUSES_PER_MONTH`) | até 150 roasts pagos por mês, ~US$ 15 no pior caso |
| Roast grátis (Gemma) | 3 por texto, até 6 tentativas (`max_tokens` 1.500) | ~26 neurons por resposta, dentro da cota diária gratuita do Workers AI |

No pior dia, o Opus custa perto de US$ 11. Os créditos pré-pagos sem auto top-up e a política do passo 8 limitam o total.
