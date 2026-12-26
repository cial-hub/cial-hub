'use client';

import { ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, PackagePlus, RefreshCw } from 'lucide-react';
import Logo from '@/components/Logo';
import CartaoDoPedido from '@/components/pedidos/CartaoDoPedido';
import FormalizarPedido from '@/components/pedidos/FormalizarPedido';
import LancarDoWhatsApp from '@/components/pedidos/LancarDoWhatsApp';
import PecasDoOrcamento from '@/components/pedidos/PecasDoOrcamento';
import PedidosFormalizados from '@/components/pedidos/PedidosFormalizados';
import { Etiqueta, Foto, NoDesenho, Peca, Repetido } from '@/components/pedidos/PecaDoPedido';
import { useLoja } from '@/lib/lojas';
import {
  agruparPorPedido,
  Cabecalho,
  Finalidade,
  FINALIDADES,
  Formalizado,
  ItemPedido,
  jaFormalizada,
  listaDeCompra,
  PecaDoOrcamento,
  PedidoDaLoja,
} from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

const BOTAO =
  'px-3 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 whitespace-nowrap';

function Origem({ i }: { i: ItemPedido }) {
  return (
    <span className="text-xs text-slate-600">
      Nº {i.numero} • {i.loja} • {i.quem_pediu} • {i.canal === 'whatsapp' && 'WhatsApp • '}
      {new Date(i.criado_em).toLocaleDateString('pt-BR')}
      {i.observacao && ` • ${i.observacao}`}
    </span>
  );
}

function Secao({
  titulo,
  vazio,
  children,
}: {
  titulo: string;
  vazio: string;
  children: ReactNode[];
}) {
  return (
    <section className="mb-8">
      <h2 className="font-bold mb-2">
        {titulo} ({children.length})
      </h2>
      {children.length === 0 ? (
        <p className="text-sm text-slate-600">{vazio}</p>
      ) : (
        <ul className="space-y-4">{children}</ul>
      )}
    </section>
  );
}

const LINHA =
  'bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3';

