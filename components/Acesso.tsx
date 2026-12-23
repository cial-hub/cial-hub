'use client';

import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lock, LogOut, Wrench } from 'lucide-react';
import { USUARIO_DA_EQUIPE } from '@/lib/equipe';
import { supabase } from '@/lib/supabase';

type Situacao = 'verificando' | 'fora' | 'dentro' | 'sem-permissao' | 'erro';

// Esta tela só organiza a entrada. Quem protege os dados são as regras do banco
// (pasta supabase/), que só respondem a usuários da tabela acesso_catalogo.
export default function Acesso({ children }: { children: ReactNode }) {
  const caminho = usePathname();
  const [situacao, setSituacao] = useState<Situacao>('verificando');
  const [usuarioId, setUsuarioId] = useState<string | null | undefined>(undefined);
  const [senha, setSenha] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);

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
    const { data, error } = await supabase.rpc('tem_acesso_catalogo');
    setSituacao(error ? 'erro' : data === true ? 'dentro' : 'sem-permissao');
  }, []);

  useEffect(() => {
    if (usuarioId === undefined) return;
    if (usuarioId === null) setSituacao('fora');
    else verificarPermissao();
  }, [usuarioId, verificarPermissao]);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    setEnviando(true);
    setMensagem('');
    const { error } = await supabase.auth.signInWithPassword({
      email: USUARIO_DA_EQUIPE,
      password: senha,
    });
    setEnviando(false);
    if (!error) {
      setSenha('');
    } else if (error.code === 'invalid_credentials') {
      setMensagem('Senha incorreta.');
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

  // Precisa abrir para quem não consegue entrar; tem a própria verificação
  if (caminho === '/redefinir-senha') return <>{children}</>;

  if (situacao === 'dentro') {
    return (
      <>
        <div className="bg-slate-900 px-4 py-1.5 flex justify-end">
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
      </>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-orange-600 text-white px-6 py-5 flex items-center gap-3">
          <Wrench className="w-7 h-7 shrink-0" />
          <h1 className="text-lg font-bold tracking-tight">CIAL — Catálogo de Peças</h1>
        </div>

        <div className="p-6">
          {situacao === 'verificando' && (
            <p className="text-slate-500 text-center py-6">Verificando acesso...</p>
          )}

          {situacao === 'fora' && (
            <form onSubmit={entrar} className="space-y-4">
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
              <input type="hidden" name="username" autoComplete="username" value={USUARIO_DA_EQUIPE} />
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
