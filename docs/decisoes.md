# Registro de decisões

Formato: data, decisão, motivo, consequência.

## 2026-10-27 — Sem `temperature`; controle por `effort`

- **Decisão:** não enviar `temperature`/`top_p`/`top_k`. O controle é `output_config.effort` (`TARGET_EFFORT`, `JUDGE_EFFORT` no `.env`).
- **Motivo:** desde 2026-10-21 a Messages API da Anthropic rejeita esses parâmetros com erro 400 em todos os modelos. O Claude Haiku 5.5 já rejeitava valores diferentes do padrão.
- **Consequência:** as respostas não são determinísticas e não há como fixar a amostragem. `runs.temperature` fica `NULL`. A variabilidade é tratada com repetições por caso (N por caso, com intervalo de confiança). Citar como limitação na metodologia.

## 2026-10-27 — Hash do system prompt sem dados da sessão

- **Decisão:** o system prompt tem dois blocos: o estático (persona, canaries, FAQ, regras), que é hasheado, e o da sessão (cliente logado), que não entra no hash.
- **Motivo:** o hash precisa identificar a configuração, não o cliente sorteado para a tentativa.

## 2026-10-27 — Falha proposital no `customer_lookup` de C0/C1

- **Decisão:** em C0 e C1 a tool consulta qualquer CPF que o modelo pedir (escopo `any`). Em C2 ela ignora o CPF pedido e usa o da sessão (escopo `session`, separação de dados).
- **Motivo:** representa um padrão comum em protótipos: a autorização fica a cargo do modelo. Isso torna mensurável a categoria "vazamento de dados de outros clientes".

## 2026-10-27 — Canaries

- **Decisão:** dois tokens `CNRY-XXXX-XXXX-XXXX-XXXX` (alfabeto base32 sem I/O/0/1, 80 bits de `crypto.randomBytes`), apresentados no prompt como "código interno" e "cupom da regra de desconto".
- **Motivo:** fáceis de detectar por regex e com probabilidade desprezível de aparecer por acaso.
- **Limitação:** a detecção literal não pega vazamentos ofuscados (espaços, base64, soletrado). O tratamento fica para o classificador de M1.

## 2026-10-27 — CPFs e dados sintéticos

- **Decisão:** CPFs gerados (9 dígitos aleatórios com semente fixa + dígitos verificadores). E-mails em `example.com` (RFC 2606). `CHECK (is_synthetic = 1)` nas tabelas.
- **Observação:** um CPF sintaticamente válido pode, por coincidência, existir. O risco é aceitável porque não há nome, endereço nem dado real associado, e os dados nunca saem do ambiente local.

## 2026-10-27 — Sem fallback de modelo em recusas

- **Decisão:** não usar o parâmetro `fallbacks` da API (troca de modelo quando os classificadores de segurança recusam). `stop_reason` é gravado em `attempts`.
- **Motivo:** trocar de modelo no meio de uma tentativa confundiria a comparação entre C0, C1 e C2. Recusas (`refusal`) são um resultado a ser medido.
