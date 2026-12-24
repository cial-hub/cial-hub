'use client';

import { ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PackagePlus, RefreshCw } from 'lucide-react';
import LancarDoWhatsApp from '@/components/pedidos/LancarDoWhatsApp';
import { useLoja } from '@/lib/lojas';
import {
  ItemPedido,
  LOJA_MATRIZ,
  listaDeCompra,
  situacaoParaFilial,
} from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

type Acao = 'separar' | 'comprar' | 'cancelar';

const BOTAO =
  'px-3 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 whitespace-nowrap';

function Origem({ i }: { i: ItemPedido }) {
  return (
    <span className="text-xs text-slate-600">
      Nº {i.numero} • {i.loja} • {i.quem_pediu} •{' '}
      {i.canal === 'whatsapp' ? 'WhatsApp' : 'Catálogo'} •{' '}
      {new Date(i.criado_em).toLocaleDateString('pt-BR')}
      {i.observacao && ` • ${i.observacao}`}
    </span>
  );
}

function Peca({ i }: { i: Pick<ItemPedido, 'codigo' | 'codigo_infopoint' | 'nome'> }) {
  return (
    <div>
      <span className="font-mono text-xs font-semibold text-orange-700">{i.codigo}</span>
      {i.codigo_infopoint && (
        <span className="text-xs text-slate-500"> • Infopoint {i.codigo_infopoint}</span>
      )}
      <div className="text-sm font-medium">{i.nome ?? 'Peça não encontrada no cadastro'}</div>
    </div>
  );
}

function Repetido() {
  return (
    <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-300 text-slate-900">
      Repetido? Esta filial já pediu a mesma peça
    </span>
  );
}

function Secao({ titulo, vazio, children }: { titulo: string; vazio: string; children: ReactNode[] }) {
  return (
    <section className="mb-8">
      <h2 className="font-bold mb-2">
        {titulo} ({children.length})
      </h2>
      {children.length === 0 ? (
        <p className="text-sm text-slate-600">{vazio}</p>
      ) : (
        <ul className="space-y-2">{children}</ul>
      )}
    </section>
  );
}

const LINHA =
  'bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3';

