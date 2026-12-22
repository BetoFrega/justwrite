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

Depois de **Register application**, copie o **Client ID** e gere um **Client secret** (ele só aparece uma vez). O app não tem campo de escopos: o código pede só `read:user`.

**Confira:** a página do app mostra exatamente essas duas URLs.

**Desfazer:** **Delete application** no fim da página do app.

## 5. Assine o Workers Paid e prepare os modelos

Os ids dos modelos ficam em `app/ai/model.ts`: a geração e o julgamento de prompts usam `GENERATION_MODEL` (`@cf/zai-org/glm-5.3`), e cada roast sorteia um dos três de `ROAST_MODELS` (`@cf/zai-org/glm-5.3`, `@cf/deepseek-ai/deepseek-v4.1-flash-1214` e `claude-sonnet-5-6`). Os dois primeiros são modelos abertos e rodam direto no Workers AI. O Sonnet passa pelo AI Gateway e é cobrado na sua conta da Anthropic. A conta da Cloudflare precisa do **Workers Paid**: o plano Free cobre só uma cota diária pequena do Workers AI, e passado dela a geração de prompts e o roast falham.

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
6. **Logs do Worker:** no Worker `justwrite`, aba **Logs** (ou `npx wrangler tail` enquanto navega), procure eventos `llm_usage` com `purpose` de roast e de geração, com `input_tokens` e `output_tokens`. Peça roasts até aparecer um com `model` `claude-sonnet-5-6`; um `roast_failed` desse modelo com `HTTP` no erro quer dizer que a chamada foi recusada e outro modelo respondeu. Procure também eventos `generation_round_done` ou `generation_round_failed`.

Se o login falhar, confira primeiro as duas URLs do OAuth app e os segredos (`npx wrangler secret list`).

## 8. Suíte de injeção contra os modelos (pendente)

A suíte de prompt injection (`scripts/roast-injection-live.ts`) roda as 37 chamadas contra cada modelo de `ROAST_MODELS`, mas ainda não rodou contra eles: os resultados em `docs/roast-injection-results.md` são do Gemma, um modelo anterior. Ela custa dinheiro (estimativa: até ~US$ 2,80 por rodada, ~US$ 1,85 dele no Sonnet), então você decide quando. Rode de novo sempre que a lista de modelos mudar. O comando está no começo do script; ele precisa de um token da API com permissão de Workers AI e de AI Gateway (Run).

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
- Duelo: uma tentativa em três roda dois modelos diferentes, cada um com o seu conserto. O pior par para esta fatura é o glm-5.3 com o DeepSeek, sorteados juntos ou com um deles no lugar do Sonnet: as mesmas contas com os preços do DeepSeek dão ~US$ 0,016 no grátis e ~US$ 0,013 no pago. O duelo grátis fica em ~US$ 0,079 (0,063 + 0,016), e o pago em ~US$ 0,063 (0,05 + 0,013).

| O quê | Teto no código | Custo estimado |
| --- | --- | --- |
| Geração de prompts, por idioma | 2 rodadas por dia (`MAX_ROUNDS_PER_DAY`), cada uma com 2 chamadas ao glm-5.3 (`max_completion_tokens` 12.000 e 8.000); depois de 2 dias seguidos sem sucesso, espera 3 dias | saída 20.000 × US$ 4,40/M ≈ US$ 0,09, mais ~8.000 de entrada ≈ US$ 0,01: até ~US$ 0,10 por rodada, ~US$ 0,20 por dia |
| Roast (grátis e pago) | `max_completion_tokens` 4.000 por chamada, raciocínio incluído; no máximo 1 conserto por modelo; 2 modelos num duelo | até ~US$ 0,079 por tentativa grátis e ~US$ 0,063 por paga, se for duelo (conta acima). Num roast típico (medido em três textos de ~1.100 caracteres, sem conserto), ~US$ 0,007 no glm-5.3 e ~US$ 0,003 no DeepSeek; com um terço dos sorteios no Sonnet e um duelo a cada três, ~US$ 0,005 por tentativa |
| Roast grátis | 1 por usuário por dia em São Paulo (`FREE_ROASTS_PER_DAY`), até 3 tentativas (`FREE_ATTEMPTS_PER_DAY`); um duelo conta como uma tentativa | 3 × US$ 0,079: até ~US$ 0,24 por usuário por dia |
| Roast grátis, todos os usuários | 300 tentativas por dia somando todos os usuários (`FREE_ROASTS_GLOBAL_PER_DAY`); depois disso, os roasts grátis esperam o dia seguinte | 300 × US$ 0,079: até ~US$ 24 por dia; ~US$ 1,50 num dia típico no teto (300 × US$ 0,005) |
| Roast pago | 100 tentativas por dia somando todos os usuários (`PAID_ROASTS_PER_DAY`), 5 por texto; um duelo custa 1 crédito | 100 × US$ 0,063: até ~US$ 6,30 por dia |
| Reembolsos | 2 por usuário a cada 24 horas (`REFUNDS_PER_DAY`) | um roast que falha devolve o crédito, mas a chamada já foi paga |
| Bônus de cadastro | 3 créditos por conta GitHub com mais de 30 dias, até 50 bônus por mês (`BONUSES_PER_MONTH`) | até 150 roasts pagos por mês, ~US$ 7,50 no pior caso, dentro do teto do roast pago |

Sem saldo pré-pago, nada fora do código limita este gasto: o uso entra na fatura da conta. Com os tetos acima, o pior dia fica em ~US$ 30 (US$ 23,70 do roast grátis no teto + US$ 6,30 do pago no teto + US$ 0,20 da geração) e o pior mês em ~US$ 910 (30 × US$ 30,20), além da assinatura do Workers Paid. O pior caso supõe toda tentativa num duelo com o glm-5.3 e saída no teto; com o sorteio, só uma tentativa em três é duelo, e a média fica bem abaixo. O alerta de orçamento do passo 5 avisa antes disso.

### Saldo da Anthropic

- **Roast típico no Sonnet:** ~US$ 0,018, medido nos mesmos três textos (~2.800 tokens de entrada e ~1.300 de saída, sem conserto). O Sonnet entra em 4 de cada 9 tentativas (um terço dos sorteios, mais os duelos), então 300 tentativas grátis por dia gastam ~US$ 2,40 por dia, ou ~US$ 73 por mês.
- **Pior caso:** o tokenizador dele rende só uns 2 caracteres por token neste pedido. Com o texto de 20.000 caracteres, um conserto e a saída no teto nas duas chamadas, uma tentativa chega a ~US$ 0,14 (~US$ 0,11 no roast pago).
- **O que limita:** o crédito de US$ 100 por mês. Se ele acabar antes do fim do mês, a Anthropic recusa as chamadas e os roasts seguem no DeepSeek ou no glm-5.3, dentro da conta da Cloudflare acima. Isso só vale com o auto-reload desligado e sem crédito comprado: com qualquer um dos dois, o gasto continua além dos US$ 100.
