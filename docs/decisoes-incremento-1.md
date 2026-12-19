# Decisões do primeiro incremento

Fechadas numa sessão de grilling em 2026-12-19. Cada item diz o que foi decidido e, quando ajuda, o porquê.

## Produto

- **Privacidade:** cada pessoa vê só os próprios textos. A publicação opcional, com um feed do dia que só abre depois que você envia o seu, fica para o próximo incremento.
- **Idioma:** só pt-BR, tanto na interface quanto nos prompts e nos roasts.
- **Login:** GitHub, via Better Auth.

## Prompt diário

- **Dia:** vira à meia-noite de `America/Sao_Paulo` (03:00 UTC), igual para todo mundo.
- **Formato:** um tema de 1 ou 2 frases e de 5 a 10 restrições que dê para checar, com tamanho máximo de 400 palavras.
- **Fila de prompts:**
  - Os prompts aprovados ficam numa fila. O prompt do dia é o primeiro que ainda não foi gasto.
  - Exibir não gasta. O prompt é gasto quando recebe a primeira submissão de alguém, e vale para todo mundo no dia inteiro. Num dia sem nenhuma submissão, o mesmo prompt continua no dia seguinte.
  - Quando o último prompt é gasto, uma rodada nova de geração roda em segundo plano. Ninguém espera.
  - A fila é semeada no deploy. Se a rodada falhar, ela é tentada de novo no próximo acesso. Em último caso, entra um banco de reserva.
  - Um Durable Object garante que só uma rodada roda por vez.
- **Rodada de geração:**
  - O Claude Opus gera vários candidatos numa chamada, com esforço baixo. Ele recebe os temas recentes e os da fila, para não repetir.
  - O código confere o que é mecânico: quantidade de restrições, limite de palavras e JSON válido.
  - O Claude Opus julga os candidatos numa chamada separada, com esforço médio e veredito curto. Os critérios são variedade, se as restrições dá para checar, se combinam entre si, se cabe em 20 a 40 minutos, se tem pelo menos uma restrição que força uma escolha criativa e se funciona do nível infantil ao profissional.
  - Cada rodada aprova uns 5 prompts para a fila, com no máximo 2 rodadas por ciclo.
  - Motivo da escolha: num teste, o Gemma 4 gerou restrições repetitivas e impossíveis de checar, enquanto o Opus gerou desafios variados e criativos.
  - Custo estimado: de US$ 1 a 3,50 por mês.
- **Disponibilidade:** um prompt aceita textos novos por 72h a partir da primeira submissão. Podem existir vários prompts abertos ao mesmo tempo, e o de hoje aparece em destaque.

## Escrita

- **Um texto por pessoa por prompt.** O título é obrigatório, numa linha só, com até 100 caracteres.
- **Versões:** cada clique em "Enviar" congela uma versão. A primeira versão é a submissão. Entre um envio e outro, o rascunho é salvo sozinho.
- **Janela:** a partir do primeiro envio da pessoa, o texto aceita versões novas e roasts por 24h. Depois disso trava, mas continua disponível para leitura.
- **Caracteres:** texto puro, sempre exibido sem markdown e sem HTML. Emojis são permitidos. Caracteres invisíveis e de controle são bloqueados: largura zero, controles bidi e tag characters (U+E0000 em diante). O app bloqueia o envio e marca o caractere.

## Roast

- **Persona:** o modelo estima o nível do texto (infantil, intermediário, avançado ou profissional) e escolhe o professor certo, que vai do professor do fundamental ao editor literário.
- **Roast grátis:** usa o Gemma 4 26B no Workers AI, dentro da cota grátis de 10 mil neurons por dia. Cada roast gasta uns 22 neurons, o que dá mais de 400 por dia. São até 3 por texto.
- **Roast Opus:** usa o Claude Opus e custa 1 crédito. O cadastro dá 3 créditos de bônus, mas só para contas do GitHub com mais de 30 dias, e dentro de um teto mensal de bônus. O checkout com Pix fica para o próximo incremento.
- **Cada roast lê uma versão específica do texto.**
- **Defesas contra prompt injection:**
  - A saída é um JSON com schema fixo e limites por campo: nível de uma lista fechada; cada restrição com status e evidência de até 200 caracteres; de 3 a 6 sugestões de até 400 caracteres; e um fecho de até 200. O servidor valida e descarta o que não obedece.
  - Toda chamada tem `max_tokens`.
  - O código checa o que é mecânico (palavras, palavras proibidas, parágrafos, primeira e última frase) e passa o resultado ao modelo como fato.
  - Toda evidência citada precisa aparecer literalmente no texto, e o código confere.
  - O texto do usuário vai delimitado como dado. Os roasts recusados ficam registrados.
- **Teste de qualidade:** o Gemma 4 saiu utilizável, e o Opus perceptivelmente melhor. O GLM-4.7 Flash e o gpt-oss-120b ficaram abaixo do Gemma.

## Custos e travas

- Os modelos são chamados por `env.AI.run()`, passando pelo AI Gateway com Unified Billing. Não há chave de API externa.
- O Opus é pago com saldo pré-pago no Cloudflare. Sem recarga automática, o gasto máximo é o saldo carregado.
- O roast grátis roda dentro da cota diária do Workers AI.

## Stack

- React Router v8 num Worker só, a partir do template oficial do Cloudflare.
- D1 com Drizzle, usando o adaptador do Better Auth para o Drizzle.
- Durable Object como trava da geração da fila.
- Domínio: `justwrite.frega.dev`.

## Fica para depois

- Publicação opcional e feed do dia.
- Checkout com Pix: provedor, pacotes e preço do crédito.
- Detector dedicado de prompt injection, se aparecer abuso.
- Escrever em prompts que já fecharam.
