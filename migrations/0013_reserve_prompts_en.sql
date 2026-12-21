-- The English reserve bank, written for English rather than translated from 0003. Used only
-- when no generated English prompt is queued.
INSERT INTO `prompt` (`language`, `theme`, `checks`, `free_constraints`, `source`, `status`, `created_at`) VALUES
(
  'en',
  'The house next door has been empty for a year. Tonight, someone is mowing its lawn in the dark.',
  '[{"kind":"word_range","min":150,"max":250},{"kind":"forbidden_words","words":["ghost","strange","suddenly"]},{"kind":"last_sentence_max_words","max":6}]',
  '["Second person (\"you\") and present tense from start to finish.","Whoever is mowing never speaks and never turns around.","Include one sound that is not the mower."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'en',
  'At a yard sale, you find a box with your own name on it, in handwriting you do not know.',
  '[{"kind":"word_range","min":150,"max":300},{"kind":"first_sentence_is_question"},{"kind":"forbidden_words","words":["mystery","secret"]},{"kind":"title_max_words","max":4}]',
  '["First person, past tense.","The box is never opened, and the reader can tell why without being told.","Someone haggles over a price."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'en',
  'A small-town diner closes for good tonight, and the last customer orders everything on the menu.',
  '[{"kind":"word_range","min":200,"max":350},{"kind":"required_words","words":["receipt","thumb","Tuesday"]},{"kind":"paragraph_count","min":4,"max":4},{"kind":"last_sentence_is_question"}]',
  '["Third person, staying with the point of view of whoever is cooking.","No one says they are sad, and no one says goodbye.","One dish is described only by its smell."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'en',
  'An elevator stops between floors with two people inside, and only one of them is in a hurry.',
  '[{"kind":"word_range","min":100,"max":250},{"kind":"forbidden_words","words":["stuck","elevator","wait"]},{"kind":"paragraph_count","min":6},{"kind":"last_sentence_max_words","max":5}]',
  '["Told almost entirely in dialogue, with at most three sentences of narration.","One of them is lying, and the reader can tell.","Neither of them gives a name."]',
  'reserve', 'queued', unixepoch() * 1000
),
(
  'en',
  'The lost-and-found office gets an object that nobody could possibly have lost.',
  '[{"kind":"word_range","min":150,"max":300},{"kind":"required_words","words":["umbrella","shelf"]},{"kind":"title_max_words","max":5}]',
  '["Written as an official log, with a time at the start of each entry.","Whoever keeps the log slowly stops sounding official.","The log never explains how the object got there."]',
  'reserve', 'queued', unixepoch() * 1000
);
