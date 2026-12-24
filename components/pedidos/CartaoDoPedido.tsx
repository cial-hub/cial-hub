'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import CampoQuantidade from '@/components/CampoQuantidade';
import HistoricoDoPedido from '@/components/pedidos/HistoricoDoPedido';
import { Etiqueta, Foto, NoDesenho, Peca, Repetido } from '@/components/pedidos/PecaDoPedido';
import PecasParecidas from '@/components/pedidos/PecasParecidas';
import { guardarQuemPede, lerQuemPede } from '@/lib/pedidosDoAparelho';
import {
  Cabecalho,
  ItemPedido,
  PedidoDaLoja,
  podeAlterar,
  situacaoParaFilial,
} from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

const BOTAO = 'px-3 py-2 rounded-lg text-sm font-semibold transition whitespace-nowrap';

// O que a pessoa mudou na tela e ainda não salvou
interface Rascunho {
  quantidade?: number;
  // Nulo ou ausente: vale a sugestão do sistema
  origem?: 'estoque' | 'compra';
}

// De onde sai cada peça quando a Matriz salva. Sem saldo conhecido, a sugestão é comprar.
function plano(i: ItemPedido, rascunho: Rascunho = {}) {
  const feito = i.separada + i.comprada;
  const quantidade = rascunho.quantidade ?? i.quantidade;
  const falta = quantidade - feito;
  const doEstoque =
    rascunho.origem === 'estoque'
      ? falta
      : rascunho.origem === 'compra'
        ? 0
        : // A quantidade aumentada não conta com mais estoque do que o banco reservou
          Math.min(i.da_matriz, falta);
  return { feito, quantidade, falta, doEstoque, comprar: falta - doEstoque };
}

function textoDoPlano({ doEstoque, comprar }: { doEstoque: number; comprar: number }) {
  return [
    doEstoque > 0 && `${doEstoque} un. do estoque`,
    comprar > 0 && `${comprar} un. para a Lista de compra`,
  ]
    .filter(Boolean)
    .join(' e ');
}