export default function PedidosDasFiliaisPage() {
  const loja = useLoja();
  // A loja que recebe os pedidos é definida no banco, em loja_matriz()
  const [matriz, setMatriz] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Finalidade | ''>('');
  const [itens, setItens] = useState<ItemPedido[]>([]);
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro' | 'sem-acesso'>(
    'carregando'
  );
  const [cabecalhos, setCabecalhos] = useState<Cabecalho[]>([]);
  const [aba, setAba] = useState<'pedidos' | 'compra' | 'formalizados'>('pedidos');
  const [doOrcamento, setDoOrcamento] = useState<PecaDoOrcamento[]>([]);
  const [formalizados, setFormalizados] = useState<Formalizado[]>([]);
  // Administrador ou gerente entrou em Formalizar pedido
  const [liberado, setLiberado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    if (!supabase) return setSituacao('erro');
    const [resposta, recebe, lista, faltam, relatorio] = await Promise.all([
      supabase.rpc('pedidos_internos_painel'),
      supabase.rpc('loja_matriz'),
      supabase.rpc('pedidos_internos_cabecalhos'),
      supabase.rpc('pecas_do_orcamento'),
      supabase.rpc('pedidos_formalizados_lista'),
    ]);
    if (resposta.error?.code === '42501') return setSituacao('sem-acesso');
    if (resposta.error || recebe.error || lista.error || faltam.error || relatorio.error)
      return setSituacao('erro');
    setItens(resposta.data);
    setMatriz(recebe.data);
    setCabecalhos(lista.data);
    setDoOrcamento(faltam.data);
    setFormalizados(relatorio.data);
    setSituacao('pronto');
  }, []);

  useEffect(() => {
    if (loja) carregar();
  }, [loja, carregar]);

  async function cancelarItem(id: string) {
    if (!supabase || ocupado) return;
    setOcupado(true);
    setAviso('');
    const { error } = await supabase.rpc('pedido_interno_resolver', {
      p_acao: 'cancelar',
      p_itens: [{ id, quantidade: 0 }],
    });
    if (error)
      setAviso('Não foi possível gravar. A lista foi atualizada: confira e tente de novo.');
    await carregar();
    setOcupado(false);
  }

  // O cruzamento já veio pronto do banco; o filtro só esconde linhas
  const vistos = filtro ? itens.filter((i) => i.finalidade === filtro) : itens;
  const recebe = loja === matriz;
  const compras = listaDeCompra(vistos);
  const pedidos = agruparPorPedido(vistos.filter((i) => !jaFormalizada(i)));
  const abertos = pedidos.filter((p) => p.aberto);
  const atendidos = pedidos.filter((p) => !p.aberto).reverse();
  const leituras = itens.flatMap((i) => (i.saldo_lido_em ? [i.saldo_lido_em] : [])).sort();
  const ultimaLeitura = leituras.length > 0 ? leituras[0] : null;

  const cancelar = (i: ItemPedido) => (
    <button
      disabled={ocupado}
      onClick={() => cancelarItem(i.item_id)}
      aria-label={`Cancelar ${i.codigo} do pedido ${i.numero}`}
      className={`${BOTAO} text-slate-600 hover:bg-slate-100`}
    >
      Cancelar
    </button>
  );

  const cartao = (p: PedidoDaLoja) => (
    <CartaoDoPedido
      key={p.numero}
      pedido={p}
      cabecalho={cabecalhos.find((c) => c.numero === p.numero)}
      recebe={recebe}
      carregar={carregar}
    />
  );

  const pedidoNoAviso = (texto: string) => {
    setAviso(texto);
    return carregar();
  };

  const listaDePedidos = (
    <>
      <PecasDoOrcamento pecas={doOrcamento} aoPedir={pedidoNoAviso} aoFalhar={carregar} />
      <Secao titulo="Em andamento" vazio="Nenhum pedido em andamento.">
        {abertos.map(cartao)}
      </Secao>
      <Secao titulo="Resolvidos nos últimos 30 dias" vazio="Nada por aqui ainda.">
        {atendidos.map(cartao)}
      </Secao>
    </>
  );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-xl font-bold tracking-tight">Pedidos de peças</h1>
              <p className="text-orange-100 text-xs">Reposição de estoque e encomendas das lojas</p>
            </div>
          </div>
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
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para o catálogo
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <Link
            href="/pedir-pecas"
            className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-semibold px-4 py-2.5 rounded-lg text-sm"
          >
            <PackagePlus className="w-4 h-4" />
            Fazer um pedido
          </Link>
          <div role="group" aria-label="Mostrar" className="flex gap-1">
            {(['', 'encomenda', 'estoque'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFiltro(f)}
                aria-pressed={filtro === f}
                className={`${BOTAO} ${filtro === f ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300'}`}
              >
                {f ? FINALIDADES[f] : 'Todos'}
              </button>
            ))}
          </div>
        </div>

        {aviso && (
          <p role="status" className="mb-4 rounded-lg bg-white border border-slate-300 p-3 text-sm">
            {aviso}
          </p>
        )}

        {!loja || situacao === 'sem-acesso' ? (
          <p className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-700">
            Os pedidos são separados por loja. Clique em <strong>Sair</strong>, no alto da tela, e
            entre com a senha da sua loja.
          </p>
        ) : situacao === 'carregando' ? (
          <p className="text-slate-500 text-center py-12">Carregando pedidos...</p>
        ) : situacao === 'erro' ? (
          <p role="alert" className="text-red-700 text-center py-12">
            Não foi possível carregar os pedidos. Confira a internet e toque em Atualizar.
          </p>
        ) : (
          <>
            <div
              role="group"
              aria-label="O que mostrar"
              className="mb-5 flex overflow-x-auto border-b border-slate-300"
            >
              {(
                [
                  ['pedidos', `Pedidos (${abertos.length})`],
                  ['compra', `Lista de compra (${compras.length})`],
                  ['formalizados', `Formalizados (${formalizados.length})`],
                ] as const
              )
                .filter(([valor]) => recebe || valor !== 'compra')
                .map(([valor, titulo]) => (
                  <button
                    key={valor}
                    onClick={() => {
                      setAba(valor);
                      setAviso('');
                    }}
                    aria-pressed={aba === valor}
                    className={`whitespace-nowrap border-b-2 px-3 py-2 sm:px-4 font-semibold ${
                      aba === valor
                        ? 'border-orange-600 text-orange-700'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {titulo}
                  </button>
                ))}
            </div>
            {/* A aba escondida continua montada, para não perder o que foi digitado ou liberado */}
            <div hidden={aba !== 'pedidos'}>
              {recebe && <LancarDoWhatsApp aoLancar={pedidoNoAviso} />}
              {recebe && ultimaLeitura && (
                <p className="text-xs text-slate-600 mb-4">
                  Saldo do estoque 1 lido da Infopoint em{' '}
                  {new Date(ultimaLeitura).toLocaleString('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  .
                </p>
              )}
              {listaDePedidos}
            </div>
            {recebe && (
              <div hidden={aba !== 'compra'}>
                <FormalizarPedido
                  itens={itens}
                  finalidade={filtro}
                  aoLiberar={setLiberado}
                  aoFormalizar={(numero) => {
                    setAba('formalizados');
                    pedidoNoAviso(
                      `Pedido formalizado nº ${numero} pronto. Baixe o arquivo abaixo.`
                    );
                  }}
                  aoFalhar={carregar}
                />
                <Secao titulo="Lista de compra" vazio="Nada para comprar.">
                  {compras.map((c) => (
                    <li key={c.codigo} className={LINHA}>
                      <Foto i={c.itens.find((i) => i.desenho_url) ?? c.itens[0]} />
                      <div className="flex-1 min-w-0">
                        <Peca i={c} />
                        {c.itens.map((i) => (
                          <div key={i.item_id} className="flex flex-wrap items-center gap-x-2">
                            <span className="text-sm font-semibold">{i.comprar} un.</span>
                            <Etiqueta finalidade={i.finalidade} />
                            <NoDesenho i={i} />
                            <Origem i={i} />
                            {i.repetido && <Repetido />}
                            {i.da_matriz === 0 && cancelar(i)}
                          </div>
                        ))}
                      </div>
                      <strong className="whitespace-nowrap">{c.total} un.</strong>
                    </li>
                  ))}
                </Secao>
              </div>
            )}
            <div hidden={aba !== 'formalizados'}>
              <PedidosFormalizados
                formalizados={formalizados}
                liberado={liberado}
                recebe={recebe}
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
