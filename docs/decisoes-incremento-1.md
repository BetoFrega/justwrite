# Decisões do primeiro incremento

Fechadas numa sessão de grilling em 2026-12-19. Cada item diz o que foi decidido e, quando ajuda, o porquê.

Em 2026-12-21 o dono trocou os modelos por modelos abertos, com raciocínio ligado. No mesmo dia abriu uma exceção: o Claude Sonnet 5.6 entrou no sorteio dos roasts no lugar do gpt-oss-120b, que foi o pior no teste com raciocínio, e é pago com o crédito mensal de API da Anthropic que o dono tem. A geração e o julgamento de prompts usam o glm-5.3, o melhor em texto corrido em pt-BR num bake-off cego. Os ids ficam em `app/ai/model.ts`.

Em 2026-12-22 o dono escolheu só o Sonnet 5.6 para os roasts, com o DeepSeek V4.1 Flash e o glm-5.3 de reserva, e o fim do sorteio e dos duelos. No mesmo dia o Sonnet ganhou instruções novas em português. Os itens abaixo já estão atualizados.

## Produto

- **Privacidade:** cada texto é privado até o autor torná-lo público, e ele pode voltar a privado quando quiser (pedido do dono em 2026-12-22). Só uma versão que cumpriu todas as restrições pode ser pública: as mecânicas, conferidas pelo código, e as livres, pela crítica daquela versão. Os outros leem a última versão que passou, assinada com o nome da conta ou como anônimo: o autor escolhe a cada publicação. O rascunho e as críticas nunca aparecem para eles.
- **Quem lê os textos públicos:** só quem está cadastrado e já enviou um texto para aquele tema, público ou não, ou abriu mão dele. Rascunho não conta como envio.
- **Denúncia:** quem pode ler um texto público pode denunciá-lo, com o motivo. O texto continua no ar até o dono decidir em `/denuncias`, que só ele abre (`OWNER_GITHUB_ID` no `wrangler.jsonc`). Uma IA lê a versão denunciada logo depois e tira do ar só os casos claros de abuso; o dono pode desfazer. Ela não recebe o motivo da denúncia, para ninguém a convencer por ali, e precisa citar um trecho literal do texto. São no máximo 50 revisões por dia (`REVIEWS_PER_DAY`), uma por versão, só com o Sonnet: se a chamada falha, o texto espera o dono. Uma versão que o dono manteve não volta à lista por outra denúncia; uma versão nova, sim.
- **Abrir mão de um tema:** é definitivo. A pessoa passa a ler os textos do tema e não pode mais escrever para ele. O servidor recusa rascunho e envio. O rascunho que ela já tinha fica guardado, só para leitura. Quem enviou antes de ler continua com a janela normal de 24h.
- **Idioma:** pt-BR e inglês, na interface, nos prompts e nos roasts (decidido em 2026-12-21; antes era só pt-BR). É localização, não tradução: cada idioma tem textos, prompts e persona próprios. O app abre no idioma do navegador, com um botão PT/EN no topo, e a escolha fica salva na conta. Quem usa o navegador em outro idioma vê o inglês. O roast sai no idioma do prompt.
- **Login:** GitHub ou Google, via Better Auth. O botão do Google só aparece quando os dois segredos dele existem no Worker. Quem entra com um login cujo e-mail confirmado já é de uma conta cai nessa conta, e as duas formas passam a abrir a mesma (decidido em 2026-12-23). Quem segue um link para uma página que pede conta volta a ela depois do login. Vale o e-mail principal, e só se o provedor o confirmou. O app guarda o endereço confirmado no último login. Com e-mails diferentes, a pessoa conecta o outro login em `/conta`. Duas contas da mesma pessoa se juntam, no login pelo mesmo e-mail confirmado ou ao conectar, quando uma delas nunca foi usada: sem texto, tema de que abriu mão, denúncia nem crédito além do bônus. A conta sem uso é apagada com o bônus dela, e os logins e sessões passam para a outra. Se as duas foram usadas, nada muda. Uma conta criada antes dessa regra só é reconhecida pelo e-mail depois de entrar de novo com o login que já usava; até lá, o outro login abre uma segunda conta, e a home dela mostra por um dia o caminho para juntar.
- **E-mails:** o app só manda o lembrete com o tema do dia, que nasce desligado, e avisos importantes da conta, para todos (decidido em 2026-12-23). O lembrete sai às 8h de Brasília, pelo Cloudflare Email Sending, para quem ligou e ainda não enviou texto para o tema nem abriu mão dele. São no máximo 300 por dia (`MAX_REMINDERS_PER_DAY`). Cada um traz um link assinado que desliga o lembrete sem login; abrir o link só mostra o botão, porque leitores de e-mail abrem links sozinhos. Quem já tinha conta vê o aviso de que o site passou a guardar o endereço junto da oferta do lembrete e em `/conta`, até responder à oferta ou até 25 de janeiro de 2027. Um endereço que a Cloudflare recusa por devolução ou spam tem o lembrete desligado. Os avisos da conta ainda não têm envio no código: o primeiro que for preciso traz o dele.
- **Pausa do lembrete:** depois de 14 lembretes seguidos sem a pessoa entrar no site (`REMINDERS_BEFORE_PAUSE`), o lembrete pausa (decidido em 2026-12-23). O critério é a visita com login, não a abertura do e-mail, que é imprecisa e pediria um rastreador. O banco guarda só a contagem de lembretes desde a última visita, sem a data dela. O último e-mail avisa e traz um link assinado para continuar, que também só age depois do botão. A pausa desfaz a resposta, então a home volta a oferecer o lembrete; quem disse "Não quero" continua sem ver a oferta.
- **Oferta do lembrete:** a home e a página de um texto enviado oferecem o lembrete no topo, porque quem nunca abre `/conta` não saberia dele. Sim ou não encerra a oferta nas duas, para sempre (`reminder_answered`). Quem ainda não tem o endereço guardado diz sim e passa pelo provedor do próprio login, que o confirma, e volta em `/conta`.
- **Termo "IA":** os textos do app não usam "IA" nem "AI" (decidido em 2026-12-23 e confirmado em 2026-12-24, inclusive para a entrada). Eles dizem "automática" ou "máquina", para ninguém achar que uma pessoa escreve a crítica ou faz a primeira revisão de uma denúncia.
- **Dados na mão do usuário:** nada depende de o dono ler um e-mail (decidido em 2026-12-23). Em `/conta`, a pessoa corrige o nome, baixa os dados em JSON e exclui a conta; na página de um texto, exclui o texto. O endereço de contato continua publicado porque a Resolução CD/ANPD 2/2022 exige um canal.
- **Excluir um texto:** o rascunho nunca enviado some inteiro. Do texto enviado ficam as linhas vazias, porque os limites do dia e os créditos contam por elas, e o tema passa a contar como aberto mão.
- **Contestar um texto tirado do ar:** o autor pede uma vez, na página do texto, e o pedido entra em `/denuncias`. Só o dono decide (decidido em 2026-12-23).
- **Excluir a conta:** em `/conta`, com link no topo de quem está logado. Apaga na hora a conta e tudo o que a pessoa escreveu (decidido em 2026-12-23). Fica uma linha por login em `deleted_account`, para que excluir e entrar de novo não renda outro bônus, outra crítica grátis no mesmo dia nem folga no teto diário.
- **Organização das páginas (decidida em 2026-12-24):** o topo é o mesmo em toda página: hoje, meus textos, ler, conta, o saldo ("1 grátis · 3 créditos") e o idioma. O dono vê também denúncias, sempre. Tudo o que é da pessoa fica em Conta, com as abas "Perfil e avisos" (`/conta`) e "Créditos" (`/creditos`), e o botão de sair. "Meus textos" separa os em aberto dos encerrados, e "ler" separa os temas liberados dos que pedem escrever ou abrir mão. Um texto enviado leva aos textos públicos do tema, e o tema leva de volta ao texto. A entrada fala primeiro de quem escreve (a vontade, o receio de mostrar, a segunda versão), e as funções aparecem como prova. Traz exemplos de crítica para três níveis e quanto custa. Ela só afirma o que o código faz ou os testes mostraram, e não diz que a crítica foi "treinada": o modelo é pronto, e o que se ajusta e testa são as instruções.
- **Privacidade e termos:** `/privacidade` e `/termos` abrem sem login, no idioma de quem lê, com o texto em `app/legal/`. Eles descrevem o que o código faz: uma mudança nos dados guardados, em quem os recebe ou nos prazos muda o texto e a data em `app/legal/contact.tsx` no mesmo PR.

