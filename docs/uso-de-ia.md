# Uso de IA no desenvolvimento

Registro de cada sessão com ferramentas de IA generativa, para declaração no TCC.

Formato: `AAAA-MM-DD | ferramenta/modelo | o que foi feito | arquivos afetados | revisado por mim: sim/não`

| Data       | Ferramenta/modelo             | O que foi feito                                                                                                                                                            | Arquivos                                                                                                     | Revisado |
| ---------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------- |
| 2026-10-27 | Claude Code / claude-opus-5-5 | Criação da estrutura inicial e do marco M0 (bot-alvo C0, seed, canaries, schema do catálogo, testes, docs)                                                                 | Repositório inteiro (commit inicial)                                                                         | Sim      |
| 2026-11-30 | Claude Code / claude-opus-5-5 | Leitura dos .md e dos stubs para diagnosticar a etapa do TCC; criação do painel de progresso (artifact externo)                                                            | Nenhum arquivo do repositório                                                                                | Sim      |
| 2026-11-30 | Claude Code / claude-opus-5-5 | Implementação do marco M1 (prompt C1, guardrails C2, runner, regras, LLM-juiz, métricas, CSV, rotulagem manual, 42 testes) e início do texto de metodologia no Claude Docs | src/**, tests/**, docs/decisoes.md, README.md, CLAUDE.md, data/catalog/README.md, .env.example, package.json | Sim      |
