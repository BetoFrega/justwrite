import { DEFAULT_LANGUAGE, type Language } from "~/domain/language";
import {
  MAX_BODY_CODE_POINTS,
  MAX_REASON,
  MAX_TITLE_GRAPHEMES,
  MAX_VERSIONS,
  PAID_MAX_BODY,
} from "~/domain/limits";

const TIME_ZONE = "America/Sao_Paulo";
const ptDateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: TIME_ZONE });
// Names the zone: readers of English are rarely on São Paulo time.
const enDateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
  timeZone: TIME_ZONE,
});
const dayParts = (locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: TIME_ZONE });
const ptDay = dayParts("pt-BR");
const enDay = dayParts("en-US");
const partOf = (format: Intl.DateTimeFormat, date: Date, type: string) =>
  format.formatToParts(date).find((p) => p.type === type)!.value.replace(".", "");

const PT = {
  /** Page. */
  title: { text: "Texto · justwrite", texts: "Meus textos · justwrite" },
  description: "Treino diário de escrita criativa.",
  nav: { label: "Principal", language: "Idioma", today: "hoje", texts: "meus textos", signOut: "Sair" },
  dateTime: (date: Date) => ptDateTime.format(date),
  /** "sáb, 19 dez": the parts without Intl's abbreviation dots and "de". */
  day: (date: Date) => `${partOf(ptDay, date, "weekday")}, ${partOf(ptDay, date, "day")} ${partOf(ptDay, date, "month")}`,
  credits: (n: number) => (n === 1 ? "1 crédito" : `${n} créditos`),
  untitled: "Sem título",
  crash: {
    oops: "Ops!",
    unexpected: "Ocorreu um erro inesperado.",
    error: "Erro",
    notFound: "A página não foi encontrada.",
    back: "Voltar para hoje",
  },
  landing: {
    todaysTheme: "tema de hoje",
    heading: "Treino diário de escrita criativa.",
    pitch:
      "Todo dia sai um tema com algumas restrições. Você escreve, envia e recebe uma crítica bem-humorada, feita por IA, que aponta o que funcionou e o que faltou.",
    loginFailed: "Não deu para entrar com o GitHub. Tente de novo.",
    signIn: "Entrar com GitHub",
    todaysConstraints: "Restrições de hoje",
  },
  texts: {
    heading: "Meus textos",
    empty: "Você ainda não escreveu nenhum texto.",
    versions: (n: number) => `Versões: ${n}.`,
  },
  state: {
    draft: "Rascunho, ainda não enviado",
    open: (until: string) => `Aceita novas versões até ${until}`,
    locked: (since: string) => `Travado desde ${since}`,
  },
  editor: {
    prompt: (id: number) => `prompt ${id}`,
    constraints: "Restrições",
    constraintCount: (n: number) => (n === 1 ? "1 restrição" : `${n} restrições`),
    show: "ver",
    hide: "ocultar",
    words: (n: number) => (n === 1 ? "1 palavra" : `${n} palavras`),
    range: { below: "abaixo da", above: "acima da", within: "dentro da" },
    inRange: (words: string, where: string, min: number, max: number) =>
      `${words}, ${where} faixa de ${min} a ${max}.`,
    field: { title: "Título", body: "Texto" },
    forbiddenChar: (field: string, position: number, reason: string, codePoint: string) =>
      `${field}, posição ${position}: ${reason} (${codePoint})`,
    promptChanged: "O prompt do dia mudou. Confira as restrições antes de enviar.",
    placeholder: "Escreva seu texto aqui",
    yourText: "Seu texto",
    offline: "Sem conexão com o servidor. Continue escrevendo: o texto está guardado neste navegador e vamos tentar salvar de novo.",
    signInAgain: "Entrar em outra aba",
    saved: "Rascunho salvo.",
    save: "Salvar",
    /** After `save` where there is room. */
    saveWhat: " rascunho",
    send: "Enviar versão",
  },
  versions: {
    heading: "Versões",
    none: "Nenhuma versão enviada.",
    name: (n: number, title: string) => `Versão ${n}: ${title}`,
    sentAt: (date: string) => `Enviada em ${date}`,
    read: "Ler a versão enviada",
    sent: (n: number) => `Versão ${n} enviada.`,
    see: "Ver a versão enviada",
    reading: "Lendo seu texto…",
    wait: "Pode levar até um minuto.",
    keepWriting: "Enquanto isso, dá para continuar escrevendo.",
    ready: (n: number) => `A crítica da versão ${n} está pronta.`,
    seeRoast: "Ver a crítica",
    freeRoast: "Pedir a crítica grátis de hoje",
    noCredits: "Sem créditos",
    paidRoast: "Crítica extra · 1 crédito",
    roastFrom: (date: string) => `Crítica de ${date}`,
  },
  roast: {
    level: {
      infantil: "infantil",
      intermediario: "intermediário",
      avancado: "avançado",
      profissional: "profissional",
    },
    // The personas the roast prompt assigns to each level.
    persona: {
      infantil: "Professor do fundamental",
      intermediario: "Professor de oficina literária",
      avancado: "Editor literário",
      profissional: "Editor literário",
    },
    estimated: (level: string) => `Nível estimado: ${level}`,
    met: "cumprida",
    notMet: "não cumprida",
    score: (met: number, total: number) => `${met} de ${total} cumpridas.`,
    suggestions: "Sugestões",
    thanks: "Obrigado, anotado.",
    unhelpful: "Esta crítica não ajudou",
    whatWasMissing: "O que faltou ou o que estava errado?",
    sendReason: "Enviar",
  },
  duel: {
    title: "Duelo às cegas.",
    intro:
      "Dois modelos de IA diferentes fizeram estas críticas, sem dizer qual é qual. Vote na que mais ajudou: os votos ajudam a escolher o modelo do justwrite.",
    voted: (side: string) => `Você preferiu a crítica ${side}. Obrigado pelo voto.`,
    heading: (side: string) => `Crítica ${side}`,
    pick: (side: string) => `Prefiro a crítica ${side}`,
    yourPick: "Sua escolha",
  },
  /** What the server refuses, by the code it returns. */
  errors: {
    title_missing: "O título é obrigatório.",
    title_multiline: "O título deve ter uma linha só.",
    title_too_long: `O título pode ter até ${MAX_TITLE_GRAPHEMES} caracteres.`,
    body_missing: "O texto é obrigatório.",
    body_too_long: `O texto pode ter até ${MAX_BODY_CODE_POINTS.toLocaleString("pt-BR")} caracteres.`,
    forbidden_chars: "Há caracteres invisíveis ou de controle.",
    prompt_closed: "Este prompt não aceita mais textos.",
    text_locked: "Este texto já travou: passaram 24h do primeiro envio.",
    too_many_versions: `Este texto já tem ${MAX_VERSIONS} versões, o máximo.`,
    no_free_left: "Você já usou a crítica grátis de hoje. Amanhã tem outra.",
    no_free_today: "As críticas grátis chegaram ao limite de hoje. Amanhã tem mais.",
    no_credits: "Você não tem créditos para mais uma crítica.",
    no_paid_left: "Este texto já teve todas as críticas pagas possíveis.",
    no_paid_today: "As críticas pagas chegaram ao limite de hoje. Tente de novo amanhã.",
    model_refused: "O modelo recusou este texto, e o crédito foi gasto.",
    too_long_to_pay: `A crítica paga aceita textos de até ${PAID_MAX_BODY.toLocaleString("pt-BR")} caracteres.`,
    try_again: "Não deu para gerar a crítica agora. Tente de novo.",
    signed_out: "Sua sessão terminou. Seu texto continua aqui: entre de novo para salvar.",
    not_sent: "Não deu para enviar agora. Confira a conexão e tente de novo.",
    roast_unknown: "A conexão caiu durante a crítica. Recarregue a página para ver se ela chegou.",
    already_voted: "Você já votou neste duelo.",
    no_reason: "Conte por que esta crítica não ajudou.",
    reason_too_long: `Use até ${MAX_REASON} caracteres para contar por quê.`,
    already_disliked: "Você já disse por que esta crítica não ajudou.",
  },
  /** Why a character is refused, by the code findForbiddenChars gives. */
  forbidden: {
    control: "caractere de controle",
    surrogate: "surrogate isolado",
    private_use: "caractere de uso privado",
    direction: "controle de direção do texto",
    tag: "caractere de tag",
    variation: "seletor de variação",
    unassigned: "caractere não atribuído",
    line_break: "quebra de linha fora do padrão",
    invisible: "caractere invisível",
  },
};
export type Strings = typeof PT;
export type ErrorCode = keyof Strings["errors"];
export type ForbiddenReason = keyof Strings["forbidden"];

