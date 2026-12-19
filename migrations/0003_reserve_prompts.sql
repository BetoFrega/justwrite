-- Hand-checked reserve bank, adapted from the generation bake-off. Used only when no
-- generated prompt is queued, so users never wait for a generation round.
INSERT INTO `prompt` (`theme`, `checks`, `free_constraints`, `source`, `status`, `created_at`) VALUES
(
  'Uma pessoa encontra, no bolso de um casaco que não usa há anos, um objeto que não reconhece.',
  '[{"kind":"word_range","min":150,"max":250},{"kind":"forbidden_words","words":["lembrança","memória"]},{"kind":"last_sentence_max_words","max":5}]',
  '["Narrado em segunda pessoa (\"você\").","O objeto nunca pode ser nomeado diretamente.","Deve haver exatamente um diálogo, de no máximo duas falas."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'Na fila da lotérica, a pessoa da sua frente pede para você guardar a vez dela por cinco minutos e sai. A fila anda, e ela não volta.',
  '[{"kind":"word_range","min":200,"max":350},{"kind":"first_sentence_is_question"},{"kind":"forbidden_words","words":["lugar"]},{"kind":"required_words","words":["senha","guarda-chuva","troco"]},{"kind":"paragraph_count","min":5,"max":5},{"kind":"title_max_words","max":4}]',
  '["Primeira pessoa e tempo presente do começo ao fim.","O texto não pode dizer por que a pessoa não voltou: o motivo fica só nas pistas.","A última frase deve conter um número."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'Todo dia, o cachorro de uma família volta do passeio trazendo na boca um objeto diferente, e ninguém sabe de onde ele tira essas coisas.',
  '[{"kind":"word_range","min":150,"max":300},{"kind":"paragraph_count","min":4},{"kind":"forbidden_words","words":["cachorro","cão"]},{"kind":"last_sentence_is_question"},{"kind":"title_max_words","max":4}]',
  '["Primeira pessoa e presente do indicativo.","Registro por dias: cada parágrafo começa com um dia da semana seguido de ponto (\"Segunda.\").","\"Devolver\", em qualquer forma, deve aparecer exatamente uma vez.","O último objeto trazido deve ser algo que pertence ao próprio narrador."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'Ao folhear um livro comprado num sebo, alguém encontra entre as páginas uma lista de compras escrita à mão, com um item que não deveria estar ali.',
  '[{"kind":"word_range","min":150,"max":300},{"kind":"first_sentence_is_question"},{"kind":"forbidden_words","words":["livro","bilhete","papel"]},{"kind":"required_words","words":["domingo"]},{"kind":"last_sentence_max_words","max":5}]',
  '["Terceira pessoa e passado, exceto nas falas e na lista.","A lista aparece transcrita, com exatamente cinco itens, um por linha.","Um dos itens deve ser algo que não se compra em nenhuma loja.","O título deve ser exatamente um dos itens da lista.","Pelo menos uma fala com travessão."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'Dois estranhos dividem um guarda-chuva enquanto esperam um ônibus que nunca chega.',
  '[{"kind":"word_range","min":100,"max":250},{"kind":"required_words","words":["ferrugem"]},{"kind":"paragraph_count","min":3,"max":6},{"kind":"last_sentence_is_question"}]',
  '["Narrado em terceira pessoa.","Sem diálogo direto: o que os dois dizem aparece só em discurso indireto.","Um dos dois mente, e o leitor percebe sem que o texto diga."]',
  'reserve', 'queued', unixepoch() * 1000
);
