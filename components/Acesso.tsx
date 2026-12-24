'use client';

import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Lock, LogOut, Wrench } from 'lucide-react';
import { EQUIPE, LOJAS, LojaContext, TESTE_PEDIDOS } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import Logo from '@/components/Logo';

// Abrem sem a senha da loja; cada uma tem a própria proteção no banco
const CAMINHOS_SEM_SENHA = ['/pedido', '/solicitar-orcamento', '/redefinir-senha'];

const CHAVE_LOJA = 'cial-loja';
const USUARIOS = [...LOJAS, EQUIPE, ...TESTE_PEDIDOS];
const PEDIDOS = '/pedidos-das-filiais';

type Situacao = 'verificando' | 'fora' | 'dentro' | 'so-pedidos' | 'sem-permissao' | 'erro';

// Esta tela só organiza a entrada. Quem protege os dados são as regras do banco
// (pasta supabase/), que só respondem a usuários da tabela acesso_catalogo.
export default function Acesso({ children }: { children: ReactNode }) {
  const caminho = usePathname();
  const router = useRouter();
  const [situacao, setSituacao] = useState<Situacao>('verificando');
  const [usuarioId, setUsuarioId] = useState<string | null | undefined>(undefined);
  const [loja, setLoja] = useState<string | null>(null);
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);

  // Cada aparelho costuma ficar numa loja só
  useEffect(() => {
    const guardado = localStorage.getItem(CHAVE_LOJA);
    if (guardado && USUARIOS.some((l) => l.usuario === guardado)) setUsuario(guardado);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setSituacao('erro');
      return;
    }
    // Avisa na abertura, ao entrar, ao sair e quando o acesso vence. Não chamar o
    // banco aqui dentro: o supabase-js trava se for usado durante este aviso.
    const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      setUsuarioId(sessao?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const verificarPermissao = useCallback(async () => {
    if (!supabase) return;
    setSituacao('verificando');
    const [acesso, minhaLoja] = await Promise.all([
      supabase.rpc('tem_acesso_catalogo'),
      supabase.rpc('minha_loja'),
    ]);
    if (acesso.error || minhaLoja.error) return setSituacao('erro');
    if (acesso.data === true) {
      setLoja(minhaLoja.data ?? null);
      return setSituacao('dentro');
    }
    const pedidos = await supabase.rpc('loja_do_pedido');
    if (pedidos.error) return setSituacao('erro');
    setLoja(pedidos.data ?? null);
    setSituacao(pedidos.data ? 'so-pedidos' : 'sem-permissao');
  }, []);

  useEffect(() => {
    if (usuarioId === undefined) return;
    if (usuarioId === null) setSituacao('fora');
    else verificarPermissao();
  }, [usuarioId, verificarPermissao]);

  // Login do teste só tem a parte dos pedidos: qualquer outro endereço leva para ela
  const foraDosPedidos = situacao === 'so-pedidos' && !caminho.startsWith(PEDIDOS);
  useEffect(() => {
    if (foraDosPedidos) router.replace(PEDIDOS);
  }, [foraDosPedidos, router]);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    setEnviando(true);
    setMensagem('');
    const { error } = await supabase.auth.signInWithPassword({
      email: usuario,
      password: senha,
    });
    setEnviando(false);
    if (!error) {
      localStorage.setItem(CHAVE_LOJA, usuario);
      setSenha('');
    } else if (error.code === 'invalid_credentials') {
      setMensagem('Senha incorreta. Confira também a loja escolhida.');
    } else if (error.status === 429) {
      setMensagem('Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    } else {
      setMensagem('Não foi possível entrar agora. Confira a internet e tente de novo.');
    }
  }

  async function sair() {
    // 'local': sai só neste aparelho, sem derrubar os outros
    await supabase?.auth.signOut({ scope: 'local' });
  }

  if (CAMINHOS_SEM_SENHA.includes(caminho)) return <>{children}</>;

  if (situacao === 'dentro' || (situacao === 'so-pedidos' && !foraDosPedidos)) {
    return (
      <LojaContext.Provider value={loja}>
        <div className="bg-slate-900 px-4 py-1.5 flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{loja ? `Loja: ${loja}` : 'Senha antiga da equipe'}</span>
          <button
            type="button"
            onClick={sair}
            className="inline-flex items-center gap-1.5 text-slate-200 hover:text-white text-xs font-semibold py-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>
        {children}
      </LojaContext.Provider>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-orange-600 text-white px-6 py-5 flex items-center gap-3">
          <Logo />
          <h1 className="text-lg font-bold tracking-tight">Catálogo de Peças</h1>
        </div>

        <div className="p-6">
          {(situacao === 'verificando' || foraDosPedidos) && (
            <p className="text-slate-500 text-center py-6">Verificando acesso...</p>
          )}

          {situacao === 'fora' && (
            <form onSubmit={entrar} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Loja
                <select
                  required
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  className="mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="">Escolha a sua loja</option>
                  {USUARIOS.map((l) => (
                    <option key={l.usuario} value={l.usuario}>
                      {l.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Senha
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className="mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </label>
              {mensagem && (
                <p role="alert" className="text-sm text-red-700">
                  {mensagem}
                </p>
              )}
              <button
                type="submit"
                disabled={enviando}
                className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold px-4 py-2.5 rounded-lg transition"
              >
                <Lock className="w-4 h-4" />
                {enviando ? 'Entrando...' : 'Entrar'}
              </button>
              <Link
                href="/redefinir-senha"
                className="block text-center text-sm font-medium text-slate-600 hover:text-orange-700"
              >
                Redefinir senha
              </Link>
              <input type="hidden" name="username" autoComplete="username" value={usuario} />
            </form>
          )}

          {(situacao === 'sem-permissao' || situacao === 'erro') && (
            <div className="space-y-4 text-center">
              <p role="alert" className="text-slate-700">
                {situacao === 'erro'
                  ? 'Não foi possível verificar o acesso. Confira a internet e tente de novo.'
                  : 'O acesso ainda não foi liberado para o catálogo.'}
              </p>
              <button
                type="button"
                onClick={verificarPermissao}
                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-semibold px-4 py-2.5 rounded-lg transition"
              >
                Tentar de novo
              </button>
              <button
                type="button"
                onClick={sair}
                className="text-sm font-medium text-slate-600 hover:text-orange-700"
              >
                Voltar para a senha
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
