'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import CampoQuantidade from '@/components/CampoQuantidade';
import { guardarQuemPede, lerQuemPede } from '@/lib/pedidosDoAparelho';
import { supabase } from '@/lib/supabase';

export interface ItemAlteravel {
  id: string;
  nome: string;
  codigo: string | null;
  quantidade: number;
}

// Muda a quantidade, ou tira a peça, em um pedido já enviado. Só recebe as peças que ninguém
// separou nem pediu ao fornecedor; o banco confere de novo ao gravar.
export default function AlterarPedido({
  id,
  itens,
  aoSalvar,
  aoFechar,
}: {
  id: string;
  itens: ItemAlteravel[];
  aoSalvar: () => void;
  aoFechar: () => void;
}) {
  const [novas, setNovas] = useState<Record<string, number>>({});
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => setQuem(lerQuemPede().quem), []);

  const mudancas = itens
    .map((i) => ({ id: i.id, antes: i.quantidade, depois: novas[i.id] ?? i.quantidade }))
    .filter((m) => m.antes !== m.depois);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || salvando || mudancas.length === 0) return;
    setErro('');
    setSalvando(true);
    const { error } = await supabase.rpc('pedido_alterar', {
      p_id: id,
      p_quem: quem.trim(),
      p_itens: mudancas,
      p_novos: [],
    });
    setSalvando(false);
    if (error)
      return setErro(
        error.code === '23514'
          ? 'O pedido mudou enquanto você alterava. Feche, atualize a tela e tente de novo.'
          : 'Não foi possível gravar. Confira a internet e tente de novo.'
      );
    guardarQuemPede({ ...lerQuemPede(), quem: quem.trim() });
    aoSalvar();
  }

  return (
    <form
      onSubmit={salvar}
      className="space-y-3 rounded-xl border border-orange-300 bg-orange-50 p-4"
    >
      <h3 className="font-bold">Alterar pedido</h3>
      <p className="text-sm text-slate-700">
        Peça já separada ou já pedida ao fornecedor não pode mais ser alterada.
      </p>
      <ul className="divide-y divide-orange-200">
        {itens.map((i) => {
          const quantidade = novas[i.id] ?? i.quantidade;
          return (
            <li key={i.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-[9rem] flex-1 text-sm">
                <span className={`font-medium ${quantidade === 0 ? 'line-through' : ''}`}>
                  {i.nome}
                </span>
                {i.codigo && <span className="block text-xs text-slate-600">Cód. {i.codigo}</span>}
                {quantidade !== i.quantidade && (
                  <span className="block text-xs font-semibold text-orange-800">
                    {quantidade === 0
                      ? 'Vai sair do pedido'
                      : `Era ${i.quantidade}, vai ficar ${quantidade}`}
                  </span>
                )}
              </span>
              {quantidade === 0 ? (
                <button
                  type="button"
                  onClick={() => setNovas({ ...novas, [i.id]: i.quantidade })}
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-orange-800 underline"
                >
                  Desfazer
                </button>
              ) : (
                <CampoQuantidade
                  nome={i.nome}
                  quantidade={quantidade}
                  aoMudar={(nova) => setNovas({ ...novas, [i.id]: nova })}
                />
              )}
            </li>
          );
        })}
      </ul>
      <Link
        href={`/pedir-pecas?acrescentar=${id}`}
        className="inline-flex items-center gap-1 text-sm font-semibold text-orange-800 underline"
      >
        <Plus className="h-4 w-4" />
        Incluir outra peça neste pedido
      </Link>
      <label className="block max-w-sm text-sm font-medium text-slate-700">
        Quem está alterando
        <input
          required
          pattern=".*\S.*\S.*"
          title="Digite o seu nome"
          maxLength={80}
          autoComplete="name"
          value={quem}
          onChange={(e) => setQuem(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
      </label>
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={salvando || mudancas.length === 0}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
        >
          {salvando ? 'Gravando...' : 'Salvar alteração'}
        </button>
        <button
          type="button"
          onClick={aoFechar}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-orange-100"
        >
          Fechar sem alterar
        </button>
      </div>
    </form>
  );
}
