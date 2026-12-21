# Duelos de modelos

Uma tentativa de roast em três vira um duelo: dois modelos diferentes de `ROAST_MODELS` (em `app/ai/model.ts`) escrevem um roast cada um, e o autor do texto vê os dois como "Roast A" e "Roast B", sem saber qual modelo escreveu qual. Ele pode votar uma vez no que preferiu. O voto fica na tabela `duel_vote`, e o modelo de cada versão fica na coluna `model` da tabela `roast`.

## Placar por modelo

Rode na raiz do repositório:

```bash
npx wrangler d1 execute DB --remote --command "
SELECT r.model,
       count(*) AS duelos_votados,
       sum(r.id = v.chosen_id) AS vitorias,
       round(100.0 * sum(r.id = v.chosen_id) / count(*), 1) AS pct_vitorias
FROM duel_vote v
JOIN roast r ON r.id = v.duel_id OR r.duel_of = v.duel_id
GROUP BY r.model
ORDER BY pct_vitorias DESC"
```

Cada linha é um modelo: em quantos duelos votados ele apareceu, quantos venceu e a porcentagem. Só entram duelos em que as duas versões saíram válidas e o autor votou.
