'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, ChevronRight, Clock, Copy, Link2, Search } from 'lucide-react';
import {
  AvisoDeEnvio,
  Orcamento,
  StatusOrcamento,
  avisoDeEnvio,
  formatarData,
  formatarMoeda,
  quantidadeAtendida,
  semPreco,
  situacaoDoOrcamento,
  textoDaSolicitacaoDePreco,
  totalDoOrcamento,
} from '@/lib/orcamento';
import { supabase } from '@/lib/supabase';
import { useAgora } from '@/lib/useAgora';

const FILTROS: { titulo: string; status: StatusOrcamento[]; soSemPreco?: boolean }[] = [
  { titulo: 'Em andamento', status: ['pendente', 'enviado'] },
  { titulo: 'Solicitações de preço', status: ['pendente', 'enviado'], soSemPreco: true },
  { titulo: 'Pedidos', status: ['vendido'] },
  { titulo: 'Não fecharam', status: ['nao_vendido'] },
];
const LIMITE = 200;
const URGENCIA = { vencido: 0, vencendo: 1 };

export default function OrcamentosPage() {
  const [orcamentos, setOrcamentos] = useState<Orcamento[]>([]);
  const [filtro, setFiltro] = useState(0);
  const [busca, setBusca] = useState('');
  const [linkCopiado, setLinkCopiado] = useState(false);
  const [listaCopiada, setListaCopiada] = useState(false);
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando');

  const agora = useAgora();

  useEffect(() => {
    let cancelado = false;
    async function carregar() {
      if (!supabase) return setSituacao('erro');
      setSituacao('carregando');
      const { status, soSemPreco } = FILTROS[filtro];
      let consulta = supabase
        .from('orcamentos')
        .select(soSemPreco ? '*, orcamento_itens!inner(*)' : '*, orcamento_itens(*)')
        .in('status', status);
      // Traz só as peças que esperam preço, e só os orçamentos que têm alguma
      if (soSemPreco)
        consulta = consulta
          .is('orcamento_itens.preco_unitario_cotado', null)
          .neq('orcamento_itens.conferencia', 'nao_tem');
      const { data, error } = await consulta
        .order('created_at', { ascending: false })
        .limit(LIMITE)
        .returns<Orcamento[]>();
      if (cancelado) return;
      setOrcamentos(data ?? []);
      setSituacao(error ? 'erro' : 'pronto');
    }
    carregar();
    return () => {
      cancelado = true;
    };
  }, [filtro]);

  async function copiarLinkDoCliente() {
    const link = `${window.location.origin}/solicitar-orcamento`;
    try {
      await navigator.clipboard.writeText(link);
      setLinkCopiado(true);
      setTimeout(() => setLinkCopiado(false), 2500);
    } catch {
      window.open(link, '_blank', 'noopener');
    }
  }

  const visiveis = useMemo(() => {
    const termo = busca.toLowerCase().trim();
    const urgencia = (aviso: AvisoDeEnvio | null) => (aviso ? URGENCIA[aviso.nivel] : 2);
    return orcamentos
      .filter((o) =>
        `${o.numero} ${o.cliente_nome ?? ''} ${o.cliente_whatsapp ?? ''} ${o.equipamento ?? ''}`
          .toLowerCase()
          .includes(termo)
      )
      .map((o) => ({ o, aviso: avisoDeEnvio(o, agora) }))
      .sort((a, b) => urgencia(a.aviso) - urgencia(b.aviso));
  }, [orcamentos, busca, agora]);

  const soSemPreco = FILTROS[filtro].soSemPreco;

  async function copiarSolicitacao() {
    const itens = visiveis.flatMap(({ o }) => o.orcamento_itens.filter(semPreco));
    try {
      await navigator.clipboard.writeText(textoDaSolicitacaoDePreco(itens));
      setListaCopiada(true);
      setTimeout(() => setListaCopiada(false), 2500);
    } catch {
      window.alert('Não foi possível copiar. Selecione os códigos na lista e copie.');
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold tracking-tight">Orçamentos</h1>
          <button
            onClick={copiarLinkDoCliente}
            className="inline-flex items-center gap-2 bg-white text-orange-700 hover:bg-orange-50 font-semibold px-4 py-2 rounded-lg text-sm transition"
          >
            {linkCopiado ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
            {linkCopiado ? 'Link copiado' : 'Copiar link para o cliente'}
          </button>
        </div>
      </header>

      <section className="max-w-5xl mx-auto px-4 py-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para o catálogo
        </Link>

        <div className="flex flex-wrap gap-2 mb-4">
          {FILTROS.map((f, i) => (
            <button
              key={f.titulo}
              onClick={() => setFiltro(i)}
              aria-pressed={i === filtro}
              className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
                i === filtro
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
              }`}
            >
              {f.titulo}
            </button>
          ))}
        </div>

        <div className="relative mb-4">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar orçamento"
            placeholder="Buscar por número, cliente ou máquina..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        {situacao === 'carregando' ? (
          <p className="text-slate-500 text-center py-12">Carregando orçamentos...</p>
        ) : situacao === 'erro' ? (
          <p role="alert" className="text-red-700 text-center py-12">
            Não foi possível carregar os orçamentos. Confira a internet e abra a página de novo.
          </p>
        ) : visiveis.length === 0 ? (
          <p className="text-slate-600 text-center py-12">
            {busca
              ? 'Nenhum orçamento encontrado.'
              : soSemPreco
                ? 'Nenhuma peça esperando preço.'
                : 'Nenhum orçamento aqui ainda.'}
          </p>
        ) : (
          <>
            {soSemPreco && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Peças sob consulta que esperam preço. Abra o orçamento para digitar o valor.
                </p>
                <button
                  onClick={copiarSolicitacao}
                  className="inline-flex items-center gap-2 bg-white border border-slate-300 hover:border-orange-400 font-semibold px-4 py-2 rounded-lg text-sm transition"
                >
                  <Copy className="w-4 h-4" />
                  {listaCopiada ? 'Copiado' : 'Copiar lista para pedir preço'}
                </button>
              </div>
            )}
            <ul className="space-y-2">
              {visiveis.map(({ o, aviso }) => {
                const { texto, cor } = situacaoDoOrcamento(o);
                const sobConsulta = o.orcamento_itens.filter(semPreco);
                return (
                  <li key={o.id}>
                    <Link
                      href={`/orcamento?id=${o.id}`}
                      className={`bg-white border rounded-xl p-4 flex items-center gap-3 ${
                        aviso?.nivel === 'vencido'
                          ? 'border-red-600 hover:border-red-700'
                          : aviso
                            ? 'border-yellow-400 hover:border-yellow-500'
                            : 'border-slate-200 hover:border-orange-300'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold">Nº {o.numero}</span>
                          {!soSemPreco && (
                            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${cor}`}>
                              {texto}
                            </span>
                          )}
                          {!soSemPreco && sobConsulta.length > 0 && (
                            <span className="text-xs font-semibold text-amber-900">
                              {sobConsulta.length === 1
                                ? '1 peça sem preço'
                                : `${sobConsulta.length} peças sem preço`}
                            </span>
                          )}
                          {aviso && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${aviso.cor}`}
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              {aviso.texto}
                            </span>
                          )}
                          {o.origem === 'cliente' && (
                            <span className="text-xs text-slate-500">enviado pelo cliente</span>
                          )}
                        </div>
                        <div className="text-sm text-slate-800 mt-1 truncate">{o.cliente_nome}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {[formatarData(o.created_at), o.unidade, o.equipamento]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                        {soSemPreco && (
                          <ul className="mt-2 space-y-1 text-sm">
                            {sobConsulta.map((i) => (
                              <li key={i.id}>
                                <span className="font-mono text-xs font-semibold text-orange-700">
                                  {i.codigo}
                                </span>{' '}
                                {i.nome} • <strong>{quantidadeAtendida(i)} un.</strong>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {!soSemPreco && (
                        <span className="font-semibold whitespace-nowrap">
                          {formatarMoeda(totalDoOrcamento(o.orcamento_itens))}
                        </span>
                      )}
                      <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {orcamentos.length === LIMITE && (
          <p className="text-xs text-slate-500 text-center mt-4">
            Mostrando os {LIMITE} orçamentos mais recentes.
          </p>
        )}
      </section>
    </main>
  );
}
