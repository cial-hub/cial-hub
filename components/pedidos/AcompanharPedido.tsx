'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AlterarPedido from '@/components/pedidos/AlterarPedido';
import HistoricoDoPedido from '@/components/pedidos/HistoricoDoPedido';
import { Alteracao, FINALIDADES, Finalidade, podeAlterar } from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

interface Item {
  item_id: string;
  nome: string;
  codigo: string | null;
  quantidade: number;
  separada: number;
  comprada: number;
  cancelado: boolean;
}

interface Pedido {
  numero: number;
  loja: string;
  quem_pediu: string;
  finalidade: Finalidade;
  criado_em: string;
  itens: Item[];
  alteracoes: Alteracao[];
}

function situacaoDoItem(i: Item) {
  const partes = [];
  if (i.separada > 0) partes.push(`${i.separada} separada(s)`);
  if (i.comprada > 0) partes.push(`${i.comprada} pedida(s) ao fornecedor`);
  const falta = i.quantidade - i.separada - i.comprada;
  if (falta > 0) partes.push(i.cancelado ? `${falta} cancelada(s)` : `${falta} em análise`);
  return partes.join(' • ');
}

// Sem senha: quem tem o endereço do pedido vê só a situação dele
export default function AcompanharPedido({ id, novo }: { id: string; novo: boolean }) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando');

  const [alterando, setAlterando] = useState(false);

  const carregar = useCallback(async () => {
    const resposta = await supabase?.rpc('pedido_acompanhar', { p_id: id });
    if (!resposta || resposta.error) return setSituacao('erro');
    setPedido(resposta.data);
    setSituacao('pronto');
  }, [id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  function fecharAlteracao() {
    setAlterando(false);
    carregar();
  }

  if (situacao === 'carregando')
    return <p className="text-slate-500 text-center py-12">Carregando pedido...</p>;
  if (situacao === 'erro')
    return (
      <p role="alert" className="text-red-700 text-center py-12">
        Não foi possível abrir o pedido. Confira a internet e abra a página de novo.
      </p>
    );
  if (!pedido) return <p className="text-slate-600 text-center py-12">Pedido não encontrado.</p>;

  const aberto = pedido.itens.some((i) => !i.cancelado && i.separada + i.comprada < i.quantidade);

  return (
    <>
      {novo && (
        <p
          role="status"
          className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900"
        >
          Pedido enviado. Ele fica guardado neste aparelho, em “Meus pedidos”.
        </p>
      )}
      <h2 className="text-2xl font-bold">Pedido nº {pedido.numero}</h2>
      <p className="text-sm text-slate-600">
        {FINALIDADES[pedido.finalidade]} • {pedido.loja} • {pedido.quem_pediu} •{' '}
        {new Date(pedido.criado_em).toLocaleDateString('pt-BR')}
      </p>
      <ul className="mt-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {pedido.itens.map((i, posicao) => (
          <li key={posicao} className="px-4 py-3">
            <span className="block text-sm font-medium">
              {i.quantidade}x {i.nome}
            </span>
            {i.codigo && <span className="block text-xs text-slate-500">Cód. {i.codigo}</span>}
            <span className="block text-sm text-slate-700">{situacaoDoItem(i)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <HistoricoDoPedido alteracoes={pedido.alteracoes} />
      </div>
      {alterando && (
        <div className="mt-5">
          <AlterarPedido
            id={id}
            itens={pedido.itens.filter(podeAlterar).map((i) => ({ ...i, id: i.item_id }))}
            aoSalvar={fecharAlteracao}
            aoFechar={fecharAlteracao}
          />
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {aberto && !alterando && (
          <button
            type="button"
            onClick={() => setAlterando(true)}
            className="rounded-lg border border-orange-600 bg-white px-5 py-3 text-sm font-semibold text-orange-700 hover:bg-orange-50"
          >
            Alterar pedido
          </button>
        )}
        <Link
          href="/pedir-pecas"
          className="bg-orange-600 hover:bg-orange-700 text-white font-semibold px-5 py-3 rounded-lg text-sm"
        >
          Fazer outro pedido
        </Link>
      </div>
    </>
  );
}
