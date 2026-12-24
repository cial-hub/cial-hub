'use client';

import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Check, Download, Lock } from 'lucide-react';
import { GERENTE } from '@/lib/lojas';
import {
  Finalidade,
  ItemDaFabrica,
  ItemPedido,
  linhasDaFabrica,
  textoDaFabrica,
} from '@/lib/pedidosInternos';
import { clienteTemporario } from '@/lib/supabase';

const FABRICAS = [
  { nome: 'STIHL', arquivo: 'pedido-stihl', stihl: true },
  { nome: 'Outras marcas', arquivo: 'pedido-outras-marcas', stihl: false },
];

const CAMPO =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500';

// Administrador ou gerente, por cima da entrada da loja: vale só enquanto esta tela está aberta.
// Quem barra os outros é o banco, em pedido_da_fabrica().
function Liberar({ aoLiberar }: { aoLiberar: (acesso: SupabaseClient) => void }) {
  const [admin, setAdmin] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setMensagem('');
    const acesso = clienteTemporario('cial-fabrica');
    const { error } = await acesso.auth.signInWithPassword({
      email: admin ? email.trim() : GERENTE.usuario,
      password: senha,
    });
    const permissao = error ? null : await acesso.rpc('pode_pedir_para_fabrica');
    setEnviando(false);
    if (permissao?.data === true) return aoLiberar(acesso);
    if (error?.code === 'invalid_credentials')
      setMensagem(admin ? 'E-mail ou senha incorretos.' : 'Senha do gerente incorreta.');
    else if (error?.status === 429)
      setMensagem('Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    else if (permissao?.data === false)
      setMensagem('Só administrador e gerente podem gerar o arquivo.');
    else setMensagem('Não foi possível entrar agora. Confira a internet e tente de novo.');
  }

  return (
    <form onSubmit={entrar} className="mt-3 max-w-sm space-y-3 text-sm font-medium text-slate-700">
      <label className="block">
        Quem libera
        <select
          value={admin ? 'admin' : 'gerente'}
          onChange={(e) => setAdmin(e.target.value === 'admin')}
          className={CAMPO}
        >
          <option value="gerente">Gerente</option>
          <option value="admin">Administrador</option>
        </select>
      </label>
      {admin && (
        <label className="block">
          E-mail de administração
          <input
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={CAMPO}
          />
        </label>
      )}
      <label className="block">
        Senha
        {/* new-password: o navegador não oferece guardar no computador da loja */}
        <input
          type="password"
          required
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          className={CAMPO}
        />
      </label>
      {mensagem && (
        <p role="alert" className="font-normal text-red-700">
          {mensagem}
        </p>
      )}
      <button
        type="submit"
        disabled={enviando}
        className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-3 py-2 font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
      >
        <Lock className="h-4 w-4" />
        {enviando ? 'Conferindo...' : 'Liberar arquivo'}
      </button>
    </form>
  );
}

// O pedido para a fábrica em .txt, com o código original, para não digitar de novo
export default function ArquivoDaFabrica({
  itens,
  finalidade,
  ocupado,
  aoPedir,
}: {
  // Só para saber quando o painel mudou e buscar de novo
  itens: ItemPedido[];
  finalidade: Finalidade | '';
  ocupado: boolean;
  aoPedir: (alvos: { id: string; quantidade: number }[]) => void;
}) {
  const [acesso, setAcesso] = useState<SupabaseClient | null>(null);
  const [recebidos, setRecebidos] = useState<ItemDaFabrica[] | null>(null);
  const [erro, setErro] = useState(false);
  const [comConferir, setComConferir] = useState(false);
  // O que foi no último arquivo de cada fábrica: só isso pode ser marcado como pedido
  const [baixados, setBaixados] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!acesso) return;
    let atual = true;
    acesso.rpc('pedido_da_fabrica').then(({ data, error }) => {
      if (!atual) return;
      setErro(error !== null);
      setRecebidos(error ? null : data);
    });
    return () => {
      atual = false;
    };
  }, [acesso, itens]);

  function fechar() {
    acesso?.auth.signOut({ scope: 'local' });
    setAcesso(null);
    setRecebidos(null);
    setErro(false);
    setBaixados({});
  }

  const vistos = (recebidos ?? []).filter((i) => !finalidade || i.finalidade === finalidade);
  const linhas = linhasDaFabrica(vistos.filter((i) => comConferir || !i.a_conferir));

  function baixar(arquivo: string, texto: string) {
    const endereco = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = endereco;
    link.download = `${arquivo}-${new Date().toLocaleDateString('sv-SE')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(endereco), 1000);
    setBaixados({ ...baixados, [arquivo]: texto });
  }

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold">Pedido para a fábrica em .txt</h2>
      <p className="text-sm text-slate-600">
        Código original e quantidade, somando os pedidos de todas as lojas.
      </p>
      {!acesso && (
        <>
          <p className="text-sm text-slate-600">Só administrador e gerente podem gerar.</p>
          <Liberar aoLiberar={setAcesso} />
        </>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          Não foi possível buscar o pedido. Feche o arquivo e libere de novo.
        </p>
      )}
      {recebidos && linhas.length === 0 && (
        <p className="mt-3 text-sm text-slate-600">Nada para pedir agora.</p>
      )}
      {vistos.some((i) => i.a_conferir) && (
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={comConferir}
            onChange={(e) => setComConferir(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-orange-600"
          />
          Incluir também as peças que ainda falta contar ou conferir
        </label>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FABRICAS.map((f) => {
          const daFabrica = linhas.filter((l) => l.stihl === f.stihl);
          if (daFabrica.length === 0) return null;
          const texto = textoDaFabrica(daFabrica);
          return (
            <div key={f.arquivo} className="rounded-lg border border-slate-200 p-3">
              <h3 className="text-sm font-semibold">
                {f.nome}{' '}
                <span className="font-normal text-slate-600">
                  • {daFabrica.length} código(s), {daFabrica.reduce((s, l) => s + l.quantidade, 0)}{' '}
                  un.
                </span>
              </h3>
              <pre className="my-2 max-h-40 overflow-auto rounded bg-slate-100 p-2 font-mono text-xs">
                {texto}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => baixar(f.arquivo, texto)}
                  aria-label={`Baixar .txt ${f.nome}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-700"
                >
                  <Download className="h-4 w-4" />
                  Baixar .txt
                </button>
                {baixados[f.arquivo] === texto && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => aoPedir(daFabrica.flatMap((l) => l.alvos))}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    Já enviei, marcar tudo como pedido
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {acesso && (
        <button
          type="button"
          onClick={fechar}
          className="mt-3 text-sm font-medium text-slate-600 underline hover:text-orange-700"
        >
          Fechar o arquivo
        </button>
      )}
    </section>
  );
}
