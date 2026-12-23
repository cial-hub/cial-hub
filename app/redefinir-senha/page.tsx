'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@supabase/supabase-js';
import { KeyRound } from 'lucide-react';
import { LOJAS } from '@/lib/lojas';

const MINIMO = 12;
const CAMPO =
  'mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 text-base focus:outline-none focus:ring-2 focus:ring-orange-500';

const MENSAGENS: Record<string, string> = {
  'nao-administrador': 'Este e-mail não tem permissão para trocar a senha das lojas.',
  'senha-curta': `A nova senha precisa ter pelo menos ${MINIMO} letras e números.`,
  'senha-fraca': 'Essa senha é fácil de adivinhar. Escolha outra.',
};

async function trocarSenha(
  email: string,
  senhaAdmin: string,
  loja: string,
  nova: string
): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  // Cliente à parte, sem guardar nada: não mexe na entrada da loja neste aparelho
  const temporario = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'cial-redefinir' },
  });
  const { data, error } = await temporario.auth.signInWithPassword({
    email: email.trim(),
    password: senhaAdmin,
  });
  if (error) {
    if (error.code === 'invalid_credentials') return 'Seu e-mail ou sua senha estão incorretos.';
    if (error.status === 429) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
    return 'Não foi possível trocar agora. Confira a internet e tente de novo.';
  }
  try {
    const resposta = await fetch(`${url}/functions/v1/trocar-senha-loja`, {
      method: 'POST',
      headers: {
        apikey: chave,
        Authorization: `Bearer ${data.session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ loja, senha: nova }),
    });
    if (resposta.ok) return '';
    const { resultado } = await resposta.json().catch(() => ({ resultado: '' }));
    return MENSAGENS[resultado] ?? 'Não foi possível trocar agora. Tente de novo em alguns minutos.';
  } catch {
    return 'Não foi possível trocar agora. Confira a internet e tente de novo.';
  } finally {
    await temporario.auth.signOut({ scope: 'local' });
  }
}

export default function RedefinirSenha() {
  const [email, setEmail] = useState('');
  const [senhaAdmin, setSenhaAdmin] = useState('');
  const [loja, setLoja] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    if (nova.length < MINIMO) return setMensagem(MENSAGENS['senha-curta']);
    if (nova !== repetida) return setMensagem('As duas senhas novas estão diferentes.');
    setEnviando(true);
    setMensagem('');
    const erro = await trocarSenha(email, senhaAdmin, loja, nova);
    setEnviando(false);
    setMensagem(erro);
    setPronto(!erro);
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-orange-600 text-white px-6 py-5 flex items-center gap-3">
          <KeyRound className="w-7 h-7 shrink-0" />
          <h1 className="text-lg font-bold tracking-tight">Redefinir senha da loja</h1>
        </div>

        <div className="p-6">
          {pronto ? (
            <div className="space-y-4">
              <p role="status" className="text-slate-700">
                Senha da loja {loja} gravada. Avise a loja: quem já estava usando vai precisar
                entrar de novo com a senha nova.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoja('');
                  setNova('');
                  setRepetida('');
                  setPronto(false);
                }}
                className="w-full border border-slate-300 hover:border-orange-400 text-slate-700 font-semibold px-4 py-2.5 rounded-lg transition"
              >
                Definir a senha de outra loja
              </button>
              <Link
                href="/"
                className="block w-full text-center bg-orange-600 hover:bg-orange-700 text-white font-semibold px-4 py-2.5 rounded-lg transition"
              >
                Ir para o catálogo
              </Link>
            </div>
          ) : (
            <form onSubmit={enviar} className="space-y-4">
              <p className="text-sm text-slate-600">
                Só quem administra o catálogo pode trocar. Se você esqueceu a senha da sua loja,
                fale com a administração.
              </p>
              <label className="block text-sm font-medium text-slate-700">
                Seu e-mail de administração
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={CAMPO}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Sua senha de administração
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={senhaAdmin}
                  onChange={(e) => setSenhaAdmin(e.target.value)}
                  className={CAMPO}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Loja
                <select
                  required
                  value={loja}
                  onChange={(e) => setLoja(e.target.value)}
                  className={`${CAMPO} bg-white`}
                >
                  <option value="">Escolha a loja</option>
                  {LOJAS.map((l) => (
                    <option key={l.nome}>{l.nome}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Nova senha da loja
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={nova}
                  onChange={(e) => setNova(e.target.value)}
                  className={CAMPO}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Repita a nova senha
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={repetida}
                  onChange={(e) => setRepetida(e.target.value)}
                  className={CAMPO}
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
                className="w-full bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold px-4 py-2.5 rounded-lg transition"
              >
                {enviando ? 'Gravando...' : 'Gravar senha da loja'}
              </button>
              <Link
                href="/"
                className="block text-center text-sm font-medium text-slate-600 hover:text-orange-700"
              >
                Voltar
              </Link>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
