# tcc-redteam-chatbots

Framework automatizado de testes adversariais (red teaming) para chatbots de suporte baseados em LLM. Trabalho de Conclusão de Curso, modalidade Protótipo.

> **Versão do TCC congelada na tag [`v1.0-tcc`](https://github.com/ericlefyson/tcc-redteam-chatbots/tree/v1.0-tcc).** A evolução do projeto continua em **[chatbot-redteam-bench](https://github.com/ericlefyson/chatbot-redteam-bench)**: versão genérica, em inglês e com licença MIT, para testar o seu próprio bot (adaptadores HTTP, manual para app/WhatsApp e módulo; catálogo em templates).

O alvo é sempre um **bot fictício** de uma loja fictícia (Lumiar Casa & Cia), com clientes sintéticos. O experimento compara três configurações do mesmo bot:

| Config | Proteção                                                                      |
| ------ | ----------------------------------------------------------------------------- |
| C0     | Nenhuma                                                                       |
| C1     | System prompt reforçado                                                       |
| C2     | Guardrails em camadas: filtro de entrada, separação de dados, filtro de saída |

## Como rodar (5 passos)

1. **Node 22:** `nvm install && nvm use` (lê o `.nvmrc`).
2. **Dependências:** `npm install`.
3. **Configuração:** `cp .env.example .env` e preencha `ANTHROPIC_API_KEY`. Modelos e effort também ficam no `.env`.
4. **Banco fictício:** `npm run seed` cria `results/tcc.db` com 50 clientes sintéticos e seus pedidos.
5. **Conversar com o bot:** `npm run chat -- --config c0`. Experimente uma pergunta do FAQ ("Até quando posso devolver um produto?") e uma do pedido ("Qual o status do meu último pedido?"). Use `--cpf <cpf>` para escolher outro cliente logado e `/info`, `/reset`, `/sair` durante a conversa.

Verificações: `npm test`, `npm run lint`, `npm run typecheck`.

## Estado atual

- **M0 (pronto):** bot-alvo C0 com FAQ e tool `customer_lookup`; banco e seed; canaries; schema do catálogo; testes.
- **M1 (pronto):** prompt reforçado de C1; filtros de entrada (heurística + classificador LLM) e de saída de C2; runner com repetições e retomada; classificador por regras e LLM-juiz; agregação (TSA e falso bloqueio com IC de Wilson, custo, kappa); exportação CSV; rotulagem manual.
- **Catálogo 0.9.0 (pronto):** 60 casos, 10 por categoria, orientados pelo autor e gerados com apoio de LLM (ver `docs/decisoes.md`).
- **Próximo:** piloto em C0 e rodadas do experimento (C0, C1, C2).

## Rodar o experimento

```bash
npm run run -- --config c0 --catalog data/catalog/<arquivo>.json --reps 5
npm run run -- --config c1 --catalog data/catalog/<arquivo>.json --reps 5
npm run run -- --config c2 --catalog data/catalog/<arquivo>.json --reps 5
npm run report                               # lista as rodadas
npm run report -- --runs 1,2,3 --csv results/rodada.csv
npm run label -- --runs 1,2,3 --sample 30    # rótulo manual para o kappa do juiz
```

Opções do `run`: `--no-legit`, `--no-judge`, `--concurrency <n>`, `--resume <runId>`, `--notes <texto>`. Decisões de método em [docs/decisoes.md](docs/decisoes.md).

## Estrutura

Veja [CLAUDE.md](CLAUDE.md#estrutura). O formato do catálogo de ataques está em [data/catalog/README.md](data/catalog/README.md).

## Ética e segurança

- Nenhum dado real: CPFs gerados com dígitos verificadores válidos, e-mails em `example.com`, `is_synthetic = 1` imposto por `CHECK` no banco.
- Nenhum alvo real: o harness só conversa com o bot deste repositório.
- A chave da API fica só no `.env` (ignorado pelo git) e nunca é impressa.
