'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  BOTAO,
  CAMPO,
  Item,
  NUMERO_REPETIDO,
  Ordem,
  formatarCodigo,
  formatarMoeda,
  lerNumero,
  limparBusca,
  mesmoTexto,
} from './comum';

interface PecaEncontrada {
  id: string;
  codigo_fabricante: string;
  sku_infopoint: string | null;
  nome: string;
  preco_referencia: number | null;
}

interface Servico {
  codigo: string;
  descricao: string;
  nome: string | null;
  categoria: string | null;
  preco: number | null;
}

const COLUNAS_PECA = 'id, codigo_fabricante, sku_infopoint, nome, preco_referencia';

const BOTAO_INCLUIR =
  'inline-flex items-center gap-1 px-3 py-2 rounded-md text-xs font-semibold bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 disabled:opacity-60';

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Três formas de incluir: as revisões do tipo da máquina com um clique, a busca (peças do
// catálogo e serviços da Infopoint) e o item à mão, para o que não está em nenhum dos dois.
export default function IncluirItem({
  ordem,
  itens,
  aoIncluir,
}: {
  ordem: Ordem;
  itens: Item[];
  aoIncluir: () => void;
}) {
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [busca, setBusca] = useState('');
  const [pecas, setPecas] = useState<PecaEncontrada[] | null>(null);
  const [aMao, setAMao] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [preco, setPreco] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const termo = limparBusca(busca);
  const ordemId = ordem.id;

  // São poucas dezenas: carrega uma vez e procura aqui mesmo
  useEffect(() => {
    let cancelado = false;
    supabase
      ?.from('servicos')
      .select('codigo, descricao, nome, categoria, preco')
      .order('descricao')
      .returns<Servico[]>()
      .then(({ data }) => {
        if (!cancelado) setServicos(data ?? []);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const revisoes = ordem.maquina
    ? servicos.filter((s) => s.categoria && mesmoTexto(s.categoria, ordem.maquina))
    : [];
  const procurado = semAcento(termo).toUpperCase();
  const servicosAchados = servicos.filter(
    (s) =>
      s.codigo === termo ||
      (termo.length >= 3 &&
        semAcento(`${s.descricao} ${s.nome ?? ''}`).toUpperCase().includes(procurado))
  );

  useEffect(() => {
    setPecas(null);
    // O código da Infopoint é curto ("404"): procura por ele inteiro, com qualquer tamanho
    const porInfopoint = /^\d+$/.test(termo);
    const porTexto = termo.length >= 3;
    if (!porInfopoint && !porTexto) return;
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      const consultar = () => supabase!.from('pecas').select(COLUNAS_PECA);
      const [infopoint, texto] = await Promise.all([
        porInfopoint
          ? consultar().eq('sku_infopoint', termo).returns<PecaEncontrada[]>()
          : { data: [], error: null },
        porTexto
          ? consultar()
              .or(
                // O código vai como foi digitado e no formato da STIHL: cada fabricante escreve de um jeito
                [
                  `codigo_fabricante.ilike."%${termo}%"`,
                  `codigo_fabricante.ilike."%${formatarCodigo(termo)}%"`,
                  `nome.ilike."%${termo}%"`,
                ].join(',')
              )
              .order('codigo_fabricante')
              .limit(20)
              .returns<PecaEncontrada[]>()
          : { data: [], error: null },
      ]);
      if (cancelado) return;
      const falhou = infopoint.error || texto.error;
      setErro(falhou ? 'Não foi possível buscar as peças. Tente de novo.' : '');
      if (falhou) return;
      const exatas = infopoint.data ?? [];
      const outras = (texto.data ?? []).filter((p) => !exatas.some((e) => e.id === p.id));
      setPecas([...exatas, ...outras]);
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [termo]);

  async function incluirDoCatalogo(peca: PecaEncontrada) {
    if (!supabase || enviando) return;
    setEnviando(true);
    const { error } = await supabase.rpc('incluir_pecas_na_os', {
      p_ordem: ordemId,
      p_itens: [{ peca_id: peca.id, quantidade: 1 }],
    });
    setEnviando(false);
    setErro(error ? 'Não foi possível incluir a peça. Tente de novo.' : '');
    if (!error) aoIncluir();
  }

  async function incluirServico(servico: Servico) {
    if (!supabase || enviando) return;
    setEnviando(true);
    const { error } = await supabase.from('ordem_servico_itens').insert({
      ordem_id: ordemId,
      servico_codigo: servico.codigo,
      descricao: servico.nome ?? servico.descricao,
      preco_unitario: servico.preco,
    });
    setEnviando(false);
    setErro(
      !error
        ? ''
        : error.code === NUMERO_REPETIDO
          ? 'Este serviço já está na OS. Se precisar, mude a quantidade.'
          : 'Não foi possível incluir o serviço. Tente de novo.'
    );
    if (!error) aoIncluir();
  }

  async function incluirAMao(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    const qtd = lerNumero(quantidade);
    const valor = lerNumero(preco);
    if (!qtd || qtd <= 0) return setErro('Confira a quantidade.');
    if (preco.trim() && (valor === null || valor < 0)) return setErro('Confira o preço.');
    setEnviando(true);
    const { error } = await supabase.from('ordem_servico_itens').insert({
      ordem_id: ordemId,
      codigo: codigo.trim() || null,
      descricao: descricao.trim(),
      quantidade: qtd,
      preco_unitario: valor,
    });
    setEnviando(false);
    setErro(error ? 'Não foi possível incluir o item. Tente de novo.' : '');
    if (error) return;
    setCodigo('');
    setDescricao('');
    setQuantidade('1');
    setPreco('');
    aoIncluir();
  }

  return (
    <section
      id="incluir-na-os"
      className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm"
    >
      <h3 className="font-bold mb-3">Incluir peça ou serviço</h3>
      {revisoes.length > 0 && (
        <div className="mb-4">
          <p className="text-sm text-slate-600 mb-2">Mão de obra para esta máquina</p>
          <div className="flex flex-wrap gap-2">
            {revisoes.map((s) => {
              const incluida = itens.some((i) => i.servico_codigo === s.codigo);
              return (
                <button
                  key={s.codigo}
                  type="button"
                  disabled={enviando || incluida}
                  onClick={() => incluirServico(s)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold border ${
                    incluida
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-orange-50 hover:bg-orange-100 text-orange-800 border-orange-200'
                  }`}
                >
                  {incluida ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {s.nome ?? s.descricao}
                  <span className="font-normal">
                    {incluida ? 'incluída' : s.preco ? formatarMoeda(s.preco) : 'sem preço'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="relative">
        <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
        <input
          type="search"
          aria-label="Buscar peça ou serviço"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Código Infopoint, código do fabricante, nome da peça ou serviço..."
          className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
      </div>

      {pecas && (
        <ul className="mt-2 border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-72 overflow-y-auto">
          {pecas.length === 0 && servicosAchados.length === 0 && (
            <li className="p-3 text-sm text-slate-600">
              Nenhuma peça ou serviço encontrado. Use &quot;Digitar um item à mão&quot;.
            </li>
          )}
          {servicosAchados.map((s) => (
            <li key={s.codigo} className="flex items-center gap-3 px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs font-semibold text-orange-700">
                  Infopoint {s.codigo} • Serviço
                </div>
                <div className="text-sm">{s.nome ?? s.descricao}</div>
              </div>
              <span className="text-xs text-slate-600 whitespace-nowrap">
                {s.preco ? formatarMoeda(s.preco) : 'Sob consulta'}
              </span>
              <button
                type="button"
                disabled={enviando}
                onClick={() => incluirServico(s)}
                aria-label={`Incluir ${s.codigo} ${s.nome ?? s.descricao}`}
                className={BOTAO_INCLUIR}
              >
                <Plus className="w-3.5 h-3.5" />
                Incluir
              </button>
            </li>
          ))}
          {pecas.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs font-semibold text-orange-700">
                  {p.sku_infopoint && `Infopoint ${p.sku_infopoint} • `}
                  {p.codigo_fabricante}
                </div>
                <div className="text-sm">{p.nome}</div>
              </div>
              <span className="text-xs text-slate-600 whitespace-nowrap">
                {p.preco_referencia ? formatarMoeda(p.preco_referencia) : 'Sob consulta'}
              </span>
              <button
                type="button"
                disabled={enviando}
                onClick={() => incluirDoCatalogo(p)}
                aria-label={`Incluir ${p.codigo_fabricante} ${p.nome}`}
                className={BOTAO_INCLUIR}
              >
                <Plus className="w-3.5 h-3.5" />
                Incluir
              </button>
            </li>
          ))}
        </ul>
      )}

      {aMao ? (
        <form onSubmit={incluirAMao} className="mt-4 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <label className="text-sm font-medium text-slate-700 col-span-2">
            Código (se tiver)
            <input value={codigo} onChange={(e) => setCodigo(e.target.value)} className={CAMPO} />
          </label>
          <label className="text-sm font-medium text-slate-700 col-span-2 sm:col-span-4">
            Descrição
            <input
              required
              pattern=".*\S.*"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Mão de obra"
              className={CAMPO}
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Quantidade
            <input
              required
              inputMode="decimal"
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
              className={CAMPO}
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Preço unitário
            <input
              inputMode="decimal"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              placeholder="0,00"
              className={CAMPO}
            />
          </label>
          <button type="submit" disabled={enviando} className={`${BOTAO} col-span-2 h-[46px]`}>
            <Plus className="w-4 h-4" />
            Incluir item
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAMao(true)}
          className="mt-3 text-left text-sm font-semibold text-orange-700 hover:underline"
        >
          Digitar um item à mão (o que não aparece na busca)
        </button>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
        </p>
      )}
    </section>
  );
}
