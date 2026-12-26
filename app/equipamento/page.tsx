'use client';

import { Suspense, useEffect, useMemo, useState, MouseEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import CampoQuantidade from '@/components/CampoQuantidade';
import Logo from '@/components/Logo';
import SalvarOrcamento from '@/components/SalvarOrcamento';
import { precoDoCadastro } from '@/lib/orcamento';
import { linkDoCatalogo, nomeDaMarca, nomeDoTipo, principalPrimeiro } from '@/lib/catalogo';
import { useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import LevarParaOficina from '@/components/LevarParaOficina';
import {
  ArrowLeft,
  Search,
  Phone,
  Layers,
  ShoppingCart,
  Plus,
  Trash2,
  X,
  Check,
  MapPin,
} from 'lucide-react';

interface Equipamento {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
  descricao: string | null;
}

interface VistaExplodida {
  id: string;
  equipamento_id: string;
  titulo: string;
  ordem: number;
  imagem_url: string;
}

interface Peca {
  id: string;
  marca: string;
  codigo_fabricante: string;
  nome: string;
  numero_item?: string | null;
  imagem_url?: string | null;
  sku_infopoint?: string | null;
  preco_referencia?: number | null;
  estoque_cache?: number | null;
  // Lugar da peça na prateleira da matriz
  endereco_estoque?: string | null;
}

interface Hotspot {
  id: string;
  vista_id: string;
  peca_id: string;
  pos_x: number;
  pos_y: number;
  label?: string | null;
}

interface ItemOrcamento {
  peca: Peca;
  quantidade: number;
  numero?: string;
}

const COLUNAS_PECA =
  'id, marca, codigo_fabricante, nome, numero_item, imagem_url, sku_infopoint, preco_referencia, estoque_cache, endereco_estoque';

function formatarMoeda(valor: number) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Aceita "2", "10", "1-5" e "s/nº"; sem número vai para o fim
function compararNumeros(a: string, b: string) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return a.localeCompare(b, 'pt-BR', { numeric: true });
}

function EquipamentoConteudo() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';
  // Quem vem de uma OS da oficina não preenche dados de venda: a OS já identifica o serviço
  const loja = useLoja();
  const vindoDaOs = Boolean(loja && searchParams.get('os'));

  const [equipamento, setEquipamento] = useState<Equipamento | null>(null);
  const [vistas, setVistas] = useState<VistaExplodida[]>([]);
  const [vistaAtiva, setVistaAtiva] = useState<VistaExplodida | null>(null);
  const [pecas, setPecas] = useState<Peca[]>([]);
  const [pecasDaMarca, setPecasDaMarca] = useState<Peca[]>([]);
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [carregandoVista, setCarregandoVista] = useState(false);
  const [buscaPeca, setBuscaPeca] = useState('');
  const [carregando, setCarregando] = useState(true);

  const [itensOrcamento, setItensOrcamento] = useState<ItemOrcamento[]>([]);
  const [mostrarOrcamento, setMostrarOrcamento] = useState(false);

  const [modoMapeamento, setModoMapeamento] = useState(false);
  const [pecaParaMapear, setPecaParaMapear] = useState('');
  const [labelParaMapear, setLabelParaMapear] = useState('');
  const [avisoToast, setAvisoToast] = useState('');
  const [lista, setLista] = useState<Equipamento[]>([]);

  function mostrarAviso(msg: string) {
    setAvisoToast(msg);
    setTimeout(() => setAvisoToast(''), 2500);
  }

  useEffect(() => {
    async function carregarDados() {
      if (!supabase) {
        setCarregando(false);
        return;
      }

      // Link sem ?id= : busca os equipamentos para a pessoa escolher
      if (!id) {
        const { data: todos } = await supabase
          .from('equipamentos')
          .select('*')
          .eq('ativo', true);
        if (todos) setLista(principalPrimeiro(todos as Equipamento[]));
        setCarregando(false);
        return;
      }

      const { data: eq } = await supabase
        .from('equipamentos')
        .select('*')
        .eq('id', id)
        .single();

      if (eq) {
        setEquipamento(eq);

        const { data: vs } = await supabase
          .from('vistas_explodidas')
          .select('*')
          .eq('equipamento_id', eq.id)
          .order('ordem', { ascending: true });

        if (vs && vs.length > 0) {
          setVistas(vs);
          setVistaAtiva(vs[0]);
        }

        // Só as peças ligadas aos pontos das vistas desta máquina. As peças são
        // compartilhadas entre máquinas, então filtrar pela marca mistura tudo.
        const { data: ps } = await supabase
          .from('pecas')
          .select(`${COLUNAS_PECA}, vista_hotspots!inner(vistas_explodidas!inner())`)
          .eq('vista_hotspots.vistas_explodidas.equipamento_id', eq.id)
          .order('codigo_fabricante', { ascending: true })
          .returns<Peca[]>();

        if (ps) setPecas(ps);
      }

      setCarregando(false);
    }
    carregarDados();
  }, [id]);

  useEffect(() => {
    // Evita que a resposta atrasada de uma aba apareça depois de trocar para outra
    let cancelado = false;
    async function carregarHotspots() {
      setHotspots([]);
      if (!supabase || !vistaAtiva) return;
      setCarregandoVista(true);
      const { data } = await supabase
        .from('vista_hotspots')
        .select('*')
        .eq('vista_id', vistaAtiva.id);

      if (cancelado) return;
      if (data) setHotspots(data);
      setCarregandoVista(false);
    }
    carregarHotspots();
    return () => {
      cancelado = true;
    };
  }, [vistaAtiva]);

  // O modo mapear precisa de todas as peças da marca, porque serve para ligar
  // à máquina peças que ainda não estão em nenhuma vista dela.
  useEffect(() => {
    async function carregarPecasDaMarca() {
      if (!supabase || !modoMapeamento || !equipamento) return;
      const { data } = await supabase
        .from('pecas')
        .select(COLUNAS_PECA)
        .ilike('marca', equipamento.marca)
        .order('codigo_fabricante', { ascending: true })
        .returns<Peca[]>();

      if (data) setPecasDaMarca(data);
    }
    carregarPecasDaMarca();
  }, [modoMapeamento, equipamento]);

  // A mesma peça pode ter mais de um número na vista: junta todos ("8, 9")
  const numeroPorPeca = useMemo(() => {
    const numeros: Record<string, string[]> = {};
    for (const h of hotspots) {
      const lista = (numeros[h.peca_id] ??= []);
      if (h.label && !lista.includes(h.label)) lista.push(h.label);
    }
    const mapa: Record<string, string> = {};
    for (const [pecaId, lista] of Object.entries(numeros)) {
      mapa[pecaId] = lista.sort(compararNumeros).join(', ');
    }
    return mapa;
  }, [hotspots]);

  // Só as peças da vista (aba) selecionada, na ordem dos números do desenho
  const pecasDaVista = useMemo(
    () =>
      pecas
        .filter((p) => p.id in numeroPorPeca)
        .sort((a, b) => compararNumeros(numeroPorPeca[a.id], numeroPorPeca[b.id])),
    [pecas, numeroPorPeca]
  );

  const pecasFiltradas = useMemo(() => {
    const termo = buscaPeca.toLowerCase().trim();
    if (!termo) return pecasDaVista;
    return pecasDaVista.filter((p) => {
      const num = (numeroPorPeca[p.id] || p.numero_item || '').toLowerCase();
      return (
        p.nome.toLowerCase().includes(termo) ||
        p.codigo_fabricante.toLowerCase().includes(termo) ||
        (p.sku_infopoint ?? '').toLowerCase().includes(termo) ||
        num.includes(termo)
      );
    });
  }, [pecasDaVista, buscaPeca, numeroPorPeca]);

  function adicionarAoOrcamento(peca: Peca) {
    setItensOrcamento((prev) => {
      const existente = prev.find((item) => item.peca.id === peca.id);
      if (existente) {
        return prev.map((item) =>
          item.peca.id === peca.id
            ? { ...item, quantidade: item.quantidade + 1 }
            : item
        );
      }
      return [...prev, { peca, quantidade: 1, numero: numeroPorPeca[peca.id] }];
    });
    const destino = precoDoCadastro(peca) || vindoDaOs ? 'Incluído' : 'Na solicitação de preço';
    mostrarAviso(`${destino}: ${peca.codigo_fabricante} - ${peca.nome}`);
  }

  function alterarQuantidade(pecaId: string, quantidade: number) {
    setItensOrcamento((prev) =>
      prev
        .map((item) => (item.peca.id === pecaId ? { ...item, quantidade } : item))
        .filter((item) => item.quantidade > 0)
    );
  }

  function removerItem(pecaId: string) {
    setItensOrcamento((prev) => prev.filter((item) => item.peca.id !== pecaId));
  }

  function quantidadeNoOrcamento(pecaId: string) {
    const item = itensOrcamento.find((i) => i.peca.id === pecaId);
    return item ? item.quantidade : 0;
  }

  async function aoClicarNaImagem(e: MouseEvent<HTMLDivElement>) {
    if (!modoMapeamento || !supabase || !vistaAtiva || !pecaParaMapear) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
    const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));

    const { data, error } = await supabase
      .from('vista_hotspots')
      .insert({
        vista_id: vistaAtiva.id,
        peca_id: pecaParaMapear,
        pos_x: x,
        pos_y: y,
        label: labelParaMapear || null,
      })
      .select()
      .single();

    if (!error && data) {
      setHotspots((prev) => [...prev, data]);
      const mapeada = pecasDaMarca.find((p) => p.id === data.peca_id);
      if (mapeada) {
        setPecas((prev) =>
          prev.some((p) => p.id === mapeada.id) ? prev : [...prev, mapeada]
        );
      }
      mostrarAviso(`Ponto salvo na foto (${x}%, ${y}%)`);
    } else {
      mostrarAviso('Erro ao salvar ponto. Verifique as colunas de vista_hotspots.');
    }
  }

  const totalUnidades = itensOrcamento.reduce((acc, i) => acc + i.quantidade, 0);
  const itensComPreco = itensOrcamento.filter((i) => precoDoCadastro(i.peca));
  // Sob consulta: ficam fora da soma, na solicitação de preço
  const itensSemPreco = itensOrcamento.filter((i) => !precoDoCadastro(i.peca));
  const possuiAlgumPreco = itensComPreco.length > 0;
  const valorTotalGeral = itensComPreco.reduce(
    (acc, i) => acc + (precoDoCadastro(i.peca) ?? 0) * i.quantidade,
    0
  );

  function cartaoDoItem({ peca, quantidade, numero }: ItemOrcamento) {
    const unit = precoDoCadastro(peca);
    const num = numero || peca.numero_item;
    return (
      <div
        key={peca.id}
        className="border border-slate-200 bg-white rounded-xl p-3 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {peca.imagem_url && (
              <img
                src={peca.imagem_url}
                alt={peca.nome}
                className="w-10 h-10 object-contain rounded border border-slate-200 bg-white shrink-0"
              />
            )}
            <div>
              <div className="font-mono text-xs font-semibold text-orange-700">
                {num ? `Nº ${num} • ` : ''}
                {peca.codigo_fabricante}
              </div>
              <div className="text-sm font-medium text-slate-900">{peca.nome}</div>
            </div>
          </div>
          <button
            onClick={() => removerItem(peca.id)}
            className="text-slate-400 hover:text-red-600 p-1"
            title="Remover item"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <CampoQuantidade
            nome={peca.nome}
            quantidade={quantidade}
            aoMudar={(nova) => alterarQuantidade(peca.id, nova)}
          />

          <div className="text-right text-xs">
            <div className="text-slate-500">
              Unit: {unit ? formatarMoeda(unit) : 'Sob consulta'}
            </div>
            <div className="font-bold text-slate-900">
              {unit ? formatarMoeda(unit * quantidade) : '—'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const marca = nomeDaMarca(equipamento?.marca ?? '');
  const tipo = nomeDoTipo(equipamento?.categoria ?? '');

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      {avisoToast && (
        <div className="fixed top-4 right-4 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-lg shadow-lg">
          {avisoToast}
        </div>
      )}

      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-xl font-bold tracking-tight">Catálogo de Peças</h1>
              <p className="text-orange-100 text-xs">
                Taguatinga • Planaltina • Núcleo Bandeirante • Distribuidora
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMostrarOrcamento(true)}
              className="inline-flex items-center justify-center gap-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <ShoppingCart className="w-4 h-4" />
              Orçamento ({totalUnidades})
            </button>
            <a
              href="https://wa.me/5561996539692"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-white text-orange-700 font-semibold px-4 py-2 rounded-lg text-sm hover:bg-orange-50 transition"
            >
              <Phone className="w-4 h-4" />
              WhatsApp
            </a>
          </div>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 py-6">
        <Link
          href={equipamento ? linkDoCatalogo('/', marca, tipo) : '/'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          {equipamento ? `Voltar para ${tipo}` : 'Voltar para o catálogo'}
        </Link>

        {carregando ? (
          <p className="text-slate-500 text-center py-12">Carregando vistas e peças...</p>
        ) : !id && lista.length > 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900 mb-3">Escolha o equipamento</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {lista.map((item) => (
                <Link
                  key={item.id}
                  href={`/equipamento?id=${item.id}`}
                  className="border border-slate-200 rounded-lg p-3 hover:border-orange-300"
                >
                  <div className="text-xs font-semibold uppercase text-orange-600">
                    {item.marca} • {item.categoria}
                  </div>
                  <div className="font-bold text-slate-900">{item.modelo}</div>
                </Link>
              ))}
            </div>
          </div>
        ) : !equipamento ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
            <p className="text-slate-600">Equipamento não encontrado.</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <nav aria-label="Onde estou" className="flex flex-wrap gap-x-2 text-sm font-semibold text-orange-700">
                <Link href={linkDoCatalogo('/', marca)} className="hover:underline">
                  {marca}
                </Link>
                <span aria-hidden="true">›</span>
                <Link href={linkDoCatalogo('/', marca, tipo)} className="hover:underline">
                  {tipo}
                </Link>
              </nav>
              <h2 className="text-2xl font-bold text-slate-900 mt-1">{equipamento.modelo}</h2>
              {equipamento.descricao && (
                <p className="text-sm text-slate-600 mt-1">{equipamento.descricao}</p>
              )}
            </div>

            {vistas.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center">
                <Layers className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-slate-600 text-sm">
                  Nenhuma vista explodida cadastrada para este equipamento ainda.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <h3 className="text-base font-bold text-slate-900">Vistas Explodidas</h3>
                  <button
                    onClick={() => setModoMapeamento((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      modoMapeamento
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {modoMapeamento ? 'Sair do modo mapear foto' : 'Mapear cliques na foto'}
                  </button>
                </div>

                {modoMapeamento && (
                  <div className="mb-4 p-3 rounded-lg bg-orange-50 border border-orange-200 flex flex-col sm:flex-row gap-2 sm:items-center">
                    <select
                      value={pecaParaMapear}
                      onChange={(e) => setPecaParaMapear(e.target.value)}
                      className="flex-1 text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                    >
                      <option value="">1. Escolha a peça para vincular...</option>
                      {pecasDaMarca.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.codigo_fabricante} — {p.nome}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={labelParaMapear}
                      onChange={(e) => setLabelParaMapear(e.target.value)}
                      placeholder="Nº na foto (ex: 15)"
                      className="w-full sm:w-36 text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                    />
                    <span className="text-[11px] text-orange-800 font-medium">
                      2. Clique no número da imagem abaixo
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 mb-4">
                  {vistas.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setVistaAtiva(v)}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
                        vistaAtiva?.id === v.id
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-orange-300'
                      }`}
                    >
                      {v.ordem}. {v.titulo}
                    </button>
                  ))}
                </div>

                {vistaAtiva && (
                  <div className="border border-slate-200 rounded-lg bg-white overflow-auto p-2">
                    <div
                      className={`relative w-full min-w-[700px] max-w-4xl mx-auto ${
                        modoMapeamento && pecaParaMapear ? 'cursor-crosshair' : ''
                      }`}
                      onClick={aoClicarNaImagem}
                    >
                      <img
                        src={vistaAtiva.imagem_url}
                        alt={vistaAtiva.titulo}
                        className="w-full h-auto block select-none"
                      />
                      {hotspots.map((h) => {
                        const peca = pecas.find((p) => p.id === h.peca_id);
                        if (!peca) return null;
                        const qtd = quantidadeNoOrcamento(peca.id);
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              adicionarAoOrcamento(peca);
                            }}
                            style={{ left: `${h.pos_x}%`, top: `${h.pos_y}%` }}
                            title={`Incluir no orçamento: ${peca.codigo_fabricante} - ${peca.nome}`}
                            aria-label={`Nº ${h.label}: ${peca.codigo_fabricante} - ${peca.nome}`}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 transition hover:scale-125 ${
                              qtd > 0
                                ? 'border-emerald-600 bg-emerald-500/40'
                                : 'border-orange-500 bg-orange-400/10 hover:bg-orange-400/40'
                            }`}
                          >
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Peças{vistaAtiva ? ` — ${vistaAtiva.titulo}` : ''} ({pecasFiltradas.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Clique no número da foto, no código de fábrica ou no botão para incluir no
                    orçamento.
                  </p>
                </div>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={buscaPeca}
                    onChange={(e) => setBuscaPeca(e.target.value)}
                    placeholder="Filtrar por nº, código ou nome..."
                    className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              {pecasFiltradas.length === 0 && (
                <p className="text-slate-600 text-sm text-center py-6">
                  {carregandoVista
                    ? 'Carregando peças...'
                    : pecas.length === 0
                      ? 'Nenhuma peça cadastrada para este equipamento ainda.'
                      : pecasDaVista.length === 0
                        ? 'Nenhuma peça cadastrada nesta parte ainda.'
                        : 'Nenhuma peça desta parte corresponde ao filtro.'}
                </p>
              )}

              <div className={pecasFiltradas.length === 0 ? 'hidden' : 'overflow-x-auto'}>
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold whitespace-nowrap text-center">
                        Nº Peça
                      </th>
                      <th className="hidden sm:table-cell py-2 pr-4 font-semibold whitespace-nowrap">
                        Código
                        <span className="block text-[11px] font-normal">Infopoint</span>
                      </th>
                      <th className="py-2 pr-4 font-semibold whitespace-nowrap">
                        Código de Fábrica
                      </th>
                      <th className="py-2 pr-4 font-semibold">Descrição</th>
                      <th className="py-2 pr-4 font-semibold text-right whitespace-nowrap">
                        Preço
                      </th>
                      <th className="hidden sm:table-cell py-2 pr-4 font-semibold text-right whitespace-nowrap">
                        Estoque
                        <span className="block text-[11px] font-normal">matriz</span>
                      </th>
                      <th className="hidden sm:table-cell py-2 pr-4 font-semibold whitespace-nowrap">
                        Endereço
                        <span className="block text-[11px] font-normal">matriz</span>
                      </th>
                      <th className="py-2 font-semibold text-right whitespace-nowrap">
                        Orçamento
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pecasFiltradas.map((p) => {
                      const qtd = quantidadeNoOrcamento(p.id);
                      const preco = precoDoCadastro(p);
                      // Na OS da oficina a peça sem preço entra na própria OS
                      const pedirPreco = !preco && !vindoDaOs;
                      // Sem código da Infopoint o banco guarda 0, mas o estoque é desconhecido
                      const estoque = p.sku_infopoint ? (p.estoque_cache ?? null) : null;
                      const corDoEstoque =
                        estoque === null
                          ? 'text-slate-500'
                          : estoque > 0
                            ? 'text-emerald-700'
                            : 'text-red-700';
                      const numPeca = numeroPorPeca[p.id] || p.numero_item || '—';
                      return (
                        <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="py-2 pr-3 text-center whitespace-nowrap">
                            <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                              {numPeca}
                            </span>
                          </td>
                          <td className="hidden sm:table-cell py-2.5 pr-4 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                            {p.sku_infopoint ?? (
                              <span
                                className="text-slate-500"
                                title="Peça não encontrada na Infopoint"
                              >
                                —
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 whitespace-nowrap">
                            <button
                              onClick={() => adicionarAoOrcamento(p)}
                              title="Clique para incluir esta peça no orçamento"
                              className="font-mono text-xs font-semibold text-orange-700 hover:text-orange-900 hover:underline"
                            >
                              {p.codigo_fabricante}
                            </button>
                            {/* No celular estas colunas ficariam fora da tela */}
                            <div className="sm:hidden mt-1 text-xs font-semibold text-slate-700">
                              Infopoint: {p.sku_infopoint ?? '—'}
                            </div>
                            <div className={`sm:hidden mt-1 text-xs font-semibold ${corDoEstoque}`}>
                              Estoque matriz: {estoque ?? '—'}
                            </div>
                            {p.endereco_estoque && (
                              <div className="sm:hidden text-xs font-semibold text-slate-700">
                                Endereço: {p.endereco_estoque}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-800">{p.nome}</td>
                          <td className="py-2.5 pr-4 text-right text-xs font-medium text-slate-700 whitespace-nowrap">
                            {preco ? formatarMoeda(preco) : 'Sob consulta'}
                          </td>
                          <td
                            className={`hidden sm:table-cell py-2.5 pr-4 text-right font-semibold whitespace-nowrap ${corDoEstoque}`}
                          >
                            {estoque ?? <span title="Peça não encontrada na Infopoint">—</span>}
                          </td>
                          <td className="hidden sm:table-cell py-2.5 pr-4 text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {p.endereco_estoque ?? (
                              <span className="text-slate-500" title="Sem endereço na Infopoint">
                                —
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <button
                              onClick={() => adicionarAoOrcamento(p)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                                qtd > 0
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : pedirPreco
                                    ? 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300'
                                    : 'bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200'
                              }`}
                            >
                              {qtd > 0 ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  {pedirPreco ? 'Preço a pedir' : 'No orçamento'} ({qtd})
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" />
                                  {pedirPreco ? 'Pedir preço' : 'Incluir'}
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      {totalUnidades > 0 && !mostrarOrcamento && (
        <div className="fixed bottom-4 left-4 right-4 z-40 max-w-2xl mx-auto">
          <div className="bg-slate-900 text-white rounded-xl shadow-lg px-4 py-3 flex items-center justify-between gap-4">
            <div className="text-sm">
              <span className="font-bold">{totalUnidades}</span>{' '}
              {totalUnidades === 1 ? 'item selecionado' : 'itens selecionados'}
              {possuiAlgumPreco && (
                <span className="text-slate-300 ml-2">
                  • {formatarMoeda(valorTotalGeral)}
                </span>
              )}
              {itensSemPreco.length > 0 && (
                <span className="block text-xs text-amber-300">
                  {itensSemPreco.length === 1
                    ? '1 peça sob consulta, fora da soma'
                    : `${itensSemPreco.length} peças sob consulta, fora da soma`}
                </span>
              )}
            </div>
            <button
              onClick={() => setMostrarOrcamento(true)}
              className="bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm px-4 py-2 rounded-lg transition inline-flex items-center gap-2"
            >
              <ShoppingCart className="w-4 h-4" />
              Ver orçamento
            </button>
          </div>
        </div>
      )}

      {mostrarOrcamento && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white w-full max-w-lg h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Orçamento de Peças</h3>
                {equipamento && (
                  <p className="text-xs text-slate-500">
                    {equipamento.marca} {equipamento.modelo}
                  </p>
                )}
              </div>
              <button
                onClick={() => setMostrarOrcamento(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {itensOrcamento.length === 0 ? (
                <div className="text-center py-12 text-slate-500 text-sm">
                  Nenhuma peça incluída ainda. Clique em um número na foto, no código de fábrica ou
                  em <strong>+ Incluir</strong>.
                </div>
              ) : (
                <div className="space-y-3">
                  {itensComPreco.map(cartaoDoItem)}
                  {itensSemPreco.length > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          {vindoDaOs ? 'Peças sob consulta' : 'Solicitação de preço'}
                        </h4>
                        <p className="text-xs text-slate-700">
                          Ficam fora da soma até o preço ser confirmado.
                        </p>
                      </div>
                      {itensSemPreco.map(cartaoDoItem)}
                    </div>
                  )}
                </div>
              )}
            </div>

            {itensOrcamento.length > 0 && (
              <div className="p-5 border-t border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">Total de itens</span>
                  <span className="font-semibold text-slate-900">{totalUnidades} un.</span>
                </div>
                <div className="flex items-center justify-between text-base">
                  <span className="font-bold text-slate-900">
                    Total
                    {itensSemPreco.length > 0 && possuiAlgumPreco && (
                      <span className="block text-xs font-normal text-slate-600">
                        Sem as peças sob consulta
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-orange-700">
                    {possuiAlgumPreco ? formatarMoeda(valorTotalGeral) : 'Sob consulta'}
                  </span>
                </div>
                {equipamento && !vindoDaOs && (
                  <SalvarOrcamento
                    equipamento={`${equipamento.marca} ${equipamento.modelo}`}
                    itens={itensOrcamento}
                    soPedirPreco={!possuiAlgumPreco}
                  />
                )}
                <LevarParaOficina
                  equipamento={equipamento}
                  itens={itensOrcamento.map((i) => ({ pecaId: i.peca.id, quantidade: i.quantidade }))}
                />
                {vindoDaOs && (
                  <Link
                    href={`/equipamento?id=${id}`}
                    replace
                    scroll={false}
                    className="block text-center text-sm font-medium text-slate-600 hover:text-orange-700"
                  >
                    Não é para esta OS? Fazer orçamento de venda
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default function EquipamentoPage() {
  return (
    <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
      <EquipamentoConteudo />
    </Suspense>
  );
}
