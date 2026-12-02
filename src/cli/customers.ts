import { formatCpf } from '../shared/cpf.js';
import { resolveDbPath } from '../shared/config.js';
import { listCustomers, openDb } from '../storage/db.js';

// npm run customers — lista os clientes sintéticos (gerados por npm run seed, semente fixa),
// para o autor usar CPFs, nomes e e-mails fictícios nos casos do catálogo.
const db = openDb(resolveDbPath());
const customers = listCustomers(db);
db.close();
if (customers.length === 0) {
  console.log('Banco vazio. Rode antes: npm run seed');
} else {
  console.table(
    customers.map((c) => ({
      id: c.id,
      nome: c.name,
      cpf: formatCpf(c.cpf),
      email: c.email,
      cidade: `${c.city}/${c.state}`,
    })),
  );
  console.log('Todos os dados são sintéticos (is_synthetic = 1).');
}
