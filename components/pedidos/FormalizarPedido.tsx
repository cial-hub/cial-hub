'use client';

import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FileCheck, Lock } from 'lucide-react';
import { GERENTE } from '@/lib/lojas';
import { guardarQuemPede, lerQuemPede } from '@/lib/pedidosDoAparelho';
import {
  FABRICAS,
  Finalidade,
  ItemDaFabrica,
  ItemPedido,
  linhasDaFabrica,
} from '@/lib/pedidosInternos';
import { clienteTemporario } from '@/lib/supabase';

const CAMPO =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500';

// Administrador ou gerente, por cima da entrada da loja: vale só enquanto esta tela está aberta.
// Quem barra os outros é o banco, em pedido_formalizar().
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
    else if (permissao?.data === false) setMensagem('Só administrador e gerente podem formalizar.');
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
        {enviando ? 'Conferindo...' : 'Liberar'}
      </button>
    </form>
  );
}

// Junta em um pedido só o que falta comprar de todas as lojas. Depois disso as peças saem dos
// pedidos solicitados e ficam no relatório, em Formalizados.
export default function FormalizarPedido({
  itens,
  finalidade,
  aoLiberar,
  aoFormalizar,
  aoFalhar,
}: {
  // Só para saber quando o painel mudou e buscar de novo
  itens: ItemPedido[];
  finalidade: Finalidade | '';
  // O relatório só mostra os .txt enquanto administrador ou gerente estiver liberado
  aoLiberar: (liberado: boolean) => void;
  aoFormalizar: (numero: number) => void;
  aoFalhar: () => Promise<void>;
}) {
  const [acesso, setAcesso] = useState<SupabaseClient | null>(null);
  const [recebidos, setRecebidos] = useState<ItemDaFabrica[] | null>(null);
  const [erro, setErro] = useState('');
  const [comConferir, setComConferir] = useState(false);
  // Códigos que ficam para o próximo pedido
  const [fora, setFora] = useState<string[]>([]);
  const [quem, setQuem] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => setQuem(lerQuemPede().quem), []);

  useEffect(() => {
    if (!acesso) return;
    let atual = true;
    acesso.rpc('pedido_da_fabrica').then(({ data, error }) => {
      if (!atual) return;
      if (error) setErro('Não foi possível buscar as peças. Feche e libere de novo.');
      setRecebidos(error ? null : data);
    });
    return () => {
      atual = false;
    };
  }, [acesso, itens]);

  function liberar(novo: SupabaseClient) {
    setAcesso(novo);
    aoLiberar(true);
  }

  function fechar() {
    acesso?.auth.signOut({ scope: 'local' });
    setAcesso(null);
    setRecebidos(null);
    setErro('');
    setFora([]);
    aoLiberar(false);
  }

  const vistos = (recebidos ?? []).filter((i) => !finalidade || i.finalidade === finalidade);
  const linhas = linhasDaFabrica(vistos.filter((i) => comConferir || !i.a_conferir));
  const escolhidas = linhas.filter((l) => !fora.includes(l.codigo));
  const unidades = escolhidas.reduce((s, l) => s + l.quantidade, 0);

  async function formalizar(e: FormEvent) {
    e.preventDefault();
    if (!acesso || enviando) return;
    setErro('');
    setEnviando(true);
    const { data, error } = await acesso.rpc('pedido_formalizar', {
      p_quem: quem.trim(),
      p_itens: escolhidas.flatMap((l) => l.alvos),
    });
    if (error) {
      setErro(
        error.code === '23514'
          ? 'Os pedidos mudaram enquanto você olhava. A lista foi atualizada: confira e formalize de novo.'
          : 'Não foi possível formalizar. Confira a internet e tente de novo.'
      );
      await aoFalhar();
    } else {
      guardarQuemPede({ ...lerQuemPede(), quem: quem.trim() });
      setFora([]);
      aoFormalizar(data);
    }
    setEnviando(false);
  }

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold">Formalizar pedido</h2>
      <p className="text-sm text-slate-600">
        Junta as peças de todas as lojas em um arquivo só. Elas saem dos pedidos e ficam em
        Formalizados.
      </p>
      {!acesso && (
        <>
          <p className="text-sm text-slate-600">Só administrador e gerente podem formalizar.</p>
          <Liberar aoLiberar={liberar} />
        </>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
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
      {recebidos && linhas.length > 0 && (
        <form onSubmit={formalizar} className="mt-3">
          <p className="text-sm text-slate-600">Desmarque o que fica para outro pedido.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {FABRICAS.map((f) => {
              const daFabrica = linhas.filter((l) => l.stihl === f.stihl);
              if (daFabrica.length === 0) return null;
              return (
                <fieldset key={f.nome} className="rounded-lg border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-semibold">{f.nome}</legend>
                  <div className="max-h-60 overflow-auto">
                    {daFabrica.map((l) => (
                      <label key={l.codigo} className="flex items-center gap-2 py-1 text-sm">
                        <input
                          type="checkbox"
                          checked={!fora.includes(l.codigo)}
                          onChange={(e) =>
                            setFora(
                              e.target.checked
                                ? fora.filter((c) => c !== l.codigo)
                                : [...fora, l.codigo]
                            )
                          }
                          className="h-4 w-4 accent-orange-600"
                        />
                        <span className="font-mono">{l.codigo}</span>
                        <span className="ml-auto font-semibold">{l.quantidade} un.</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Quem está formalizando
              <input
                required
                pattern=".*\S.*\S.*"
                title="Digite o seu nome"
                maxLength={80}
                autoComplete="name"
                value={quem}
                onChange={(e) => setQuem(e.target.value)}
                className={CAMPO}
              />
            </label>
            <button
              type="submit"
              disabled={enviando || escolhidas.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              <FileCheck className="h-4 w-4" />
              {enviando
                ? 'Formalizando...'
                : `Formalizar pedido (${escolhidas.length} código(s), ${unidades} un.)`}
            </button>
          </div>
        </form>
      )}
      {acesso && (
        <button
          type="button"
          onClick={fechar}
          className="mt-3 text-sm font-medium text-slate-600 underline hover:text-orange-700"
        >
          Fechar
        </button>
      )}
    </section>
  );
}
