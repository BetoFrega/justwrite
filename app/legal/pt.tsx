import { Link } from "react-router";

import { REFUND_DAYS } from "~/credits/pack";
import { PAID_ROASTS_PER_HOUR } from "~/domain/limits";
import { REMINDERS_BEFORE_PAUSE } from "~/reminder/pause";
import { ContactLink, MAINTAINER } from "./contact";

export const Privacy = () => (
  <>
    <p>
      O justwrite é um site de treino de escrita mantido por {MAINTAINER}, que responde pelos seus dados. Você baixa,
      corrige e exclui os seus dados <Link to="/conta">na página da conta</Link>, sem precisar pedir a ninguém.
    </p>

    <h2>O resumo</h2>
    <ul>
      <li>Os outros usuários só leem o que você publicar.</li>
      <li>
        Quem escreve as críticas é um modelo de linguagem, um programa que lê e escreve texto. Para isso, a versão que
        você manda para a crítica vai para a Anthropic ou para a Cloudflare.
      </li>
      <li>O site não tem anúncios, não vende dados e não usa ferramentas que acompanham você por outros sites.</li>
    </ul>

    <h2>O que o site guarda</h2>
    <ul>
      <li>
        <strong>Do GitHub:</strong> o número da sua conta, o nome de usuário, o nome e a data em que a conta
        foi criada. A data serve para decidir se você ganha os créditos de boas-vindas.
      </li>
      <li>
        <strong>Do Google:</strong> o número da sua conta e o nome.
      </li>
      <li>
        <strong>O seu e-mail:</strong> o endereço confirmado pelo GitHub ou pelo Google no seu último login. Ele serve
        para reconhecer que os dois logins são da mesma pessoa e para mandar os e-mails descritos abaixo.
      </li>
      <li>
        <strong>O que você escreve:</strong> rascunhos, versões enviadas, críticas recebidas, votos e comentários sobre
        críticas e os motivos das denúncias e dos pedidos de revisão que fizer. Em cada texto, guardamos também se o
        rascunho começou com uma assinatura ativa.
      </li>
      <li>
        <strong>O uso da conta:</strong> idioma escolhido, a sua resposta ao lembrete diário, quantos
        lembretes você recebeu desde a última vez que entrou, a sua assinatura, créditos ganhos, comprados e gastos, textos publicados e temas de que
        você abriu mão.
      </li>
      <li>
        <strong>As suas compras:</strong> a data e a hora, o valor, se foi por Pix ou cartão, a quantidade de créditos, o
        número do pagamento na Stripe e os reembolsos. De uma assinatura, também o nível, o período pago e o número dela na
        Stripe. Os dados do cartão ou do Pix ficam só com a Stripe.
      </li>
      <li>
        <strong>Registros técnicos:</strong> endereço IP, navegador, página pedida e horário de cada acesso. Eles
        servem para achar erros e conter abusos, e somem em até 7 dias.
      </li>
    </ul>
    <p>
      A sua senha nunca passa pelo justwrite, que também
      não guarda acesso às suas contas do GitHub e do Google.
    </p>

    <h2>Os e-mails que você recebe</h2>
    <p>
      O lembrete com o tema do dia só chega se você ligar, e cada um traz um link para desligar. Ele pausa
      depois de {REMINDERS_BEFORE_PAUSE} e-mails seguidos sem você entrar no site. O site não registra se você abriu o e-mail. Fora o lembrete, o site só
      escreve para avisar de algo importante sobre a conta, como uma mudança nos termos. Nenhum e-mail traz anúncio, e
      os outros usuários não veem o seu endereço.
    </p>

    <h2>Quem pode ler os seus textos</h2>
    <p>
      Rascunhos e críticas não aparecem para outros usuários. Um texto publicado pode ser lido por quem tem conta e já
      escreveu para o mesmo tema ou abriu mão dele. Você escolhe se ele sai com o seu nome ou como anônimo, e pode
      voltar a deixá-lo privado quando quiser.
    </p>
    <p>
      Quem mantém o site tem acesso técnico ao banco de dados, inclusive aos textos privados e à autoria dos anônimos.
      Esse acesso só é usado para resolver um problema, avaliar uma denúncia, atender a um pedido seu ou cumprir a lei.
    </p>

    <h2>Quem recebe os seus dados</h2>
    <ul>
      <li>
        <strong>Cloudflare:</strong> hospeda o site, o banco de dados e os registros técnicos, e entrega os e-mails. Quando a Anthropic não
        responde, ela também roda os modelos de reserva que escrevem a crítica, o DeepSeek e o GLM. As empresas que
        criaram esses dois modelos não recebem o texto.
      </li>
      <li>
        <strong>Anthropic:</strong> recebe o título, o texto e o tema quando você pede uma crítica. Também recebe um
        texto público que foi denunciado, para a primeira revisão. Os dados da sua conta não vão junto.
      </li>
      <li>
        <strong>Stripe:</strong> processa a compra de créditos e a cobrança da assinatura. Recebe o que você preenche na página de pagamento ou o que a
        sua carteira digital envia, como nome, e-mail e endereço, além do valor e do número da sua conta no justwrite, e
        segue{" "}
        <a href="https://stripe.com/br/privacy">a política de privacidade dela</a>. Os seus textos não vão junto.
      </li>
      <li>
        <strong>GitHub e Google:</strong> ficam sabendo que você entrou no justwrite, mas não recebem os seus textos.
      </li>
    </ul>
    <p>
      Pelos contratos dessas empresas,{" "}
      <a href="https://www.anthropic.com/legal/commercial-terms">a Anthropic</a> e{" "}
      <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/">a Cloudflare</a> não podem treinar
      modelos com o que o justwrite envia. A Anthropic apaga os textos em até 30 dias, mas pode guardar por até 2 anos o
      que o sistema dela marcar como violação de regras. A Cloudflare pode manter uma cópia das respostas dos modelos por até 7 dias.
    </p>
    <p>
      O banco de dados fica na América do Norte, e essas empresas também tratam dados fora do Brasil. Sem esse envio, o
      site não funciona. Fora elas, os dados só são entregues a alguém por obrigação legal.
    </p>
    <p>
      Os dados recebidos do Google só servem para o login, para reconhecer a sua conta, para mostrar o seu nome e para mandar os e-mails descritos acima. Eles não são vendidos, não são
      usados em anúncios e não treinam modelos.
    </p>

    <h2>Decisões automáticas</h2>
    <p>
      A crítica diz se uma versão cumpriu as restrições do tema, e só uma versão que cumpriu todas pode ser publicada.
      Se discordar de uma crítica, peça outra enquanto o texto estiver aberto. Quando alguém denuncia um texto, uma
      revisão automática pode tirá-lo do ar se o abuso for claro. Se for o seu, peça a revisão na página do texto: uma
      pessoa decide, e o resultado aparece ali.
    </p>

    <h2>Cookies</h2>
    <p>
      O site usa só os cookies de que precisa: um mantém você conectado, outro existe por alguns minutos enquanto você
      entra, e o terceiro lembra o idioma por um ano. Se a conexão cair, o que você está escrevendo também fica guardado
      no seu navegador até ser salvo.
    </p>

    <h2>Por quanto tempo</h2>
    <p>
      A conta e os textos ficam guardados até você excluir. O que você exclui some do site na hora, mas pode continuar
      nas cópias de segurança por até 30 dias.
    </p>
    <p>
      De um texto enviado e excluído, ficam só o tema e as datas dos envios e das críticas, sem nada do que foi escrito, para
      contar limites e créditos. Da <Link to="/conta">conta excluída</Link>, ficam o número da conta do GitHub ou do
      Google, a data da exclusão, o mês em que os créditos de boas-vindas saíram e quantas críticas grátis foram pedidas
      naquele dia. Assim ninguém ganha duas vezes os mesmos créditos. As compras também ficam, sem ligação com a conta
      excluída, porque a lei obriga quem vende a guardar o registro das vendas.
    </p>

    <h2>Os seus direitos</h2>
    <p>
      Você mesmo faz, na hora:
    </p>
    <ul>
      <li>
        baixar uma cópia dos seus dados, corrigir o nome e excluir a conta, <Link to="/conta">na página da conta</Link>;
      </li>
      <li>excluir um texto ou voltar um texto público a privado, na página do texto.</li>
    </ul>
    <p>
      Se perdeu o acesso à conta ou tem outra dúvida sobre os seus dados, escreva para <ContactLink />. Você também pode
      reclamar à <a href="https://www.gov.br/anpd/pt-br">Autoridade Nacional de Proteção de Dados</a>.
    </p>
    <p>
      Pela lei brasileira (LGPD), o site trata a conta, os textos, as críticas e as compras para prestar o serviço que você pediu.
      Os registros técnicos, a revisão de denúncias e o controle dos créditos se apoiam no legítimo interesse de manter
      o site seguro.
    </p>

    <h2>Idade</h2>
    <p>O justwrite é para maiores de 18 anos. Se você é mais novo, não crie uma conta.</p>

    <h2>Mudanças</h2>
    <p>Quando esta política mudar, a data no topo muda junto. Uma mudança importante também é avisada no site.</p>
    <p>
      Em dezembro de 2026, o site passou a guardar o seu endereço de e-mail e a oferecer o lembrete diário. Antes,
      guardava só um código calculado a partir dele. O endereço entra no próximo login ou quando você liga o lembrete.
      No mesmo mês, começou a vender créditos e a guardar o registro das compras.
    </p>
  </>
);

