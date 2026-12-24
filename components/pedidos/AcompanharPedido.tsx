'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FINALIDADES, Finalidade } from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

interface Item {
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

  useEffect(() => {
    async function carregar() {
      const resposta = await supabase?.rpc('pedido_acompanhar', { p_id: id });
      if (!resposta || resposta.error) return setSituacao('erro');
      setPedido(resposta.data);
      setSituacao('pronto');
    }
    carregar();
  }, [id]);

  if (situacao === 'carregando')
    return <p className="text-slate-500 text-center py-12">Carregando pedido...</p>;
  if (situacao === 'erro')
    return (
      <p role="alert" className="text-red-700 text-center py-12">
        Não foi possível abrir o pedido. Confira a internet e abra a página de novo.
      </p>
    );
  if (!pedido) return <p className="text-slate-600 text-center py-12">Pedido não encontrado.</p>;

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
      <Link
        href="/pedir-pecas"
        className="mt-5 inline-block bg-orange-600 hover:bg-orange-700 text-white font-semibold px-5 py-3 rounded-lg text-sm"
      >
        Fazer outro pedido
      </Link>
    </>
  );
}