export default function CartaoDoPedido({
  pedido: { numero, itens, aberto },
  cabecalho,
  recebe,
  carregar,
}: {
  pedido: PedidoDaLoja;
  cabecalho: Cabecalho | undefined;
  // A Matriz decide de onde sai a peça; a filial só muda a quantidade
  recebe: boolean;
  carregar: () => Promise<void>;
}) {
  const [rascunhos, setRascunhos] = useState<Record<string, Rascunho>>({});
  const [abertas, setAbertas] = useState<string[]>([]);
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => setQuem(lerQuemPede().quem), []);

  const [primeiro] = itens;
  const pendentes = itens.filter((i) => i.destino !== 'resolvido');
  // Sem nome no cadastro, primeiro é preciso escolher a peça certa
  const decide = (i: ItemPedido) =>
    recebe && i.nome !== null && (i.destino !== 'na_compra' || rascunhos[i.item_id] !== undefined);
  const mudou = (i: ItemPedido) => plano(i, rascunhos[i.item_id]).quantidade !== i.quantidade;
  const paraSalvar = pendentes.filter((i) => decide(i) || mudou(i));
  const comQuantidadeNova = paraSalvar.some(mudou);
  const total = { doEstoque: 0, comprar: 0 };
  for (const i of paraSalvar.filter(decide)) {
    const { doEstoque, comprar } = plano(i, rascunhos[i.item_id]);
    total.doEstoque += doEstoque;
    total.comprar += comprar;
  }

  const mudar = (id: string, novo: Rascunho) =>
    setRascunhos({ ...rascunhos, [id]: { ...rascunhos[id], ...novo } });

  function desfazer(id: string) {
    const { [id]: _, ...resto } = rascunhos;
    setRascunhos(resto);
    setAbertas(abertas.filter((a) => a !== id));
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !cabecalho || salvando) return;
    setErro('');
    setSalvando(true);
    const { error } = await supabase.rpc('pedido_salvar', {
      p_id: cabecalho.id,
      p_quem: comQuantidadeNova ? quem.trim() : null,
      p_itens: paraSalvar.map((i) => {
        const { feito, quantidade, doEstoque } = plano(i, rascunhos[i.item_id]);
        return {
          id: i.item_id,
          antes: i.quantidade,
          feito,
          depois: quantidade,
          do_estoque: decide(i) ? doEstoque : null,
        };
      }),
    });
    if (error)
      setErro(
        error.code === '23514'
          ? 'Este pedido mudou enquanto você olhava. A tela foi atualizada: confira e salve de novo.'
          : 'Não foi possível salvar. Confira a internet e tente de novo.'
      );
    else {
      if (comQuantidadeNova) guardarQuemPede({ ...lerQuemPede(), quem: quem.trim() });
      setAbertas([]);
    }
    if (!error || error.code === '23514') setRascunhos({});
    await carregar();
    setSalvando(false);
  }

  const linha = (i: ItemPedido) => {
    const rascunho = rascunhos[i.item_id];
    const previsto = plano(i, rascunho);
    const cancelada = i.destino !== 'resolvido' && previsto.falta === 0;
    const pendente = i.destino !== 'resolvido';
    // Depois que a Matriz mexeu na peça, a filial não cancela mais
    const podeMexer = pendente && (recebe || podeAlterar(i));
    const alterando = abertas.includes(i.item_id) && !cancelada;
    return (
      <li key={i.item_id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <Foto i={i} />
        <div className="min-w-0 flex-1">
          <div className={cancelada ? 'line-through opacity-60' : ''}>
            <Peca i={i} />
          </div>
          <NoDesenho i={i} />
          <div className="text-sm text-slate-700">
            <strong>{previsto.quantidade || i.quantidade} un.</strong>
            {!(decide(i) && pendente) && ` • ${situacaoParaFilial(i)}`}
            {mudou(i) && !cancelada && (
              <span className="font-semibold text-orange-800"> (era {i.quantidade})</span>
            )}
          </div>
          {recebe && i.nome && pendente && (
            <div className="text-sm text-slate-700">Endereço: {i.endereco ?? 'sem endereço'}</div>
          )}
          {recebe && i.destino === 'contar' && (
            <div className="text-sm text-amber-900">
              Saldo negativo ({i.disponivel}): conte a prateleira e acerte na Infopoint
            </div>
          )}
          {recebe && i.destino === 'conferir' && (
            <div className="text-sm text-amber-900">
              {i.nome
                ? 'Peça sem código na Infopoint: confira a prateleira'
                : 'Não bateu com o cadastro: escolha a peça certa'}
            </div>
          )}
          {i.repetido && <Repetido />}
          {/* Sem nome: o que foi digitado não bateu com nenhuma peça do cadastro */}
          {recebe && i.destino === 'conferir' && !i.nome && (
            <PecasParecidas itemId={i.item_id} aoLigar={carregar} />
          )}
          {pendente && cancelada && (
            <div className="text-sm font-semibold text-red-700">Vai ser cancelada ao salvar</div>
          )}
          {pendente && !cancelada && decide(i) && (
            <div className="text-sm font-semibold text-emerald-800">{textoDoPlano(previsto)}</div>
          )}
          {alterando && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-orange-300 bg-orange-50 p-3">
              {podeAlterar(i) && (
                <CampoQuantidade
                  nome={i.nome ?? i.codigo}
                  quantidade={previsto.quantidade}
                  // Tirar a peça é no botão Cancelar
                  aoMudar={(nova) => mudar(i.item_id, { quantidade: Math.max(1, nova) })}
                />
              )}
              {recebe && i.nome && (
                <div role="group" aria-label={`De onde sai ${i.nome}`} className="flex gap-1">
                  {(
                    [
                      ['estoque', 'Tem no estoque', previsto.comprar === 0],
                      ['compra', 'Precisa comprar', previsto.doEstoque === 0],
                    ] as const
                  ).map(([origem, titulo, marcada]) => (
                    <button
                      key={origem}
                      type="button"
                      aria-pressed={marcada}
                      onClick={() => mudar(i.item_id, { origem })}
                      className={`${BOTAO} ${
                        marcada ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'
                      }`}
                    >
                      {titulo}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {podeMexer && (
          <div className="flex flex-wrap gap-1">
            {cancelada || rascunho ? (
              <button
                type="button"
                onClick={() => desfazer(i.item_id)}
                aria-label={`Desfazer ${i.codigo} do pedido ${numero}`}
                className={`${BOTAO} text-orange-800 underline`}
              >
                Desfazer
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setAbertas(
                    alterando ? abertas.filter((a) => a !== i.item_id) : [...abertas, i.item_id]
                  )
                }
                aria-expanded={alterando}
                aria-label={`Alterar ${i.codigo} do pedido ${numero}`}
                className={`${BOTAO} border border-orange-600 bg-white text-orange-700 hover:bg-orange-50`}
              >
                Alterar
              </button>
            )}
            {!cancelada && (
              <button
                type="button"
                onClick={() => mudar(i.item_id, { quantidade: previsto.feito })}
                aria-label={`Cancelar ${i.codigo} do pedido ${numero}`}
                className={`${BOTAO} text-slate-600 hover:bg-slate-100`}
              >
                Cancelar
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <li className="overflow-hidden rounded-xl border border-slate-300 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-100 px-4 py-3">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 font-bold">
            Pedido nº {numero}
            <Etiqueta finalidade={primeiro.finalidade} />
          </h3>
          <p className="text-sm text-slate-700">
            {primeiro.loja} • {primeiro.quem_pediu} •{' '}
            {primeiro.canal === 'whatsapp' && 'WhatsApp • '}
            {new Date(primeiro.criado_em).toLocaleDateString('pt-BR')} • {itens.length} peça(s)
          </p>
          {primeiro.observacao && (
            <p className="text-sm text-slate-700">Recado: {primeiro.observacao}</p>
          )}
          {cabecalho && <HistoricoDoPedido alteracoes={cabecalho.alteracoes} />}
        </div>
        {aberto && cabecalho && (
          <Link
            href={`/pedir-pecas?acrescentar=${cabecalho.id}`}
            className={`${BOTAO} inline-flex items-center gap-1 text-orange-700 hover:bg-orange-50`}
          >
            <Plus className="h-4 w-4" />
            Incluir peça
          </Link>
        )}
      </div>
      <form onSubmit={salvar}>
        <ul className="divide-y divide-slate-200">{itens.map(linha)}</ul>
        {erro && (
          <p role="alert" className="border-t border-slate-200 px-4 py-3 text-sm text-red-700">
            {erro}
          </p>
        )}
        {cabecalho && paraSalvar.length > 0 && (
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-300 bg-slate-50 px-4 py-3">
            <div className="text-sm text-slate-700">
              {total.doEstoque + total.comprar > 0 && (
                <p>
                  Ao salvar,{' '}
                  {[
                    total.doEstoque > 0 && `${total.doEstoque} un. ficam separadas do estoque`,
                    total.comprar > 0 && `${total.comprar} un. vão para a Lista de compra`,
                  ]
                    .filter(Boolean)
                    .join(' e ')}
                  .
                </p>
              )}
              {comQuantidadeNova && (
                <label className="mt-2 block font-medium">
                  Quem está alterando
                  <input
                    required
                    pattern=".*\S.*\S.*"
                    title="Digite o seu nome"
                    maxLength={80}
                    autoComplete="name"
                    value={quem}
                    onChange={(e) => setQuem(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={salvando}
              className="rounded-lg bg-orange-600 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {salvando ? 'Salvando...' : 'Salvar pedido'}
            </button>
          </div>
        )}
      </form>
    </li>
  );
}