export const Terms = () => (
  <>
    <p>
      Estes termos valem para quem usa o justwrite, um site de treino de escrita mantido por {MAINTAINER}. Ao entrar com
      a sua conta, você concorda com eles. A <Link to="/privacidade">política de privacidade</Link> explica o que
      acontece com os seus dados.
    </p>

    <h2>Quem pode usar</h2>
    <p>
      Você precisa ter 18 anos ou mais e entrar com uma conta sua do GitHub ou do Google. Você responde pelo que for
      feito com a sua conta.
    </p>

    <h2>Os seus textos são seus</h2>
    <p>
      O justwrite não fica com os direitos do que você escreve. Você só autoriza o site a guardar os seus textos, a
      enviá-los aos modelos de linguagem que fazem a crítica e a revisão, e a mostrar aos outros usuários os que você
      publicar. Essa última autorização acaba quando você volta o texto a privado.
    </p>
    <p>
      Envie só o que você escreveu ou tem direito de usar. Os textos dos outros continuam sendo deles: para copiar ou
      republicar, peça ao autor.
    </p>

    <h2>O que não pode ser publicado</h2>
    <p>A ficção pode ser sombria. Mas não publique um texto que:</p>
    <ul>
      <li>sexualize crianças ou adolescentes;</li>
      <li>ataque pessoas por raça, religião, gênero, orientação sexual, deficiência ou origem;</li>
      <li>ameace, persiga ou difame uma pessoa real;</li>
      <li>exponha dados pessoais de alguém;</li>
      <li>incentive o leitor a se machucar;</li>
      <li>seja propaganda, golpe ou cópia do texto de outra pessoa.</li>
    </ul>
    <p>Também não tente burlar os limites do site, acessar a conta de outra pessoa ou derrubar o serviço.</p>

    <h2>Denúncias</h2>
    <p>
      Quem lê um texto público pode denunciá-lo, e o autor não fica sabendo quem foi. Uma revisão automática tira do ar
      os casos claros de abuso. Se o seu texto sair do ar, você pode pedir a revisão na página dele, uma vez, e uma
      pessoa decide se ele volta. Quem repetir abusos ou cometer um abuso grave pode perder a conta.
    </p>

    <h2>As críticas</h2>
    <p>
      As críticas são escritas por modelos de linguagem, não por pessoas. O tom é de brincadeira, e elas podem errar.
      Use o que ajudar e ignore o resto.
    </p>

    <h2>Críticas grátis e créditos</h2>
    <p>
      Você tem direito a uma crítica grátis por dia, enquanto houver vaga no limite diário do site. Cada crítica a mais
      custa 1 crédito, e o crédito volta se a crítica falhar. Contas novas podem ganhar créditos de boas-vindas, limitados
      por mês.
    </p>

    <h2>Compra de créditos</h2>
    <p>
      O preço, a quantidade e os dados de quem vende aparecem <Link to="/creditos">na página de créditos</Link> antes do
      pagamento, que é feito na Stripe. Por enquanto, a venda é só no Brasil. Os créditos entram no saldo quando a Stripe
      confirma o pagamento.
    </p>
    <ul>
      <li>
        Você pode desistir da compra em até {REFUND_DAYS} dias depois do pagamento, sem dar motivo, na página de créditos.
        Se não usou nenhum crédito, recebe de volta tudo o que pagou. Se usou parte, recebe o valor dos que sobraram, que
        saem do saldo.
      </li>
      <li>Créditos já usados não são reembolsados, porque cada um pagou uma crítica que você recebeu.</li>
      <li>
        Créditos comprados não vencem, não passam de uma conta para outra e, depois do prazo de desistência, não são
        trocados por dinheiro. Uma mudança de preço só vale para compras novas.
      </li>
      <li>Excluir a conta apaga os créditos. Se quiser o reembolso, peça antes.</li>
      <li>Se o site encerrar, você recebe de volta o valor dos créditos comprados que não usou.</li>
    </ul>

    <h2>Assinatura</h2>
    <p>
      Quando a assinatura está à venda, o preço e o que cada nível inclui aparecem <Link to="/creditos">na página de créditos</Link> antes do pagamento, que
      é feito na Stripe, no cartão ou no Pix Automático. Por enquanto, a venda é só no Brasil.
    </p>
    <ul>
      <li>
        A cobrança é mensal e automática até você cancelar, na página de créditos. Depois de cancelar, a assinatura vale
        até o fim do mês já pago.
      </li>
      <li>
        Você pode desistir em até {REFUND_DAYS} dias depois de assinar, sem dar motivo, na mesma página. Recebe o valor
        pago menos o dos dias usados, contando o dia do pedido, e a assinatura acaba na hora.
      </li>
      <li>
        As críticas da assinatura valem só no dia: são usadas depois da grátis e antes dos créditos, e não acumulam. Vale
        o mesmo limite de {PAID_ROASTS_PER_HOUR} pedidos de crítica paga por hora.
      </li>
      <li>
        Enquanto a assinatura vale, você pode escrever para os temas que já passaram. Quando ela acaba, você ainda envia os rascunhos
        que começou como assinante, mas não começa outros em temas abertos há mais de 72 horas.
      </li>
      <li>
        A assinatura vale até o fim do mês pago e volta quando o pagamento do mês seguinte é confirmado. No Pix Automático, o banco
        só debita cerca de 3 dias depois do vencimento, e até 6 se precisar tentar de novo: mesmo pagando em dia, você fica
        esses dias sem a assinatura a cada mês. Os dias sem assinatura não são somados depois: o mês
        continua contando da data de vencimento.
      </li>
      <li>
        Ao mudar de nível, você paga o mês do nível novo, que começa na hora, e recebe de volta o valor dos dias que não
        usou do anterior.
      </li>
      <li>Uma mudança de preço só vale para assinaturas novas. Uma cobrança contestada ou devolvida encerra a assinatura.</li>
      <li>
        Excluir a conta cancela a assinatura, e os dias pagos que faltam se perdem. Se quiser o reembolso, peça antes.
      </li>
      <li>Se o site encerrar, as cobranças param e você recebe de volta o valor dos dias pagos que faltam.</li>
    </ul>

    <h2>Prazos dos temas</h2>
    <p>
      Cada tema tem prazo para o primeiro envio. Depois dele, você tem 24 horas para mandar novas versões e pedir
      críticas. Abrir mão de um tema para ler os textos dos outros não tem volta.
    </p>

    <h2>O site pode falhar ou mudar</h2>
    <p>
      O justwrite é um projeto pequeno, e o uso grátis é oferecido como está. O site pode sair do ar ou perder dados, então
      guarde uma cópia do que for importante para você. Se o site for encerrar, o aviso sai antes, para você copiar os
      seus textos.
    </p>

    <h2>Sair</h2>
    <p>
      Você pode parar de usar o site quando quiser, <Link to="/conta">baixar os seus dados e excluir a conta</Link>, com
      tudo o que escreveu. Dúvidas sobre estes termos: <ContactLink />.
    </p>

    <h2>Lei e mudanças</h2>
    <p>
      Vale a lei brasileira, e nada aqui tira os direitos que ela garante a você. Quando estes termos mudarem, a data no
      topo muda junto. Uma mudança importante também é avisada no site.
    </p>
  </>
);