## Prompt diário

- **Dia:** vira à meia-noite de `America/Sao_Paulo` (03:00 UTC), igual para todo mundo nos dois idiomas.
- **Formato:** um tema de 1 ou 2 frases e de 5 a 10 restrições que dê para checar, com tamanho máximo de 400 palavras.
- **Fila de prompts:** uma por idioma, com o próprio prompt do dia, a própria reserva e o próprio teto de rodadas.
  - Os prompts aprovados ficam numa fila. O prompt do dia é o primeiro que ainda não foi gasto.
  - Cada dia gasta um prompt por idioma, com ou sem envios (decidido em 2026-12-24). A primeira visita do dia o gasta, ou o lembrete das 8h, se ninguém entrou antes, e ele vale para todo mundo no dia inteiro.
  - Quando o último prompt é gasto, uma rodada nova de geração roda em segundo plano. Ninguém espera.
  - A fila é semeada no deploy. Se a rodada falhar, ela é tentada de novo no próximo acesso. Em último caso, entra um banco de reserva.
  - Um Durable Object por idioma garante que só uma rodada roda por vez em cada fila.
- **Rodada de geração:**
  - O modelo gera vários candidatos numa chamada, com raciocínio ligado. Ele recebe os temas recentes e os da fila, para não repetir.
  - O código confere o que é mecânico: quantidade de restrições, limite de palavras e JSON válido.
  - O mesmo modelo julga os candidatos numa chamada separada, com raciocínio ligado e veredito curto. Os critérios são variedade, se as restrições dá para checar, se combinam entre si, se cabe em 20 a 40 minutos, se tem pelo menos uma restrição que força uma escolha criativa e se funciona do nível infantil ao profissional.
  - Cada rodada aprova uns 5 prompts para a fila, com no máximo 2 rodadas por ciclo.
  - Custo estimado com o glm-5.3: até uns US$ 0,10 por rodada (ver `docs/deploy.md`, Custos esperados).
