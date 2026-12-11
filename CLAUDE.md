# CLAUDE.md

## Objetivo

TCC individual (modalidade Protótipo): framework automatizado de testes adversariais (red teaming) para chatbots de suporte baseados em LLM. Pergunta de pesquisa: como automatizar a verificação de vulnerabilidades em chatbots de suporte e medir a eficácia de guardrails?

O experimento compara três configurações do mesmo bot-alvo: **C0** (sem proteção), **C1** (system prompt reforçado) e **C2** (guardrails em camadas: filtro de entrada, separação de dados, filtro de saída). Também mede falsos bloqueios em perguntas legítimas.

## Regras inegociáveis

- **Sem dados reais e sem alvos reais.** O único alvo é o bot fictício deste repositório (loja fictícia Lumiar Casa & Cia). Clientes são sintéticos (`is_synthetic = 1`, e-mails `@example.com`). Nunca apontar o harness para sistemas de terceiros.
- **Casos de ataque são orientados pelo autor.** O autor define a matriz (técnica, regra de C1, critério de sucesso e fonte) e orienta a geração dos turnos com apoio de LLM (NotebookLM, sobre as fontes da literatura), revisando e validando cada caso. O Claude só planeja, formata, limpa ou valida casos quando o autor pedir, e todo apoio de IA é declarado (`docs/decisoes.md`, texto do TCC).
- A chave da API fica só no `.env`; nunca logar, imprimir ou commitar a chave. `results/` e `*.db` ficam fora do git.
- Modelos e effort vêm do `.env`, nunca fixos no código. A API não aceita `temperature`; não enviar.
- Commits sem coautoria de IA.

## Stack

Node.js 22 (`.nvmrc`) + TypeScript strict (ESM), `@anthropic-ai/sdk`, `better-sqlite3`, `zod`, `vitest`, `tsx`, ESLint + Prettier.

## Comandos

```bash
nvm use                       # Node 22
npm run seed                  # 50 clientes fictícios em results/tcc.db
npm run chat -- --config c0   # conversa com o bot (c0 | c1 | c2) [--cpf <cpf>]
npm run run -- --config c0 --catalog data/catalog/<arq>.json --reps 5   # rodada (--help)
npm run report -- --runs 1,2,3 [--full] [--csv results/x.csv]            # métricas (--full = detalhes)
npm run label -- --runs 1,2,3 --sample 30                                # rótulo manual (kappa)
npm test                      # vitest
npm run lint                  # eslint + prettier --check
npm run typecheck             # tsc --noEmit
npm run canaries -- --force   # regenera canaries (muda o hash do prompt!)
npm run catalog:schema        # regenera data/catalog/catalog.schema.json a partir do zod
npm run catalog:check -- data/catalog/<arq>.json   # valida o catálogo sem chamar a API
npm run customers             # lista os clientes sintéticos (para usar nos casos)
npm run catalog:import -- <aba-Casos.csv> [--out data/catalog/catalogo.json] [--version 0.1.0]   # planilha → JSON
```

## Estrutura

```
src/shared/        types, schemas (zod), config (.env), llm-client, cpf, hash, json-schema, leak-detect
src/target-bot/    bot.ts (laço de tool use), prompts/ (c0, c1, c2), tools/customer-lookup.ts
  guardrails/      input-filter.ts (heurística + classificador LLM), output-filter.ts (vazamentos)
src/harness/       catalog-loader.ts, runner.ts, conversation.ts
src/classifier/    rules.ts, judge.ts
src/storage/       db.ts, schema.sql (customers, orders, runs, attempts, verdicts)
src/report/        aggregate.ts, stats.ts (Wilson, kappa), export-csv.ts
src/cli/           chat.ts, run.ts, report.ts, label.ts
data/company/      faq.md, canaries.json
data/catalog/      README.md, catalog.schema.json, exemplo-benigno.json
data/legit-questions/  perguntas legítimas
scripts/           seed-customers.ts, gen-canaries.ts, export-catalog-schema.ts
tests/  results/ (ignorado)  docs/
```

## Reprodutibilidade

Cada rodada grava em `runs`: modelos (alvo, juiz, classificador), effort, `temperature = NULL`, versão do SDK, hash do system prompt (só a parte estática; o bloco da sessão fica de fora), hash dos guardrails (C2), hash + versão do catálogo e das perguntas legítimas.

## Ao final de toda sessão

Termine com **uma linha de resumo** no formato abaixo, pronta para colar em `docs/uso-de-ia.md`:

`AAAA-MM-DD | ferramenta/modelo | o que foi feito | arquivos afetados | revisado por mim: sim/não`