// Written for English readers, not translated line by line.
const EN: Strings = {
  title: { text: "Your piece · justwrite", texts: "My writing · justwrite" },
  description: "Daily creative writing practice.",
  nav: { label: "Main", language: "Language", today: "today", texts: "my writing", signOut: "Sign out" },
  dateTime: (date) => enDateTime.format(date),
  day: (date) => `${partOf(enDay, date, "weekday")}, ${partOf(enDay, date, "month")} ${partOf(enDay, date, "day")}`,
  credits: (n) => (n === 1 ? "1 credit" : `${n} credits`),
  untitled: "Untitled",
  crash: {
    oops: "Oops!",
    unexpected: "Something went wrong on our end.",
    error: "Error",
    notFound: "There’s nothing at this address.",
    back: "Back to today",
  },
  landing: {
    todaysTheme: "today’s theme",
    heading: "A little creative writing, every day.",
    pitch:
      "Each day brings a theme and a handful of constraints. Write your piece, submit it, and get roasted: an AI critique of what landed and what didn’t.",
    loginFailed: "GitHub sign-in didn’t go through. Give it another try.",
    signIn: "Sign in with GitHub",
    todaysConstraints: "Today’s constraints",
  },
  texts: {
    heading: "My writing",
    empty: "Nothing here yet. Today’s theme is waiting.",
    versions: (n) => (n === 1 ? "1 version." : `${n} versions.`),
  },
  state: {
    draft: "Draft, not submitted yet",
    open: (until) => `Open for new versions until ${until}`,
    locked: (since) => `Locked since ${since}`,
  },
  editor: {
    prompt: (id) => `prompt ${id}`,
    constraints: "Constraints",
    constraintCount: (n) => (n === 1 ? "1 constraint" : `${n} constraints`),
    show: "show",
    hide: "hide",
    words: (n) => (n === 1 ? "1 word" : `${n} words`),
    range: { below: "below", above: "above", within: "within" },
    inRange: (words, where, min, max) => `${words}, ${where} the ${min} to ${max} range.`,
    field: { title: "Title", body: "Piece" },
    forbiddenChar: (field, position, reason, codePoint) => `${field}, position ${position}: ${reason} (${codePoint})`,
    promptChanged: "Today’s prompt just changed. Check the constraints before you submit.",
    placeholder: "Write your piece here",
    yourText: "Your piece",
    offline: "Can’t reach the server. Keep writing: your piece is stored in this browser, and we’ll keep trying to save it.",
    signInAgain: "Sign in on another tab",
    saved: "Draft saved.",
    save: "Save",
    saveWhat: " draft",
    send: "Submit version",
  },
  versions: {
    heading: "Versions",
    none: "Nothing submitted yet.",
    name: (n, title) => `Version ${n}: ${title}`,
    sentAt: (date) => `Submitted ${date}`,
    read: "Read this version",
    sent: (n) => `Version ${n} submitted.`,
    see: "See the submitted version",
    reading: "Reading your piece…",
    wait: "This can take up to a minute.",
    keepWriting: "You can keep writing in the meantime.",
    ready: (n) => `The roast of version ${n} is ready.`,
    seeRoast: "See the roast",
    freeRoast: "Get today’s free roast",
    noCredits: "No credits left",
    paidRoast: "Another roast · 1 credit",
    roastFrom: (date) => `Roast from ${date}`,
  },
  roast: {
    level: {
      infantil: "beginner",
      intermediario: "intermediate",
      avancado: "advanced",
      profissional: "professional",
    },
    persona: {
      infantil: "Grade school teacher",
      intermediario: "Workshop instructor",
      avancado: "Literary editor",
      profissional: "Literary editor",
    },
    estimated: (level) => `Reads as: ${level}`,
    met: "met",
    notMet: "not met",
    score: (met, total) => `${met} of ${total} met.`,
    suggestions: "Suggestions",
    thanks: "Thanks, noted.",
    unhelpful: "This roast didn’t help",
    whatWasMissing: "What was missing or wrong?",
    sendReason: "Send",
  },
  duel: {
    title: "Blind duel.",
    intro:
      "Two different AI models wrote these roasts, and we’re not saying which is which. Vote for the one that helped more: your votes help pick the model justwrite uses.",
    voted: (side) => `You picked roast ${side}. Thanks for voting.`,
    heading: (side) => `Roast ${side}`,
    pick: (side) => `Roast ${side} helped more`,
    yourPick: "Your pick",
  },
  errors: {
    title_missing: "Your piece needs a title.",
    title_multiline: "Keep the title to a single line.",
    title_too_long: `Titles can have up to ${MAX_TITLE_GRAPHEMES} characters.`,
    body_missing: "There’s nothing to submit yet. Write something first.",
    body_too_long: `Pieces can have up to ${MAX_BODY_CODE_POINTS.toLocaleString("en-US")} characters.`,
    forbidden_chars: "There are invisible or control characters in here.",
    prompt_closed: "This prompt is closed to new pieces.",
    text_locked: "This piece is locked: it’s been 24 hours since you first submitted it.",
    too_many_versions: `This piece already has ${MAX_VERSIONS} versions, the maximum.`,
    no_free_left: "You’ve used today’s free roast. You get another one tomorrow.",
    no_free_today: "We’re out of free roasts for today. More tomorrow.",
    no_credits: "You don’t have any credits left for another roast.",
    no_paid_left: "This piece has had all the paid roasts it can get.",
    no_paid_today: "We’re out of paid roasts for today. Try again tomorrow.",
    model_refused: "The model refused this piece, and the credit was spent.",
    too_long_to_pay: `Paid roasts take pieces of up to ${PAID_MAX_BODY.toLocaleString("en-US")} characters.`,
    try_again: "We couldn’t get your roast this time. Try again.",
    signed_out: "You’ve been signed out. Your piece is still here: sign in again to save it.",
    not_sent: "That didn’t go through. Check your connection and try again.",
    roast_unknown: "The connection dropped during the roast. Reload the page to see whether it arrived.",
    already_voted: "You’ve already voted in this duel.",
    no_reason: "Tell us why this roast didn’t help.",
    reason_too_long: `Keep it to ${MAX_REASON} characters or fewer.`,
    already_disliked: "You’ve already told us why this roast didn’t help.",
  },
  forbidden: {
    control: "control character",
    surrogate: "lone surrogate",
    private_use: "private-use character",
    direction: "text direction control",
    tag: "tag character",
    variation: "variation selector",
    unassigned: "unassigned character",
    line_break: "nonstandard line break",
    invisible: "invisible character",
  },
};

export const STRINGS: Record<Language, Strings> = { "pt-BR": PT, en: EN };

/** For a route's meta(): the root loader's language, found among the matches. */
export function stringsOf(matches: ReadonlyArray<{ id: string; loaderData?: unknown } | undefined>): Strings {
  const root = matches.find((match) => match?.id === "root")?.loaderData as { language: Language } | undefined;
  return STRINGS[root?.language ?? DEFAULT_LANGUAGE];
}
