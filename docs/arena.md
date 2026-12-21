# Duelos de modelos

Uma tentativa de roast em três vira um duelo: dois modelos diferentes de `ROAST_MODELS` (em `app/ai/model.ts`) escrevem um roast cada um, e o autor do texto vê os dois como "Roast A" e "Roast B", sem saber qual modelo escreveu qual. Se a Anthropic recusar a chamada do Sonnet (por exemplo, sem crédito), um modelo aberto que não está no duelo escreve no lugar dele, e o voto conta para esse modelo. O autor pode votar uma vez no que preferiu. O voto fica na tabela `duel_vote`, e o modelo de cada versão fica na coluna `model` da tabela `roast`.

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

## "Este roast não ajudou"

Embaixo de cada roast pronto, roast avulso ou lado de um duelo, o autor do texto pode dizer que o roast não ajudou e explicar por quê, uma vez por roast. O motivo fica na tabela `roast_feedback`, ligado ao roast e, por ele, ao modelo. O motivo é texto do usuário: só o dono do app o lê, por esta consulta, e ele nunca vai para um modelo.

Contagem por modelo, com os cinco motivos mais recentes de cada um:

```bash
npx wrangler d1 execute DB --remote --command "
SELECT r.model,
       (SELECT count(*) FROM roast_feedback f2 JOIN roast r2 ON r2.id = f2.roast_id
        WHERE r2.model = r.model) AS nao_ajudou,
       datetime(f.created_at / 1000, 'unixepoch') AS quando,
       f.reason AS motivo
FROM roast_feedback f JOIN roast r ON r.id = f.roast_id
WHERE f.roast_id IN (SELECT f3.roast_id FROM roast_feedback f3 JOIN roast r3 ON r3.id = f3.roast_id
                     WHERE r3.model = r.model ORDER BY f3.created_at DESC LIMIT 5)
ORDER BY nao_ajudou DESC, r.model, f.created_at DESC"
```

Para comparar com o uso, divida `nao_ajudou` pelos roasts prontos do modelo: `SELECT model, count(*) FROM roast WHERE status = 'done' GROUP BY model`.
