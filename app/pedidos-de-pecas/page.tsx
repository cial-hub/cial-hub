'use client';

import { ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, PackagePlus, RefreshCw } from 'lucide-react';
import Logo from '@/components/Logo';
import AlterarPedido from '@/components/pedidos/AlterarPedido';
import ArquivoDaFabrica from '@/components/pedidos/ArquivoDaFabrica';
import HistoricoDoPedido from '@/components/pedidos/HistoricoDoPedido';
import LancarDoWhatsApp from '@/components/pedidos/LancarDoWhatsApp';
import PecasParecidas from '@/components/pedidos/PecasParecidas';
import RecorteDoDesenho from '@/components/pedidos/RecorteDoDesenho';
import { useLoja } from '@/lib/lojas';
import {
  agruparPorPedido,
  Cabecalho,
  Finalidade,
  FINALIDADES,
  ItemPedido,
  listaDeCompra,
  PedidoDaLoja,
  podeAlterar,
  situacaoParaFilial,
} from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

type Acao = 'separar' | 'comprar' | 'cancelar';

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

function Foto({ i }: { i: ItemPedido }) {
  return <RecorteDoDesenho url={i.desenho_url} x={i.desenho_x} y={i.desenho_y} />;
}

// Cor diferente para a encomenda, porque tem alguém esperando
function Etiqueta({ finalidade }: { finalidade: Finalidade }) {
  return (
    <span
      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
        finalidade === 'encomenda' ? 'bg-sky-100 text-sky-900' : 'bg-slate-200 text-slate-700'
      }`}
    >
      {FINALIDADES[finalidade]}
    </span>
  );
}

function NoDesenho({ i }: { i: ItemPedido }) {
  if (!i.maquina) return null;
  return (
    <span className="block text-xs text-slate-600">
      {i.maquina}
      {i.numero_desenho && `, nº ${i.numero_desenho} no desenho`}
    </span>
  );
}

function Repetido() {
  return (
    <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-300 text-slate-900">
      Repetido? Esta filial já pediu a mesma peça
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
  const [aba, setAba] = useState<'pedidos' | 'compra'>('pedidos');
  const [alterando, setAlterando] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    if (!supabase) return setSituacao('erro');
    const [resposta, recebe, lista] = await Promise.all([
      supabase.rpc('pedidos_internos_painel'),
      supabase.rpc('loja_matriz'),
      supabase.rpc('pedidos_internos_cabecalhos'),
    ]);
    if (resposta.error?.code === '42501') return setSituacao('sem-acesso');
    if (resposta.error || recebe.error || lista.error) return setSituacao('erro');
    setItens(resposta.data);
    setMatriz(recebe.data);
    setCabecalhos(lista.data);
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
    if (error)
      setAviso('Não foi possível gravar. A lista foi atualizada: confira e tente de novo.');
    await carregar();
    setOcupado(false);
  }

  // O cruzamento já veio pronto do banco; o filtro só esconde linhas
  const vistos = filtro ? itens.filter((i) => i.finalidade === filtro) : itens;
  const recebe = loja === matriz;
  const compras = listaDeCompra(vistos);
  const pedidos = agruparPorPedido(vistos);
  const abertos = pedidos.filter((p) => p.aberto);
  const atendidos = pedidos.filter((p) => !p.aberto).reverse();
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

  function fecharAlteracao() {
    setAlterando(null);
    carregar();
  }

  // Só a Matriz separa e compra
  const botoes = (i: ItemPedido) => {
    const aConferir = i.destino === 'contar' || i.destino === 'conferir';
    const falta = i.quantidade - i.separada - i.comprada;
    const [separar, comprar] = aConferir ? [falta, falta] : [i.da_matriz, i.comprar];
    return (
      <>
        {separar > 0 && (
          <button
            disabled={ocupado}
            onClick={() => resolver('separar', [{ id: i.item_id, quantidade: separar }])}
            aria-label={`Separei ${separar} un. de ${i.codigo} do pedido ${i.numero}`}
            className={`${BOTAO} bg-emerald-700 hover:bg-emerald-800 text-white`}
          >
            {aConferir ? 'Achei e separei' : `Separei ${separar} un.`}
          </button>
        )}
        {/* O saldo do sistema falha: se a prateleira estiver vazia, vai para o fornecedor */}
        {i.da_matriz > 0 && (
          <button
            disabled={ocupado}
            onClick={() => resolver('comprar', [{ id: i.item_id, quantidade: i.da_matriz }])}
            aria-label={`Não achei ${i.codigo} na prateleira, já pedi ao fornecedor`}
            className={`${BOTAO} border border-sky-700 text-sky-800 hover:bg-sky-50`}
          >
            Não achei, já pedi
          </button>
        )}
        {comprar > 0 && (
          <button
            disabled={ocupado}
            onClick={() => resolver('comprar', [{ id: i.item_id, quantidade: comprar }])}
            aria-label={`Já pedi ${comprar} un. de ${i.codigo} do pedido ${i.numero}`}
            className={`${BOTAO} bg-sky-700 hover:bg-sky-800 text-white`}
          >
            {aConferir ? 'Não tem, já pedi' : `Já pedi ${comprar} un.`}
          </button>
        )}
      </>
    );
  };

  const linhaDoPedido = (i: ItemPedido) => (
    <li key={i.item_id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <Foto i={i} />
      <div className="min-w-0 flex-1">
        <Peca i={i} />
        <NoDesenho i={i} />
        <div className="text-sm text-slate-700">
          <strong>{i.quantidade} un.</strong> • {situacaoParaFilial(i)}
        </div>
        {recebe && i.nome && i.destino !== 'resolvido' && (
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
      </div>
      {i.destino !== 'resolvido' && (
        <div className="flex flex-wrap gap-1">
          {recebe && i.nome && botoes(i)}
          {(recebe || i.separada + i.comprada === 0) && cancelar(i)}
        </div>
      )}
    </li>
  );

  const cartao = ({ numero, itens: doPedido, aberto }: PedidoDaLoja) => {
    const [primeiro] = doPedido;
    const cabecalho = cabecalhos.find((c) => c.numero === numero);
    // O filtro é por pedido, então aqui estão todas as peças dele
    const alteraveis = doPedido.filter(podeAlterar);
    return (
      <li key={numero} className="overflow-hidden rounded-xl border border-slate-300 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-100 px-4 py-3">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 font-bold">
              Pedido nº {numero}
              <Etiqueta finalidade={primeiro.finalidade} />
            </h3>
            <p className="text-sm text-slate-700">
              {primeiro.loja} • {primeiro.quem_pediu} •{' '}
              {primeiro.canal === 'whatsapp' && 'WhatsApp • '}
              {new Date(primeiro.criado_em).toLocaleDateString('pt-BR')} • {doPedido.length} peça(s)
            </p>
            {primeiro.observacao && (
              <p className="text-sm text-slate-700">Recado: {primeiro.observacao}</p>
            )}
            {cabecalho && <HistoricoDoPedido alteracoes={cabecalho.alteracoes} />}
          </div>
          {aberto && cabecalho && alterando !== numero && (
            <button
              disabled={ocupado}
              onClick={() => setAlterando(numero)}
              aria-label={`Alterar o pedido ${numero}`}
              className={`${BOTAO} border border-orange-600 bg-white text-orange-700 hover:bg-orange-50`}
            >
              Alterar pedido
            </button>
          )}
        </div>
        {cabecalho && alterando === numero ? (
          <div className="p-4">
            <AlterarPedido
              id={cabecalho.id}
              itens={alteraveis.map((i) => ({
                id: i.item_id,
                nome: i.nome ?? i.codigo,
                codigo: i.codigo,
                quantidade: i.quantidade,
              }))}
              aoSalvar={fecharAlteracao}
              aoFechar={fecharAlteracao}
            />
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">{doPedido.map(linhaDoPedido)}</ul>
        )}
      </li>
    );
  };

  const listaDePedidos = (
    <>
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
        ) : !recebe ? (
          listaDePedidos
        ) : (
          <>
            <div
              role="group"
              aria-label="O que mostrar"
              className="mb-5 flex border-b border-slate-300"
            >
              {(
                [
                  ['pedidos', `Pedidos (${abertos.length})`],
                  ['compra', `Lista de compra (${compras.length})`],
                ] as const
              ).map(([valor, titulo]) => (
                <button
                  key={valor}
                  onClick={() => setAba(valor)}
                  aria-pressed={aba === valor}
                  className={`-mb-px border-b-2 px-4 py-2 font-semibold ${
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
              {listaDePedidos}
            </div>
            <div hidden={aba !== 'compra'}>
              <ArquivoDaFabrica
                itens={itens}
                finalidade={filtro}
                ocupado={ocupado}
                aoPedir={(alvos) => resolver('comprar', alvos)}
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
            </div>
          </>
        )}
      </div>
    </main>
  );
}
