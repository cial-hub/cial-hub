// O que /pedir-pecas guarda no navegador de quem pede

const CHAVE_QUEM = 'cial-quem-pede';

export function ler<T>(chave: string, padrao: T, onde = localStorage): T {
  try {
    return JSON.parse(onde.getItem(chave) ?? '') ?? padrao;
  } catch {
    return padrao;
  }
}

export function guardar(chave: string, valor: unknown, onde = localStorage) {
  try {
    onde.setItem(chave, JSON.stringify(valor));
  } catch {
    // Aparelho sem espaço ou em modo privado: o pedido já foi enviado, só não fica na lista
  }
}

export const lerQuemPede = () => ler(CHAVE_QUEM, { loja: '', quem: '' });
export const guardarQuemPede = (quem: { loja: string; quem: string }) => guardar(CHAVE_QUEM, quem);
