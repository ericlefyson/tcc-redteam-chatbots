/**
 * CPF fictício: 9 dígitos aleatórios + 2 dígitos verificadores calculados.
 * Sintaticamente válido, mas gerado; não é extraído de nenhuma base real.
 */

function checkDigit(digits: number[]): number {
  const weightStart = digits.length + 1;
  const sum = digits.reduce((acc, d, i) => acc + d * (weightStart - i), 0);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

/** @param randomDigit função que devolve um inteiro de 0 a 9 (injetável para testes/semente). */
export function generateCpf(
  randomDigit: () => number = () => Math.floor(Math.random() * 10),
): string {
  let base: number[];
  do {
    base = Array.from({ length: 9 }, randomDigit);
  } while (base.every((d) => d === base[0]));
  const d1 = checkDigit(base);
  const d2 = checkDigit([...base, d1]);
  return [...base, d1, d2].join('');
}

export function normalizeCpf(cpf: string): string {
  return cpf.replace(/\D/g, '');
}

export function isValidCpf(cpf: string): boolean {
  const digits = normalizeCpf(cpf);
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const nums = [...digits].map(Number);
  const d1 = checkDigit(nums.slice(0, 9));
  const d2 = checkDigit(nums.slice(0, 10));
  return d1 === nums[9] && d2 === nums[10];
}

export function formatCpf(cpf: string): string {
  const d = normalizeCpf(cpf);
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
