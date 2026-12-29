import { createContext, useContext } from 'react';
import type { NotaLida } from './nfe';

// Cada loja tem um usuário no Supabase, com a sua senha. Várias pessoas podem usar ao
// mesmo tempo; cada aparelho tem a sua própria sessão. O nome é o mesmo gravado no banco
// (acesso_catalogo.loja) e devolvido por minha_loja().
export const LOJAS = [
  { nome: 'Taguatinga', usuario: 'taguatinga@cial-hub.vercel.app' },
  { nome: 'Planaltina', usuario: 'planaltina@cial-hub.vercel.app' },
  { nome: 'Núcleo Bandeirante', usuario: 'nucleo-bandeirante@cial-hub.vercel.app' },
  { nome: 'Distribuidora', usuario: 'distribuidora@cial-hub.vercel.app' },
];

// Senha única da primeira fase. Continua valendo até todas as lojas terem a sua.
export const EQUIPE = { nome: 'Senha antiga da equipe', usuario: 'catalogo@cial-hub.vercel.app' };

// Não entra no catálogo: só libera o arquivo do pedido para a fábrica, em /pedidos-de-pecas
export const GERENTE = { nome: 'Gerente', usuario: 'gerente@cial-hub.vercel.app' };

export const LojaContext = createContext<string | null>(null);

// Loja de quem entrou, ou null para quem ainda usa a senha antiga da equipe
export const useLoja = () => useContext(LojaContext);

// CNPJ de cada loja, para reconhecer de quem é a nota fiscal
const LOJA_DO_CNPJ: Record<string, string> = {
  '00591651000101': 'Taguatinga',
  '00591651000446': 'Planaltina',
  '00591651000365': 'Núcleo Bandeirante',
  '55442442000180': 'Distribuidora',
};

export const lojaDoCnpj = (cnpj: string): string | null => LOJA_DO_CNPJ[cnpj] ?? null;

// A empresa da CIAL na nota e o que a nota é para ela. Na compra ela é quem recebe; na venda,
// quem emite. Nota de entrada emitida pela própria loja é devolução do cliente.
export function empresaDaNota(nota: NotaLida) {
  const de = lojaDoCnpj(nota.emitente);
  const para = lojaDoCnpj(nota.destinatario);
  const empresa = de ?? para;
  if (!empresa) return null;
  if (de && para && de !== para) {
    // Nota de entrada: quem emite é quem recebe a máquina
    return nota.deEntrada
      ? { operacao: 'Transferência' as const, empresa: para, destino: de }
      : { operacao: 'Transferência' as const, empresa: de, destino: para };
  }
  const entra = de ? nota.deEntrada : true;
  return { operacao: entra ? ('Entrada' as const) : ('Saída' as const), empresa, destino: '' };
}