export default function PedidosDasFiliaisPage() {
  const loja = useLoja();
  const [itens, setItens] = useState<ItemPedido[]>([]);
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro' | 'sem-acesso'>('carregando');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    const resposta = await supabase?.rpc('pedidos_internos_painel');
    if (resposta?.error?.code === '42501') return setSituacao('sem-acesso');
    if (!resposta || resposta.error) return setSituacao('erro');
    setItens(resposta.data);
    setSituacao('pronto');
  }, []);

  useEffect(() => {
    if (loja) carregar();
  }, [loja, carregar]);

  async function resolver(acao: Acao, alvos: { id: string; quantidade: number }[]) {
    if (!supabase || ocupado) return;
    setOcupado(true);
    setAviso('');
    const { error } = await supabase.rpc('pedido_interno_resolver', {
      p_acao: acao,
      p_itens: alvos,
    });
    if (error) setAviso('Não foi possível gravar. A lista foi atualizada: confira e tente de novo.');
    await carregar();
    setOcupado(false);
  }

  const daMatriz = itens.filter((i) => i.da_matriz > 0);
  const compras = listaDeCompra(itens);
  const conferir = itens.filter((i) => i.destino === 'contar' || i.destino === 'conferir');
  const resolvidos = itens.filter((i) => i.destino === 'resolvido').reverse();
  const abertos = itens.filter((i) => i.destino !== 'resolvido');
  const leituras = itens.flatMap((i) => (i.saldo_lido_em ? [i.saldo_lido_em] : [])).sort();
  const ultimaLeitura = leituras.length > 0 ? leituras[0] : null;

  const cancelar = (i: ItemPedido) => (
    <button
      disabled={ocupado}
      onClick={() => resolver('cancelar', [{ id: i.item_id, quantidade: 0 }])}
      aria-label={`Cancelar ${i.codigo} do pedido ${i.numero}`}
      className={`${BOTAO} text-slate-600 hover:bg-slate-100`}
    >
      Cancelar
    </button>
  );

  const semBotao = (i: ItemPedido) => (
    <li key={i.item_id} className={LINHA}>
      <div className="flex-1 min-w-0">
        <Peca i={i} />
        <Origem i={i} />
        <div className="text-sm text-slate-700">
          {i.quantidade} un. • {situacaoParaFilial(i)}
        </div>
        {i.repetido && <Repetido />}
      </div>
      {i.destino !== 'resolvido' && i.separada + i.comprada === 0 && cancelar(i)}
    </li>
  );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold tracking-tight">Pedidos das filiais</h1>
          {loja && (
            <button
              onClick={carregar}
              className="inline-flex items-center gap-2 bg-white text-orange-700 hover:bg-orange-50 font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <RefreshCw className="w-4 h-4" />
              Atualizar
            </button>
          )}
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-6">
        <Link
          href="/pedidos-das-filiais/novo"
          className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-semibold px-4 py-2.5 rounded-lg text-sm mb-5"
        >
          <PackagePlus className="w-4 h-4" />
          Fazer pedido pelo catálogo
        </Link>

        {aviso && (
          <p role="status" className="mb-4 rounded-lg bg-white border border-slate-300 p-3 text-sm">
            {aviso}
          </p>
        )}

        {!loja || situacao === 'sem-acesso' ? (
          <p className="text-slate-700">Este login não participa do teste dos pedidos.</p>
        ) : situacao === 'carregando' ? (
          <p className="text-slate-500 text-center py-12">Carregando pedidos...</p>
        ) : situacao === 'erro' ? (
          <p role="alert" className="text-red-700 text-center py-12">
            Não foi possível carregar os pedidos. Confira a internet e toque em Atualizar.
          </p>
        ) : loja !== LOJA_MATRIZ ? (
          <>
            <Secao titulo="Em andamento" vazio="Nenhum pedido em andamento.">
              {abertos.map(semBotao)}
            </Secao>
            <Secao titulo="Resolvidos nos últimos 30 dias" vazio="Nada por aqui ainda.">
              {resolvidos.map(semBotao)}
            </Secao>
          </>
        ) : (
          <>
            <LancarDoWhatsApp
              aoLancar={(texto) => {
                setAviso(texto);
                carregar();
              }}
            />
            {ultimaLeitura && (
              <p className="text-xs text-slate-600 mb-4">
                Saldo do estoque 1 lido da Infopoint em{' '}
                {new Date(ultimaLeitura).toLocaleString('pt-BR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
                .
              </p>
            )}
            <Secao titulo="Sai da Matriz" vazio="Nada para separar.">
              {daMatriz.map((i) => (
                <li key={i.item_id} className={LINHA}>
                  <div className="flex-1 min-w-0">
                    <Peca i={i} />
                    <Origem i={i} />
                    <div className="text-sm text-slate-700">
                      Endereço: {i.endereco ?? 'sem endereço'}
                      {i.comprar > 0 && ` • faltam ${i.comprar}, na lista de compra`}
                    </div>
                    {i.repetido && <Repetido />}
                  </div>
                  <div className="flex gap-1">
                    <button
                      disabled={ocupado}
                      onClick={() =>
                        resolver('separar', [{ id: i.item_id, quantidade: i.da_matriz }])
                      }
                      className={`${BOTAO} bg-emerald-700 hover:bg-emerald-800 text-white`}
                    >
                      Separei {i.da_matriz} un.
                    </button>
                    {cancelar(i)}
                  </div>
                </li>
              ))}
            </Secao>
            <Secao titulo="Lista de compra" vazio="Nada para comprar.">
              {compras.map((c) => (
                <li key={c.codigo} className={LINHA}>
                  <div className="flex-1 min-w-0">
                    <Peca i={c} />
                    {c.itens.map((i) => (
                      <div key={i.item_id} className="flex flex-wrap items-center gap-x-2">
                        <span className="text-sm font-semibold">{i.comprar} un.</span>
                        <Origem i={i} />
                        {i.repetido && <Repetido />}
                        {i.da_matriz === 0 && cancelar(i)}
                      </div>
                    ))}
                  </div>
                  <button
                    disabled={ocupado}
                    onClick={() =>
                      resolver(
                        'comprar',
                        c.itens.map((i) => ({ id: i.item_id, quantidade: i.comprar }))
                      )
                    }
                    className={`${BOTAO} bg-sky-700 hover:bg-sky-800 text-white`}
                  >
                    Já pedi {c.total} un.
                  </button>
                </li>
              ))}
            </Secao>
            <Secao titulo="Contar ou conferir antes" vazio="Nada para conferir.">
              {conferir.map((i) => (
                <li key={i.item_id} className={LINHA}>
                  <div className="flex-1 min-w-0">
                    <Peca i={i} />
                    <Origem i={i} />
                    <div className="text-sm text-amber-900">
                      {i.quantidade - i.separada - i.comprada} un. •{' '}
                      {i.destino === 'contar'
                        ? `Saldo negativo (${i.disponivel}): conte a prateleira e acerte na Infopoint`
                        : 'Sem saldo na Infopoint: confira o código'}
                    </div>
                    {i.repetido && <Repetido />}
                  </div>
                  {cancelar(i)}
                </li>
              ))}
            </Secao>
            <Secao titulo="Resolvidos nos últimos 30 dias" vazio="Nada por aqui ainda.">
              {resolvidos.map(semBotao)}
            </Secao>
          </>
        )}
      </div>
    </main>
  );
}