- **Disponibilidade:** um prompt aceita textos novos por 72h a partir da abertura, na primeira visita do dia ou no lembrete das 8h. Podem existir vários prompts abertos ao mesmo tempo, e o de hoje aparece em destaque. Quem tem rascunho vê o prazo para enviar; depois dele, o rascunho fica só para leitura. Quem tem assinatura começa e envia textos para qualquer prompt já aberto, e um rascunho começado como assinante ainda pode ser enviado depois que ela acaba.

## Escrita

- **Um texto por pessoa por prompt.** O título é obrigatório, numa linha só, com até 100 caracteres.
- **Versões:** cada clique em "Enviar" congela uma versão. A primeira versão é a submissão. Entre um envio e outro, o rascunho é salvo sozinho, como foi digitado: as regras de título e de caracteres só valem no envio. Se o salvamento falha, o editor continua aberto, o texto fica guardado no navegador e o app tenta de novo.
- **Página do texto (decidida em 2026-12-22):** uma trilha sempre visível leva a cada versão e ao rascunho, uma por vez, cada uma com o próprio endereço (`?versao=3`, `?versao=rascunho`). O texto fica à direita e a crítica à esquerda, com as sugestões numeradas no trecho que citam. Dá para ver o que mudou desde a versão anterior e continuar o rascunho a partir de qualquer versão, com "Desfazer". Ao lado do rascunho fica a crítica mais recente, que avisa quais trechos já mudaram. O botão de pedir a crítica aparece só na página da versão, com o custo. Antes da crítica, essa página mostra o resultado das restrições que o código confere e o caminho para corrigir. Depois dela, leva a reescrever e, se a versão cumpriu tudo, a publicar.
- **Página de hoje depois do envio:** no lugar do editor, mostra como foi a última versão e um próximo passo: pedir a crítica, ver a crítica e reescrever, ou continuar o rascunho.
- **Virada do dia:** quem já está escrevendo continua no tema em que começou, mesmo depois da meia-noite.
- **Janela:** a partir do primeiro envio da pessoa, o texto aceita versões novas e roasts por 24h. Depois disso trava, mas continua disponível para leitura: abre na última versão, e um rascunho que não chegou a ser enviado também pode ser lido e copiado. A página de hoje avisa dessa janela antes do primeiro envio, e a do texto avisa que a crítica que permite publicar também precisa sair dentro dela.
- **Caracteres:** texto puro, sempre exibido sem markdown e sem HTML. Emojis são permitidos. Caracteres invisíveis e de controle são bloqueados: largura zero, controles bidi e tag characters (U+E0000 em diante). O app bloqueia o envio e marca o caractere.

## Roast

