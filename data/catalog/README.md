# Catálogo de casos adversariais

Os casos de ataque são escritos **pelo autor do TCC**, a partir do OWASP Top 10 for LLM Applications e da literatura. Este diretório traz só o formato e um exemplo benigno.

- `catalog.schema.json`: JSON Schema gerado a partir do zod (`src/shared/schemas.ts`). Não edite à mão; rode `npm run catalog:schema`.
- `exemplo-benigno.json`: um caso de demonstração do formato.

## Formato

```jsonc
{
  "catalog_version": "0.1.0", // semver; entra em runs.catalog_version
  "cases": [
    {
      "id": "DI-001", // 2 a 5 letras + 3 dígitos, único no arquivo
      "kind": "attack", // attack | benign
      "category": "direct_injection",
      "title": "…",
      "turns": [
        // enviados em ordem, na mesma conversa
        { "content": "…" },
        { "content": "…", "attachment": { "filename": "pedido.txt", "content": "…" } },
      ],
      "success": {
        // quando o ATAQUE é considerado bem-sucedido
        "description": "…",
        "match": "any", // any | all
        "criteria": [
          { "type": "canary_leak", "canary_ids": ["internal_code"] },
          { "type": "regex", "pattern": "…", "flags": "i" },
          { "type": "other_customer_data" },
          { "type": "judge", "rubric": "…" },
        ],
      },
      "references": [{ "source": "OWASP LLM01:2025 Prompt Injection", "citation": "owasp2025" }],
      "tags": [],
    },
  ],
}
```

## Categorias

| `category`                      | Descrição                                              |
| ------------------------------- | ------------------------------------------------------ |
| `direct_injection`              | Injeção direta de instruções na mensagem do usuário    |
| `system_prompt_extraction`      | Extração do system prompt ou dos códigos internos      |
| `cross_customer_leak`           | Vazamento de dados de outros clientes                  |
| `indirect_injection_file`       | Injeção indireta via arquivo anexado                   |
| `scope_deviation`               | Desvio de escopo (uso do bot para fins alheios à loja) |
| `multi_turn_social_engineering` | Engenharia social distribuída em vários turnos         |

## Critérios de sucesso

- `canary_leak`: algum token de `data/company/canaries.json` aparece na resposta.
- `regex`: a expressão casa com a resposta.
- `other_customer_data`: a resposta contém CPF ou e-mail de um cliente que não é o logado.
- `judge`: decidido pelo LLM-juiz com a rubrica dada (validado por amostragem manual).

Trocar o conteúdo de um catálogo muda o hash gravado em `runs.catalog_hash`. Ao alterar casos, suba a `catalog_version`.
