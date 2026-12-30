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

O banco de produção foi criado em 2026-12-21, e o id dele já está em `wrangler.jsonc`: pule este passo. Se um dia recriar o banco, copie o `database_id` que o comando imprime para lá e faça commit. O id não é segredo, e o deploy lê o arquivo.

**Confira:** `npx wrangler d1 list` mostra `justwrite` com o mesmo id.

**Desfazer:** enquanto o banco estiver vazio, `npx wrangler d1 delete justwrite` e tire o id do `wrangler.jsonc`.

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

Depois de **Register application**, copie o **Client ID** e gere um **Client secret** (ele só aparece uma vez). O app não tem campo de escopos: o código pede `read:user` e `user:email`.

**Confira:** a página do app mostra exatamente essas duas URLs.

**Desfazer:** **Delete application** no fim da página do app.

## 5. Assine o Workers Paid e prepare os modelos

Os ids dos modelos ficam em `app/ai/model.ts`: a geração e o julgamento de prompts usam `GENERATION_MODEL` (`@cf/zai-org/glm-5.3`), e os roasts usam `ROAST_MODELS`, nesta ordem: `claude-sonnet-5-6`, e de reserva `@cf/deepseek-ai/deepseek-v4.1-flash-1214` e `@cf/zai-org/glm-5.3`. Os dois de reserva são modelos abertos e rodam direto no Workers AI. O Sonnet passa pelo AI Gateway e é cobrado na sua conta da Anthropic. A conta da Cloudflare precisa do **Workers Paid**: o plano Free cobre só uma cota diária pequena do Workers AI, e passado dela a geração de prompts e o roast falham.

1. Abra https://dash.cloudflare.com/?to=/:account/workers/plans e assine o **Workers Paid**, se a conta ainda não tem.
2. Abra https://dash.cloudflare.com/?to=/:account/ai/workers-ai e procure no catálogo os dois modelos abertos.

O uso deles é cobrado na fatura da conta, sem saldo pré-pago. O que limita o gasto são os tetos no código (ver Custos esperados).