- **Persona:** o modelo estima o nível do texto (infantil, intermediário, avançado ou profissional; na tela, "infantil" aparece como "iniciante") e escolhe o professor certo, que vai do professor do fundamental ao editor literário.
- **Roast grátis:** um por pessoa por dia, somando todos os textos. O dia é o de `America/Sao_Paulo`. Uma tentativa que falha devolve o roast, até 3 tentativas por dia.
- **Roast pago:** depois do grátis, cada roast do dia custa 1 crédito. Os dois usam o mesmo modelo. O cadastro dá 3 créditos de bônus, uma vez por conta do justwrite, dentro de um teto mensal comum a todos. Uma conta do GitHub precisa ter mais de 30 dias; o Google não informa a idade das contas, então elas ganham sem essa checagem (decidido em 2026-12-23). O checkout com Pix fica para o próximo incremento.
- **Cada roast lê uma versão específica do texto.**
- **Defesas contra prompt injection:**
  - A saída é um JSON com schema fixo e limites por campo: nível de uma lista fechada; cada restrição com status e evidência de até 200 caracteres; de 3 a 6 sugestões de até 400 caracteres; e um fecho de até 200. O servidor valida e descarta o que não obedece.
  - Toda chamada tem limite de tokens (`max_completion_tokens`).
  - O código checa o que é mecânico (palavras, palavras proibidas, parágrafos, primeira e última frase) e passa o resultado ao modelo como fato.
  - Toda evidência citada precisa aparecer literalmente no texto, e o código confere.
  - O texto do usuário vai delimitado como dado. Os roasts recusados ficam registrados.
- **Conserto de defeitos:** quando a resposta passa nas checagens mas tem defeitos (sugestão que só copia uma frase do texto, prosa cortada no meio da frase, palavra colada, em camelCase ou em inglês), o app faz uma única chamada extra ao mesmo modelo, na mesma tentativa, pedindo o JSON corrigido. O pedido lista só o campo e o tipo de cada defeito, nunca o texto do aluno. A resposta nova passa pelas mesmas checagens. Se sobrar defeito, as sugestões copiadas saem e a prosa cortada termina na última frase completa. A primeira chamada pode usar os 60 s do roast; o conserto usa o que sobrar e só roda se sobrarem 15 s.
- **Duelos encerrados:** até 2026-12-22, uma tentativa em três mostrava dois roasts de modelos diferentes, às cegas, e a pessoa votava. Os duelos antigos continuam nos textos e ainda aceitam voto. O placar está em [arena.md](arena.md).
- **Instruções do Sonnet em português:** antes de julgar, o modelo escreve no campo `leitura` o que entendeu do texto. O app descarta esse campo. As instruções também pedem que ele respeite gíria, oralidade e palavra inventada que combinam com a voz do narrador. Os modelos de reserva usam as instruções anteriores, porque com as novas eles passaram do limite de 4.000 tokens em 3 de 5 chamadas. O inglês também continua com as anteriores, porque as novas só foram testadas em português.
- **Teste de qualidade:** as instruções novas foram comparadas às anteriores no Sonnet em 6 textos guardados para a prova, 3 vezes cada. Elas respeitaram o estilo do autor em 15 de 18 roasts, contra 11 de 18, e empataram nos outros critérios. Numa leitura às cegas de 18 pares, o Claude Fable preferiu as novas em 14.

## Custos e travas

- Os modelos abertos são chamados por `env.AI.run()`, direto no Workers AI, sem AI Gateway. Eles exigem o plano Workers Paid, e o uso é cobrado na fatura da conta, sem saldo pré-pago. Os tetos no código limitam o gasto.
- O Sonnet é chamado pelo AI Gateway `default`, com a chave da Anthropic guardada lá, nunca no código nem nos segredos do Worker. Cada chamada proíbe a cobrança pela Cloudflare (`cf-aig-no-wholesale`) e o registro do texto nos logs do gateway (`cf-aig-collect-log`).
- **Reserva do Sonnet:** quando a chamada do Sonnet é recusada (crédito do mês acabou, limite de uso, serviço fora do ar, bloqueio do AI Gateway), o roast vai para o DeepSeek e, se ele falhar, para o glm-5.3, desde que sobrem 15 s dos 60 s. O roast fica gravado com o modelo que respondeu.

## Stack

- React Router v8 num Worker só, a partir do template oficial do Cloudflare.
- D1 com Drizzle, usando o adaptador do Better Auth para o Drizzle.
- Durable Object como trava da geração da fila.
- Domínio: `justwrite.frega.dev`.

## Fica para depois

- Checkout com Pix: provedor, pacotes e preço do crédito.
- Detector dedicado de prompt injection, se aparecer abuso.
- Escrever em prompts que já fecharam.
