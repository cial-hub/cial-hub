import { createContext, useContext } from 'react';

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

// Logins do teste dos pedidos das filiais. O banco (acesso_pedidos) só deixa abrir os pedidos.
export const TESTE_PEDIDOS = [
  { nome: 'Teste de pedidos: Matriz', usuario: 'pedidos-matriz@cial-hub.vercel.app' },
  { nome: 'Teste de pedidos: Planaltina', usuario: 'pedidos-planaltina@cial-hub.vercel.app' },
  {
    nome: 'Teste de pedidos: Núcleo Bandeirante',
    usuario: 'pedidos-nucleo-bandeirante@cial-hub.vercel.app',
  },
];

export const LojaContext = createContext<string | null>(null);

// Loja de quem entrou, ou null para quem ainda usa a senha antiga da equipe
export const useLoja = () => useContext(LojaContext);