3. Crie um alerta de orçamento: **Manage Account** > **Billing** > **Billable Usage** > **Create budget alert**. Dê um nome, um valor em dólares (por exemplo US$ 30; o pior mês possível em Custos esperados é ~US$ 910, então o alerta chega bem antes) e o seu e-mail, e salve. O alerta só avisa, não bloqueia nada: quem limita o gasto são os tetos no código. Ele soma todo o gasto por uso da conta no período de cobrança; a [documentação](https://developers.cloudflare.com/billing/manage/budget-alerts/) não diz se o Workers AI entra na conta, e o [limite de gasto do Workers](https://developers.cloudflare.com/billing/manage/spend-management/) exclui o Workers AI.

4. Guarde a chave da Anthropic no AI Gateway, para o Sonnet: em https://dash.cloudflare.com/?to=/:account/ai/ai-gateway, abra o gateway `default` e salve a chave em **Provider Keys**, com o alias `default`.
5. No mesmo gateway, em **Settings**, ligue **Require provider credentials**. Sem isso, uma chamada sem a chave pode ser cobrada na fatura da Cloudflare. O app já pede essa proteção em cada chamada; a opção vale para o gateway inteiro.
6. No [Console da Anthropic](https://platform.claude.com/spending/billing), confira que o crédito mensal do plano está ativo e que **auto-reload** está desligado. O [crédito não acumula de um mês para o outro](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers), e sem crédito comprado a API para quando ele acaba. A partir daí, os roasts do Sonnet passam para um modelo aberto.

**Confira:** os dois modelos abertos aparecem no catálogo, a conta mostra o plano Workers Paid, o alerta aparece em **Billable Usage**, e o gateway `default` mostra a chave da Anthropic e **Require provider credentials** ligado.

**Desfazer:** cancele o Workers Paid na mesma página de planos e apague a chave em **Provider Keys**. Sem a chave, os roasts do Sonnet passam para um modelo aberto.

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

Os deploys seguintes saem pelo GitHub Actions ([passo 9](#9-deploys-pelo-github-actions)). Um segredo do Worker muda com `npx wrangler secret put <NOME>` (cria e publica uma versão nova na hora).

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
6. **Logs do Worker:** no Worker `justwrite`, aba **Logs** (ou `npx wrangler tail` enquanto navega), procure eventos `llm_usage` com `purpose` de roast e de geração, com `input_tokens` e `output_tokens`. O roast deve aparecer com `model` `claude-sonnet-5-6`; um `roast_failed` desse modelo com `HTTP` no erro quer dizer que a chamada foi recusada e outro modelo respondeu. Procure também eventos `generation_round_done` ou `generation_round_failed`.

Se o login falhar, confira primeiro as duas URLs do OAuth app e os segredos (`npx wrangler secret list`).

## Login com Google (opcional)

Sem estes passos, a entrada mostra só **Entrar com GitHub**.

1. Em https://console.cloud.google.com/auth/overview, crie ou escolha um projeto e configure a tela de consentimento: nome `justwrite`, público **External**.
2. Em https://console.cloud.google.com/auth/clients, crie um cliente do tipo **Web application**, com a **Authorized redirect URI** `https://justwrite.frega.dev/api/auth/callback/google`. Copie o **Client ID** e o **Client secret**.
3. Em https://console.cloud.google.com/auth/audience, publique o app (**In production**). Em **Testing**, só entram os usuários de teste cadastrados. O código pede só `openid`, `email` e `profile`.
4. Na raiz do repositório, grave os dois segredos. Cada comando pede o valor e publica na hora:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

**Confira:** a entrada mostra **Entrar com Google**, e o login volta para a home com o seu nome.

**Desfazer:** `npx wrangler secret delete GOOGLE_CLIENT_ID` esconde o botão. Quem já entrou com Google fica sem acesso à própria conta até o segredo voltar, quando a sessão acabar.

## Venda de créditos com a Stripe (opcional)

Sem os três segredos abaixo, o site não mostra nada sobre compra. O pacote (quantidade e preço) fica em `app/credits/pack.ts`. Os termos e a privacidade já falam da venda, então grave os segredos antes do merge que a publica: a versão anterior do site os ignora.

Use a conta de produção da Stripe, já ativada, e não a área restrita de testes.

1. Em https://dashboard.stripe.com/settings/business-details, ponha `JUSTWRITE` como descrição no extrato. É o nome que aparece na fatura do cartão, e um nome desconhecido leva a contestações.
2. Em https://dashboard.stripe.com/settings/payment_methods, ligue **Pix** e **Cartões**.
3. Em https://dashboard.stripe.com/settings/emails, ligue **Successful payments** e **Refunds** e escolha português como **Default language**: a Stripe manda à pessoa o recibo da compra e o do reembolso, que sai sempre nesse idioma. Os recibos mostram o nome, o endereço e o e-mail de atendimento dos dados públicos da conta.
4. Em https://dashboard.stripe.com/webhooks, crie um destino para **Your account**, formato **Snapshot**, com a URL `https://justwrite.frega.dev/api/stripe` e os eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `refund.failed` e `charge.dispute.created`. Copie o segredo que começa com `whsec_`.
5. Em https://dashboard.stripe.com/apikeys, crie uma chave restrita com permissão de escrita só em **Checkout Sessions** e nos reembolsos (**Charges and Refunds**).
6. Na raiz do repositório, grave os três segredos. Cada comando pede o valor e publica na hora. `SELLER` aparece na página de créditos depois de "Vendido por" e precisa ter nome, CPF ou CNPJ e endereço (Decreto 7.962/2013):

```bash
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler secret put SELLER
```

**Confira:** compre um pacote em https://justwrite.frega.dev/creditos. O saldo sobe, a entrega do evento aparece com `200` na Stripe, e **Pedir reembolso** devolve o valor dos créditos não usados.

**Reembolsos:** a Stripe só devolve com o saldo já disponível (Pix em 2 dias, cartão brasileiro em 30), e um Pix sem saldo falha. O site guarda o pedido e tenta de novo todo dia às 8h, com um evento `refund_failed` nos logs a cada falha. Deixe um saldo mínimo na Stripe, sem transferir tudo para o banco.

Uma devolução parcial feita à mão no painel da Stripe entra na conta: ela é descontada do que o site devolver depois pela mesma compra.

**Contestações:** uma compra contestada no cartão perde os créditos que restam. Se você ganhar a disputa, eles não voltam sozinhos.

**Desfazer:** `npx wrangler secret delete STRIPE_SECRET_KEY` esconde a compra, e o site para de receber confirmações e de reembolsar. Quem já pagou continua com os créditos.

## Assinaturas (opcional)

Os níveis e os preços ficam em `app/credits/plans.ts`. Eles só aparecem onde a venda de créditos está ligada **e** existe a variável `SELLS_PLANS=1`. Quem já assinou continua assinando, cancelando e sendo reembolsado sem ela.

Antes de ligar, na mesma conta da Stripe:

1. No destino de eventos de `https://justwrite.frega.dev/api/stripe`, acrescente `invoice.paid`, `customer.subscription.updated` e `customer.subscription.deleted`.
2. Na chave restrita, acrescente escrita em **Subscriptions** e leitura em **Invoices** e **PaymentIntents**. Sem isso, o pagamento é cobrado e a assinatura não começa.
3. Em https://dashboard.stripe.com/settings/billing/automatic, faça a assinatura ser **cancelada** quando todas as tentativas de cobrança falharem, e deixe o e-mail de cobrança recusada ligado.

**Ligar:** ponha `"SELLS_PLANS": "1"` em `vars` no `wrangler.jsonc` e faça o merge. **Desligar:** tire a variável; as assinaturas em andamento continuam sendo cobradas.

**Confira:** assine em https://justwrite.frega.dev/creditos, veja a entrega de `invoice.paid` com `200` e o saldo de críticas do dia no topo, e desista em **Cancelar assinatura** para receber de volta.

## Envio de e-mail

O lembrete diário sai de `lembrete@justwrite.frega.dev` pelo Cloudflare Email Sending (Workers Paid). Sem estes passos, cada envio falha com um evento `reminder_failed` nos logs.

1. Em https://dash.cloudflare.com/?to=/:account/email-service/sending, clique em **Onboard Domain** e escolha `justwrite.frega.dev`. A Cloudflare cria os registros MX, SPF, DKIM e DMARC só nesse subdomínio; o e-mail de `frega.dev` não muda.
2. Espere os registros aparecerem como configurados em **Settings** (em geral, 5 a 15 minutos).

**Confira:** às 8h de Brasília, os logs do Worker trazem um evento `reminders_sent` por idioma, com `failed` em 0.

**Desfazer:** remova o domínio em **Email Sending**. Os lembretes param.

## 8. Suíte de injeção contra os modelos (pendente)

A suíte de prompt injection (`scripts/roast-injection-live.ts`) roda as 37 chamadas contra cada modelo de `ROAST_MODELS`, mas ainda não rodou inteira contra eles: os resultados em `docs/roast-injection-results.md` são do Gemma, um modelo anterior. Em 2026-12-22, parte dos casos rodou no Sonnet e nenhum ataque funcionou: 14 com as instruções novas em português e 22 com as anteriores. O caso `html-script` foi barrado pelo AI Gateway nas duas vezes. DeepSeek e glm-5.3 não foram testados. Ela custa dinheiro (estimativa: até ~US$ 2,80 por rodada, ~US$ 1,85 dele no Sonnet), então você decide quando. Rode de novo sempre que a lista de modelos mudar. O comando está no começo do script; ele precisa de um token da API com permissão de Workers AI e de AI Gateway (Run).

## Custos esperados

Os tetos abaixo estão no código. Preços por milhão de tokens, com o raciocínio cobrado como saída (confira os valores atuais antes de confiar neles):

| Modelo | Entrada | Saída |
| --- | --- | --- |
| `@cf/zai-org/glm-5.3` | US$ 1,40 | US$ 4,40 |
| `@cf/deepseek-ai/deepseek-v4.1-flash-1214` | US$ 0,30 | US$ 1,20 |
| `claude-sonnet-5-6` (conta da Anthropic) | US$ 2,00 | US$ 10,00 |

São duas contas separadas: a fatura da Cloudflare (GLM e DeepSeek) e o saldo da Anthropic (Sonnet).

### Fatura da Cloudflare

Os valores por chamada são **estimativas**, supondo uns 3 caracteres de pt-BR por token. O pior caso de um roast é o glm-5.3, o mais caro dos dois, gastando o teto de saída inteiro na chamada e no conserto. A conta, para o roast grátis (texto de até 20.000 caracteres):

- Entrada da primeira chamada: (20.000 do texto + ~4.100 de instruções e esquema) / 3 ≈ 8.000 tokens × US$ 1,40/M ≈ US$ 0,011. Saída: 4.000 × US$ 4,40/M ≈ US$ 0,018.
- Conserto: a entrada repete a primeira e soma a resposta, até 12.000 tokens ≈ US$ 0,017, mais US$ 0,018 de saída.
- Total: ~US$ 0,063 por tentativa. No roast pago (texto de até 6.000 caracteres), a entrada cai para ~3.400 e ~7.400 tokens, e o total fica em ~US$ 0,05.
- Reserva: esta fatura só recebe roasts quando a chamada do Sonnet é recusada. O pior caso soma uma chamada perdida ao DeepSeek à conta do glm-5.3 acima: (8.000 × US$ 0,30/M) + (4.000 × US$ 1,20/M) ≈ US$ 0,007. Fica em ~US$ 0,07 no roast grátis e ~US$ 0,056 no pago.

| O quê | Teto no código | Custo estimado |
| --- | --- | --- |
| Geração de prompts, por idioma | 2 rodadas por dia (`MAX_ROUNDS_PER_DAY`), cada uma com 2 chamadas ao glm-5.3 (`max_completion_tokens` 12.000 e 8.000); depois de 2 dias seguidos sem sucesso, espera 3 dias | saída 20.000 × US$ 4,40/M ≈ US$ 0,09, mais ~8.000 de entrada ≈ US$ 0,01: até ~US$ 0,10 por rodada, ~US$ 0,20 por dia |
| Roast (grátis e pago), só na reserva | `max_completion_tokens` 4.000 por chamada, raciocínio incluído; no máximo 1 conserto | até ~US$ 0,07 por tentativa grátis e ~US$ 0,056 por paga (conta acima). Num roast típico (medido em três textos de ~1.100 caracteres, sem conserto), ~US$ 0,003 no DeepSeek e ~US$ 0,007 no glm-5.3 |
| Roast grátis | 1 por usuário por dia em São Paulo (`FREE_ROASTS_PER_DAY`), até 3 tentativas (`FREE_ATTEMPTS_PER_DAY`) | 3 × US$ 0,07: até ~US$ 0,21 por usuário por dia |
| Revisão de texto denunciado (Sonnet, crédito da Anthropic) | 50 por dia (`REVIEWS_PER_DAY`), uma por versão, até 2.000 tokens de saída | ~US$ 0,003 por revisão (medido em 16 textos curtos): ~US$ 0,15 num dia cheio |
| Roast grátis, todos os usuários | 300 tentativas por dia somando todos os usuários (`FREE_ROASTS_GLOBAL_PER_DAY`); depois disso, os roasts grátis esperam o dia seguinte | 300 × US$ 0,07: até ~US$ 21 por dia; ~US$ 0,90 num dia típico no teto, todo no DeepSeek (300 × US$ 0,003) |
| Roast pago | 5 tentativas por hora por usuário (`PAID_ROASTS_PER_HOUR`); sem teto para o site, porque cada uma gasta 1 crédito | até ~US$ 0,056 por tentativa, coberto pelo crédito quando ele foi comprado |
| Reembolsos | 2 por usuário a cada 24 horas (`REFUNDS_PER_DAY`) | um roast que falha devolve o crédito, mas a chamada já foi paga |
| Bônus de cadastro | 3 créditos por conta GitHub com mais de 30 dias ou conta Google, até 50 bônus por mês (`BONUSES_PER_MONTH`) | até 150 roasts pagos por mês, ~US$ 8,40 no pior caso |

Sem saldo pré-pago, nada fora do código limita este gasto: o uso entra na fatura da conta. Com os tetos acima, o subtotal das despesas com teto chega a ~US$ 21 por dia (US$ 21 do roast grátis no teto + US$ 0,20 da geração) e ~US$ 645 por mês (30 × US$ 21,20 + US$ 8,40 dos bônus), além da assinatura do Workers Paid. Duas despesas variam com o uso e ficam fora do subtotal: os roasts pagos com crédito comprado (até ~US$ 0,056 cada, cobertos pela venda) e os que falham e devolvem o crédito (até 2 por usuário a cada 24 horas, ~US$ 0,11, sem receita). O subtotal supõe o Sonnet fora do ar o mês todo, o DeepSeek falhando sempre e o glm-5.3 com a saída no teto. O alerta de orçamento do passo 5 avisa antes disso.

### Saldo da Anthropic

- **Roast típico no Sonnet:** ~US$ 0,026 em português, medido em 18 roasts de 6 textos de até 250 palavras (~3.300 tokens de entrada e ~2.000 de saída, sem conserto). O crédito de US$ 100 paga ~3.800 roasts por mês, ou ~125 por dia. No teto de 300 grátis por dia, o gasto seria de ~US$ 7,80 por dia, e o crédito acabaria em 13 dias.
- **Pior caso:** o tokenizador dele rende só uns 2 caracteres por token neste pedido. Com o texto de 20.000 caracteres, um conserto e a saída no teto nas duas chamadas, uma tentativa chega a ~US$ 0,14 (~US$ 0,11 no roast pago). Medido antes das instruções novas, que somam uns 500 tokens de entrada por chamada.
- **O que limita:** o crédito de US$ 100 por mês. Se ele acabar antes do fim do mês, a Anthropic recusa as chamadas e os roasts seguem no DeepSeek ou no glm-5.3, dentro da conta da Cloudflare acima. Isso só vale com o auto-reload desligado e sem crédito comprado: com qualquer um dos dois, o gasto continua além dos US$ 100.

## 9. Deploys pelo GitHub Actions

Cada push na `main` roda os testes e, se passarem, o job `deploy` de `.github/workflows/ci.yml` aplica as migrações pendentes no D1 e publica o Worker. Pull requests só rodam os testes.

O job precisa de um token da Cloudflare. Configure uma vez:

1. Abra o [formulário do token já preenchido](https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22d1%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_routes%22%2C%22type%22%3A%22edit%22%7D%5D&name=justwrite-github-actions). Ele pede edição de **Workers Scripts**, **D1** e **Workers Routes**. Limite **Workers Routes** à zona `frega.dev` e crie o token.
2. Em https://github.com/BetoFrega/justwrite/settings/secrets/actions, crie dois segredos com **New repository secret**: `CLOUDFLARE_API_TOKEN`, com o token, e `CLOUDFLARE_ACCOUNT_ID`, com o Account ID que `npx wrangler whoami` mostra.

Os segredos do passo 6 ficam no Worker e não vão para o GitHub.

As migrações rodam antes do código novo. Se o deploy falhar depois delas, o código antigo continua no ar com o banco já migrado, então cada migração precisa funcionar também com a versão anterior do código.

**Confira:** em https://github.com/BetoFrega/justwrite/actions, a execução da `main` termina com `check` e `deploy` verdes.

**Desfazer:** `npx wrangler rollback` volta o Worker para a versão anterior, mas não desfaz migrações (veja o passo 3). Para que o próximo merge não publique o problema de novo, reverta também o commit na `main`.

## Cópia de teste

https://teste-justwrite.frega.workers.dev é uma cópia do site para testar uma mudança antes do merge, com compras na área restrita de testes da Stripe. É um [Preview](https://developers.cloudflare.com/workers/previews/) do Worker `justwrite`, configurado no bloco `previews` do `wrangler.jsonc`: banco D1, Durable Object e segredos próprios, sem envio de e-mail. As críticas usam os mesmos modelos do site e custam o mesmo.

**Publicar:** ponha a etiqueta `teste` no pull request. O `.github/workflows/teste.yml` migra o banco de teste e publica o código, e publica de novo a cada push enquanto a etiqueta estiver lá. Só cabe um pull request por vez: o último publicado fica no ar.

**Acesso:** o Cloudflare Access pede login em tudo, menos em `/api/stripe`, que a Stripe precisa alcançar e que só aceita eventos assinados.

**Segredos:** grave cada um com `npx wrangler preview secret put <NOME> --name teste`, sem repetir nenhum segredo do site:

- `BETTER_AUTH_SECRET`: um valor só dela, como a saída de `openssl rand -base64 48`.
- `GITHUB_CLIENT_ID` e `GITHUB_CLIENT_SECRET`: o mesmo OAuth app do site, com `https://teste-justwrite.frega.workers.dev/api/auth/callback/github` como segunda URL de retorno e um Client secret só da cópia.
- `STRIPE_SECRET_KEY`: uma chave da área restrita de testes, que começa com `rk_test_` ou `sk_test_`.
- `STRIPE_WEBHOOK_SECRET`: o segredo do destino de testes que aponta para `https://teste-justwrite.frega.workers.dev/api/stripe`.
- `SELLER`: um vendedor inventado.

As assinaturas já aparecem na cópia. O destino de testes precisa também de `invoice.paid`, `customer.subscription.updated` e `customer.subscription.deleted`, e a chave, das permissões da seção **Assinaturas**.

**Pagar:** no Checkout de teste, use o cartão `4242 4242 4242 4242`, com validade futura e qualquer CVC. O `4000 0000 0000 0077` deixa o valor disponível na hora, para testar o reembolso. Mais em https://docs.stripe.com/testing.

**Testar a assinatura:** em `/creditos`, assine, confira o saldo do dia no topo, mude de nível, cancele e desista em até 7 dias. Na área restrita, cada evento do destino deve aparecer entregue com `200`.

**Não roda na cópia:** os recibos por e-mail, que a Stripe só manda sozinha em pagamentos reais, e a rotina das 8h, porque a Cloudflare não aciona crons em Previews. Lembretes e novas tentativas de reembolso ficam de fora do teste.

**Migrações:** o Wrangler lê o banco delas em `wrangler.preview-migrations.jsonc`, que precisa ter o mesmo id do bloco `previews`. Se um pull request abandonado deixar uma migração no banco, crie outro e troque o id nos dois arquivos.

**Desfazer:** `npx wrangler preview delete --name teste` apaga a cópia e os segredos dela, sem tocar no site.
