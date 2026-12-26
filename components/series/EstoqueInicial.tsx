'use client';

import { ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import { LOJAS, useLoja } from '@/lib/lojas';
import {
  Aba,
  Colunas,
  LINHAS_DE_PRODUTO,
  LOJA_INDEFINIDA,
  Modo,
  abrirAba,
  lerAbas,
  lerSinais,
  linhaDoModelo,
  nomesDasColunas,
  separarCores,
} from '@/lib/planilha';
import { supabase } from '@/lib/supabase';
import { Maquina, Registro, baixarPlanilha, buscarModelos, mensagemDeErro } from './comum';
import { CampoQuem } from './Pessoas';
import { CaixaDeRepetidas, consultarRegistros } from './Repetidas';

const CHAVE_QUEM = 'cial-series-quem';
const MOSTRAR = 200;
const rotulo = 'block text-sm font-medium text-slate-700';
const bloco = 'bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4';

type Resultado =
  | 'SEM NOTA DE ENTRADA'
  | 'MODELO DIFERENTE'
  | 'FALTA REGISTRAR ENTRADA'
  | 'OUTRA LOJA'
  | 'JÁ SAIU'
  | 'TROCA DE CHASSI'
  | 'CONFERE';

export interface Linha {
  id: string;
  serie: string;
  modelo: string | null;
  unidade: string | null;
  nf_numero: string | null;
  data: string | null;
  observacao: string | null;
  // O que a cor da célula dizia no Excel
  cor: string | null;
  arquivo: string;
  quem: string;
  situacao: Maquina['situacao'] | null;
  unidade_plataforma: string | null;
  nf_entrada: string | null;
  plaqueta: string | null;
  modelo_fonte: string | null;
  resultado: Resultado;
}

export interface Comparacao {
  linhas: Linha[];
  fora: { serie: string; modelo: string; unidade: string }[];
}

export interface Gravacao {
  arquivo: string;
  quem: string;
  em: string;
  total: number;
}

// Vazio ou só números: a coluna do modelo foi lida errada ou está em branco
export const semModeloValido = (l: { modelo: string | null }) => !/[A-Z]/i.test(l.modelo ?? '');

// Quantas séries tem cada observação de cor, as da legenda primeiro. Uma série pode ter mais de uma.
export function contarCores(lista: { cor: string | null }[]) {
  const totais = new Map<string, number>();
  lista.forEach((l) => separarCores(l.cor).forEach((c) => totais.set(c, (totais.get(c) ?? 0) + 1)));
  return Array.from(totais, ([cor, total]) => ({ cor, total })).sort(
    (a, b) => Number(a.cor.endsWith('sem legenda')) - Number(b.cor.endsWith('sem legenda')) || b.total - a.total
  );
}

export const quando = (em: string) =>
  new Date(em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const RESULTADOS: { valor: Resultado; texto: string; cor: string }[] = [
  { valor: 'SEM NOTA DE ENTRADA', texto: 'Sem nota de entrada', cor: 'bg-amber-50 border-amber-500 text-amber-900' },
  { valor: 'MODELO DIFERENTE', texto: 'Modelo diferente', cor: 'bg-red-50 border-red-600 text-red-900' },
  { valor: 'FALTA REGISTRAR ENTRADA', texto: 'Tem nota, falta a entrada', cor: 'bg-amber-50 border-amber-500 text-amber-900' },
  { valor: 'OUTRA LOJA', texto: 'Está em outra loja', cor: 'bg-amber-50 border-amber-500 text-amber-900' },
  { valor: 'JÁ SAIU', texto: 'Já saiu do estoque', cor: 'bg-red-50 border-red-600 text-red-900' },
  { valor: 'TROCA DE CHASSI', texto: 'Troca de chassi', cor: 'bg-purple-50 border-purple-600 text-purple-900' },
  { valor: 'CONFERE', texto: 'Confere', cor: 'bg-emerald-50 border-emerald-600 text-emerald-900' },
];
const FORA = 'FORA';
const SEM_MODELO = 'SEM MODELO';

// "NF 001.234" e "1234" são a mesma nota
const soNumeros = (nf: string | null) => (nf ?? '').replace(/\D/g, '').replace(/^0+/, '');

function explicar(l: Linha) {
  const naPlataforma = l.situacao === 'em_estoque' ? `Em estoque na plataforma em ${l.unidade_plataforma}. ` : '';
  switch (l.resultado) {
    case 'SEM NOTA DE ENTRADA':
      return (
        naPlataforma +
        (l.nf_numero
          ? `A planilha diz NF ${l.nf_numero}: abra o XML dela em Entrada por nota.`
          : 'Nenhuma nota de compra lida traz esta série.')
      );
    case 'MODELO DIFERENTE':
      return `A planilha diz ${l.modelo}, e a nota ou o registro diz ${l.modelo_fonte}. Confira a plaqueta.`;
    case 'FALTA REGISTRAR ENTRADA':
      return `Está na NF ${l.nf_entrada}, mas a entrada não foi registrada.`;
    case 'OUTRA LOJA':
      return `A planilha diz ${l.unidade}, e a plataforma diz ${l.unidade_plataforma}.`;
    case 'JÁ SAIU':
      return 'A planilha ainda traz esta máquina, mas a saída já foi registrada.';
    case 'TROCA DE CHASSI':
      return `Este é o número da nota. A máquina entrou com a plaqueta ${l.plaqueta}.`;
    default:
      return (
        `NF de entrada ${l.nf_entrada} • Em estoque em ${l.unidade_plataforma}` +
        (l.modelo ? '' : ` • ${l.modelo_fonte}`) +
        (l.nf_numero && soNumeros(l.nf_numero) !== soNumeros(l.nf_entrada)
          ? `. Atenção: a planilha diz NF ${l.nf_numero}.`
          : '')
      );
  }
}

// Começo da plataforma: a planilha que a CIAL já usava é lançada aqui só para comparar com as notas
// e com os registros. Não soma no estoque.
export default function EstoqueInicial({
  planilha,
  aoReceber,
}: {
  // Excel que a pessoa abriu em outra aba
  planilha?: File | null;
  aoReceber?: () => void;
}) {
  const loja = useLoja();
  const [modelos, setModelos] = useState<string[] | null>(null);
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [gravacoes, setGravacoes] = useState<Gravacao[]>([]);
  const [falhou, setFalhou] = useState(false);
  const [arquivo, setArquivo] = useState('');
  const [abas, setAbas] = useState<Aba[]>([]);
  const [lojaPadrao, setLojaPadrao] = useState(loja ?? '');
  // Só a loja que a pessoa escolheu corrige o que já está gravado; a do login é só o ponto de partida
  const [lojaEscolhida, setLojaEscolhida] = useState(false);
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [registros, setRegistros] = useState<Record<string, Registro>>({});
  const [consultando, setConsultando] = useState(false);

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const [{ data, error }, feitas] = await Promise.all([
      supabase.rpc('serie_planilha_comparar'),
      supabase.rpc('serie_planilha_gravacoes'),
    ]);
    setGravacoes((feitas.data as Gravacao[]) ?? []);
    setFalhou(Boolean(error));
    if (!error) setComparacao(data as Comparacao);
  }, []);

  useEffect(() => {
    setQuem(localStorage.getItem(CHAVE_QUEM) ?? '');
    buscarModelos().then(setModelos);
    carregar();
  }, [carregar]);

  const leitura = useMemo(() => lerAbas(abas, modelos ?? [], lojaPadrao), [abas, modelos, lojaPadrao]);
  // Já está nesta lista: não entra outra vez. O que mudou na planilha aparece para a pessoa decidir.
  const lancadas = new Map((comparacao?.linhas ?? []).map((l) => [l.serie, l]));
  const novos = leitura.itens.filter((i) => !lancadas.has(i.serie));
  const repetidas = leitura.itens.flatMap((i) => {
    const antes = lancadas.get(i.serie);
    if (!antes) return [];
    const mudou = [
      i.unidade && i.unidade !== (antes.unidade ?? '') && `antes ${antes.unidade ?? 'sem loja'}, agora ${i.unidade}`,
      i.nf && soNumeros(i.nf) !== soNumeros(antes.nf_numero) && `antes ${antes.nf_numero ? `NF ${antes.nf_numero}` : 'sem NF'}, agora NF ${i.nf}`,
    ].filter(Boolean);
    return [
      {
        serie: i.serie,
        modelo: i.modelo,
        onde: `Já gravada por ${antes.quem}${mudou.length ? `. Mudou na planilha: ${mudou.join('; ')}` : ''}`,
      },
    ];
  });
  // A planilha agora traz outro modelo, loja ou anotação para a mesma série: corrige sem criar outra
  // linha. A loja só muda quando a planilha diz qual é.
  const corrigidas = leitura.itens.flatMap((i) => {
    const antes = lancadas.get(i.serie);
    if (!antes) return [];
    const unidade = i.lojaCerta || lojaEscolhida ? i.unidade : '';
    const mudou = [
      i.modelo !== (antes.modelo ?? '') && `modelo ${i.modelo}, estava ${antes.modelo ?? 'sem modelo'}`,
      unidade && unidade !== antes.unidade && `loja ${unidade}, estava ${antes.unidade ?? 'sem loja'}`,
      i.semLoja && antes.unidade && `sem loja, estava ${antes.unidade}`,
      i.observacao && i.observacao !== antes.observacao && `anotação ${i.observacao}`,
      i.cor && i.cor !== antes.cor && `cor ${i.cor}`,
    ].filter(Boolean);
    return mudou.length ? [{ ...i, unidade, sem_loja: i.semLoja, onde: mudou.join('; ') }] : [];
  });
  const iguais = repetidas.filter((r) => !corrigidas.some((c) => c.serie === r.serie));
  const noEstoque = novos.flatMap((i) => {
    const r = registros[i.serie];
    return r?.situacao === 'em_estoque'
      ? [{ serie: i.serie, modelo: i.modelo, onde: `Já está em estoque em ${r.unidade}` }]
      : [];
  });

  // Com a planilha aberta, vê quais séries já estão no estoque
  const seriesLidas = leitura.itens.map((i) => i.serie).join(' ');
  useEffect(() => {
    if (!seriesLidas) return;
    let cancelado = false;
    setConsultando(true);
    consultarRegistros(seriesLidas.split(' ')).then((achados) => {
      if (cancelado) return;
      setConsultando(false);
      if (achados) setRegistros(achados);
      else setErro('Não foi possível consultar o estoque. Confira a internet e abra a planilha de novo.');
    });
    return () => {
      cancelado = true;
    };
  }, [seriesLidas]);

  const semLoja = leitura.itens.filter((i) => !i.unidade).length;
  const { semModelo } = leitura;
  const cores = contarCores(leitura.itens);

  function fechar() {
    setAbas([]);
    setArquivo('');
    setLojaEscolhida(false);
    setErro('');
  }

  // Espera os modelos do catálogo, que a leitura usa
  useEffect(() => {
    if (!planilha || !modelos) return;
    aoReceber?.();
    abrir(planilha);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planilha, modelos]);

  function escolherArquivo(e: ChangeEvent<HTMLInputElement>) {
    const escolhido = e.target.files?.[0];
    e.target.value = '';
    if (escolhido) abrir(escolhido);
  }

  async function abrir(escolhido: File) {
    fechar();
    setAviso('');
    if (!/\.xls[xm]$/i.test(escolhido.name)) {
      return setErro('Abra a planilha no Excel e salve como "Pasta de Trabalho do Excel (.xlsx)".');
    }
    setOcupado(true);
    try {
      // Só baixa o leitor de Excel quando alguém abre uma planilha
      const { default: lerExcel } = await import('read-excel-file/browser');
      const lidas = await lerExcel(escolhido);
      const { coresDaPlanilha } = await import('@/lib/coresDaPlanilha');
      const abertas = lerSinais(
        lidas.map((a) => abrirAba(a.sheet, a.data as Aba['linhas'], modelos ?? [])),
        coresDaPlanilha(await escolhido.arrayBuffer())
      );
      if (abertas.some((a) => a.linhas.length)) {
        setAbas(abertas.filter((a) => a.linhas.length));
        setArquivo(escolhido.name);
        if (abertas.every((a) => a.modo === 'fora')) {
          setErro('Não achei números de série de 9 dígitos nesta planilha.');
        }
      } else setErro('Esta planilha está vazia.');
    } catch {
      setErro('Não foi possível ler este arquivo. Se ele tiver senha, tire a senha e salve de novo.');
    }
    setOcupado(false);
  }

  function mudarAba(nome: string, mudanca: Partial<Aba>) {
    setErro('');
    setAbas((todas) => todas.map((a) => (a.nome === nome ? { ...a, ...mudanca } : a)));
  }

  async function lancar() {
    if (!supabase || ocupado) return;
    setOcupado(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    const dados = { p_arquivo: arquivo, p_quem: quem };
    const correcao = corrigidas.length
      ? await supabase.rpc('serie_planilha_corrigir', { ...dados, p_itens: corrigidas })
      : { data: 0, error: null };
    const gravacao =
      novos.length && !correcao.error
        ? await supabase.rpc('serie_planilha_lancar', { ...dados, p_itens: novos })
        : { data: 0, error: null };
    const error = correcao.error ?? gravacao.error;
    if (error) setErro(mensagemDeErro(error));
    else {
      fechar();
      setAviso(
        `Gravado: ${gravacao.data} ${gravacao.data === 1 ? 'máquina nova' : 'máquinas novas'}` +
          (correcao.data ? ` e ${correcao.data} ${correcao.data === 1 ? 'corrigida' : 'corrigidas'}` : '') +
          '. O estoque não mudou.'
      );
    }
    await carregar();
    setOcupado(false);
  }

  return (
    <section className="space-y-4">
      <div className={bloco}>
        <div>
          <h2 className="text-lg font-bold">Estoque inicial</h2>
          <p className="text-slate-700">
            Abra a planilha de Excel do controle atual. As séries ficam aqui só para comparar com as notas
            e os registros: <strong>nada entra no estoque</strong>.
          </p>
        </div>
        {aviso && (
          <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 font-semibold text-emerald-900">
            {aviso}
          </p>
        )}
        {gravacoes.length > 0 && !abas.length && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <p className="font-semibold">
              Já gravado: {comparacao?.linhas.length ?? 0}{' '}
              {comparacao?.linhas.length === 1 ? 'máquina' : 'máquinas'}
            </p>
            <ul className="text-slate-700">
              {gravacoes.slice(0, 5).map((g) => (
                <li key={`${g.em} ${g.arquivo}`} className="break-words">
                  {quando(g.em)} • {g.total} por {g.quem} • {g.arquivo}
                </li>
              ))}
            </ul>
          </div>
        )}
        <label
          className={`${abas.length ? BOTAO_CLARO : BOTAO} ${
            modelos && !ocupado ? 'cursor-pointer' : 'opacity-60'
          } focus-within:ring-2 focus-within:ring-orange-500 focus-within:ring-offset-2`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          {abas.length ? 'Abrir outra planilha' : 'Abrir planilha do Excel'}
          <input
            type="file"
            accept=".xlsx,.xlsm"
            disabled={!modelos || ocupado}
            onChange={escolherArquivo}
            className="sr-only"
          />
        </label>
        {erro && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {erro}
          </p>
        )}

        {abas.length > 0 && (
          <>
            <p className="font-semibold break-words">{arquivo}</p>
            {abas.map((a) => (
              <FormaDaAba key={a.nome} aba={a} aoMudar={(m) => mudarAba(a.nome, m)} />
            ))}
            <p className="text-slate-900">
              <strong>
                {leitura.itens.length} {leitura.itens.length === 1 ? 'máquina lida' : 'máquinas lidas'}
              </strong>
              {leitura.modelos.length > 0 &&
                ` de ${leitura.modelos.length} ${leitura.modelos.length === 1 ? 'modelo' : 'modelos'}`}
              {semLoja > 0 && ` • ${semLoja} sem loja`}
              {leitura.outrasMarcas > 0 && ` • ${leitura.outrasMarcas} de outra marca, fora da lista`}
            </p>
            {leitura.modelos.length > 0 && (
              <div className="rounded-lg border border-slate-200 p-3">
                <h3 className="text-sm font-bold mb-2">Séries por modelo: confira com o Excel</h3>
                {LINHAS_DE_PRODUTO.map((linha) => {
                  const lista = leitura.modelos.filter((m) => linhaDoModelo(m.modelo) === linha);
                  if (!lista.length) return null;
                  return (
                    <div key={linha} className="mb-3 last:mb-0">
                      <h4 className="text-sm font-semibold text-slate-600">
                        {linha}: {lista.reduce((t, m) => t + m.total, 0)}
                      </h4>
                      <ul className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1 text-sm">
                        {lista.map((m) => (
                          <li key={m.modelo} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                            <strong>{m.modelo}</strong>
                            <span className="tabular-nums">{m.total}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
            {semModelo > 0 && (
              <p role="alert" className="text-sm font-semibold text-red-700">
                {semModelo} {semModelo === 1 ? 'série está' : 'séries estão'} sem modelo na planilha e não{' '}
                {semModelo === 1 ? 'vai ser gravada' : 'vão ser gravadas'}. Veja onde em &quot;não vão ser
                gravadas&quot;.
              </p>
            )}
            {leitura.comConflito > 0 && (
              <p role="alert" className="text-sm font-semibold text-red-700">
                {leitura.comConflito}{' '}
                {leitura.comConflito === 1
                  ? 'série aparece com dois modelos e não vai ser gravada'
                  : 'séries aparecem com dois modelos e não vão ser gravadas'}
                . Confira a plaqueta.
              </p>
            )}
            {leitura.outrasColunas.length > 0 && (
              <details className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
                <summary className="cursor-pointer font-semibold">
                  {leitura.outrasColunas.length}{' '}
                  {leitura.outrasColunas.length === 1 ? 'número de série está' : 'números de série estão'} em outra
                  coluna e não {leitura.outrasColunas.length === 1 ? 'vai ser gravado' : 'vão ser gravados'}
                </summary>
                <ul className="mt-2 space-y-1">
                  {leitura.outrasColunas.slice(0, MOSTRAR).map((o) => (
                    <li key={o.serie}>
                      <strong className="tracking-wider">{o.serie}</strong> • {o.onde}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {leitura.repetidas.length > 0 && (
              <CaixaDeRepetidas
                titulo={`${leitura.repetidas.length} ${
                  leitura.repetidas.length === 1 ? 'série repetida' : 'séries repetidas'
                } dentro da planilha; cada uma é gravada uma vez só`}
                lista={leitura.repetidas}
              />
            )}
            {cores.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">Marcadas com cor no Excel</p>
                <p>{cores.map((c) => `${c.cor}: ${c.total}`).join(' • ')}</p>
              </div>
            )}
            {corrigidas.length > 0 && (
              <details className="text-sm text-sky-950 bg-sky-50 border border-sky-700 rounded-lg p-3">
                <summary className="cursor-pointer font-semibold">
                  {corrigidas.length} já {corrigidas.length === 1 ? 'gravada vai ser corrigida' : 'gravadas vão ser corrigidas'}
                </summary>
                <ul className="mt-2 space-y-1">
                  {corrigidas.slice(0, MOSTRAR).map((c) => (
                    <li key={c.serie}>
                      <strong className="tracking-wider">{c.serie}</strong> {c.onde}
                    </li>
                  ))}
                  {corrigidas.length > MOSTRAR && <li>e mais {corrigidas.length - MOSTRAR}</li>}
                </ul>
              </details>
            )}
            <CaixaDeRepetidas
              titulo={`${iguais.length} ${
                iguais.length === 1 ? 'série já gravada, que não entra' : 'séries já gravadas, que não entram'
              } de novo`}
              lista={iguais}
            />
            {iguais.some((r) => r.onde.includes('Mudou')) && (
              <p className="text-sm text-slate-700">
                Para trocar a NF ou a loja geral, retire a série da lista abaixo e grave a planilha de novo.
              </p>
            )}
            <CaixaDeRepetidas
              titulo={`${noEstoque.length} ${
                noEstoque.length === 1 ? 'série já está' : 'séries já estão'
              } no estoque da plataforma; na comparação, não soma de novo`}
              lista={noEstoque}
            />
            {leitura.recusadas.length > 0 && (
              <details className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
                <summary className="cursor-pointer font-semibold">
                  {leitura.recusadas.length}{' '}
                  {leitura.recusadas.length === 1 ? 'linha não vai ser gravada' : 'linhas não vão ser gravadas'}
                </summary>
                <ul className="mt-2 space-y-1">
                  {leitura.recusadas.slice(0, MOSTRAR).map((r, n) => (
                    <li key={n}>
                      <strong>{r.onde}</strong>: {r.texto && `${r.texto}, `}
                      {r.motivo}
                    </li>
                  ))}
                  {leitura.recusadas.length > MOSTRAR && <li>e mais {leitura.recusadas.length - MOSTRAR}</li>}
                </ul>
              </details>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <label className={rotulo}>
                Loja das pastas que não dizem a loja
                <select value={lojaPadrao} onChange={(e) => {
                    setLojaPadrao(e.target.value);
                    setLojaEscolhida(true);
                  }} className={CAMPO}>
                  <option value="">Não informada</option>
                  {LOJAS.map((l) => (
                    <option key={l.nome}>{l.nome}</option>
                  ))}
                </select>
              </label>
              <CampoQuem rotulo="Quem está gravando" valor={quem} aoMudar={setQuem} />
            </div>
            {!quem.trim() && novos.length + corrigidas.length > 0 && (
              <p className="text-sm font-semibold text-red-700">
                Escolha quem está gravando para liberar o botão Gravar.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={ocupado || consultando || !comparacao || !(novos.length + corrigidas.length) || !quem.trim()}
                onClick={lancar}
                className={BOTAO}
              >
                {ocupado
                  ? 'Gravando...'
                  : consultando
                    ? 'Conferindo repetidas...'
                    : novos.length + corrigidas.length
                      ? `Gravar ${[
                          novos.length && `${novos.length} ${novos.length === 1 ? 'nova' : 'novas'}`,
                          corrigidas.length && `${corrigidas.length} ${corrigidas.length === 1 ? 'corrigida' : 'corrigidas'}`,
                        ]
                          .filter(Boolean)
                          .join(' e ')}`
                      : 'Tudo já está gravado'}
              </button>
              <button type="button" disabled={ocupado} onClick={fechar} className={BOTAO_CLARO}>
                Cancelar
              </button>
            </div>
          </>
        )}
      </div>

      {falhou ? (
        <p role="alert" className="text-red-700 text-center py-10">
          Não foi possível carregar a comparação. Confira a internet e tente de novo.
        </p>
      ) : !comparacao ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : comparacao.linhas.length === 0 ? (
        !abas.length && (
          <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
            Nenhuma planilha gravada ainda.
          </p>
        )
      ) : (
        <Resultados comparacao={comparacao} aoMudar={carregar} />
      )}
    </section>
  );
}

const MODOS: { valor: Modo; texto: string }[] = [
  { valor: 'colunas', texto: 'Modelo no alto da coluna, séries embaixo' },
  { valor: 'linhas', texto: 'Modelo no começo da linha, séries ao lado' },
  { valor: 'lista', texto: 'Uma máquina por linha' },
  { valor: 'fora', texto: 'Não usar esta aba' },
];

function FormaDaAba({ aba, aoMudar }: { aba: Aba; aoMudar: (mudanca: Partial<Aba>) => void }) {
  const campos: [keyof Colunas, string][] = [
    ['serie', 'Coluna da série'],
    ['modelo', 'Coluna do modelo'],
    ['unidade', 'Coluna da loja'],
  ];
  return (
    <fieldset className="rounded-lg border border-slate-200 px-3 pb-3 space-y-3">
      <legend className="px-1 text-sm font-bold">Aba {aba.nome}</legend>
      <label className={rotulo}>
        Como esta aba está organizada
        <select value={aba.modo} onChange={(e) => aoMudar({ modo: e.target.value as Modo })} className={CAMPO}>
          {MODOS.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.texto}
            </option>
          ))}
        </select>
      </label>
      {aba.modo !== 'fora' && (
        <label className={rotulo}>
          Loja das máquinas desta aba
          <select value={aba.loja} onChange={(e) => aoMudar({ loja: e.target.value })} className={CAMPO}>
            <option value="">A loja escolhida abaixo</option>
            {LOJAS.map((l) => (
              <option key={l.nome}>{l.nome}</option>
            ))}
            <option value={LOJA_INDEFINIDA}>Gravar sem loja</option>
          </select>
        </label>
      )}
      {aba.modo === 'lista' && (
        <>
          <div className="grid sm:grid-cols-3 gap-3">
            {campos.map(([campo, texto]) => (
              <label key={campo} className={rotulo}>
                {texto}
                <select
                  value={aba.colunas[campo]}
                  onChange={(e) => aoMudar({ colunas: { ...aba.colunas, [campo]: Number(e.target.value) } })}
                  className={CAMPO}
                >
                  <option value={-1}>Não tem</option>
                  {nomesDasColunas(aba).map((n, c) => (
                    <option key={c} value={c}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={aba.emBlocos}
              onChange={(e) => aoMudar({ emBlocos: e.target.checked })}
              className="mt-0.5 w-5 h-5 accent-orange-600"
            />
            O modelo está só na primeira linha e vale para as séries de baixo
          </label>
        </>
      )}
    </fieldset>
  );
}

function Resultados({ comparacao, aoMudar }: { comparacao: Comparacao; aoMudar: () => Promise<void> }) {
  const [filtro, setFiltro] = useState<string>('');
  const [empresa, setEmpresa] = useState('');
  const [busca, setBusca] = useState('');
  const [cor, setCor] = useState('');
  const [retirando, setRetirando] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  const procurado = busca.toUpperCase().replace(/[\s-]/g, '');
  const serve = (x: { serie: string; modelo: string | null; unidade: string | null }) =>
    (!empresa || x.unidade === empresa) &&
    (!procurado || `${x.serie} ${(x.modelo ?? '').toUpperCase().replace(/[\s-]/g, '')}`.includes(procurado));
  const cores = contarCores(comparacao.linhas);
  const linhas = comparacao.linhas.filter((l) => serve(l) && (!cor || separarCores(l.cor).includes(cor)));
  const fora = comparacao.fora.filter(serve);
  const semModelo = linhas.filter(semModeloValido);
  const visiveis =
    filtro === SEM_MODELO ? semModelo : filtro ? linhas.filter((l) => l.resultado === filtro) : linhas;
  const total = (r: Resultado) => linhas.filter((l) => l.resultado === r).length;

  async function retirar(ids: string[]) {
    if (!supabase || ocupado) return;
    setOcupado(true);
    const { error } = await supabase.rpc('serie_planilha_retirar', { p_ids: ids });
    setErro(error ? mensagemDeErro(error) : '');
    if (!error) {
      setRetirando('');
      await aoMudar();
    }
    setOcupado(false);
  }

  function baixar() {
    baixarPlanilha(
      `estoque-inicial-${diaDeHoje()}.csv`,
      'Resultado;Modelo;Série;Loja na planilha;NF na planilha;Data na planilha;NF de entrada;Loja na plataforma;Explicação;Cor no Excel;Observação;Arquivo;Lançado por',
      filtro === FORA
        ? fora.map((m) => ['SÓ NA PLATAFORMA', m.modelo, m.serie, '', '', '', '', m.unidade, 'Em estoque na plataforma e fora da planilha', '', '', '', ''])
        : visiveis.map((l) => [
            l.resultado,
            l.modelo ?? '',
            l.serie,
            l.unidade ?? '',
            l.nf_numero ?? '',
            l.data ? formatarData(l.data) : '',
            l.nf_entrada ?? '',
            l.unidade_plataforma ?? '',
            explicar(l),
            l.cor ?? '',
            l.observacao ?? '',
            l.arquivo,
            l.quem,
          ])
    );
  }

  const botaoDeFiltro = (valor: string, texto: string, quantos: number) => (
    <button
      key={valor}
      type="button"
      aria-pressed={filtro === valor}
      onClick={() => {
        setFiltro(valor);
        setRetirando('');
      }}
      className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
        filtro === valor
          ? 'bg-slate-900 text-white border-slate-900'
          : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
      }`}
    >
      {texto} <strong>{quantos}</strong>
    </button>
  );

  const quantos = filtro === FORA ? fora.length : visiveis.length;

  return (
    <>
      <div className={`grid gap-3 ${cores.length ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <label className={rotulo}>
          Procurar série ou modelo
          <input value={busca} autoComplete="off" onChange={(e) => setBusca(e.target.value)} className={CAMPO} />
        </label>
        <label className={rotulo}>
          Loja
          <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className={CAMPO}>
            <option value="">Todas</option>
            {LOJAS.map((l) => (
              <option key={l.nome}>{l.nome}</option>
            ))}
          </select>
        </label>
        {cores.length > 0 && (
          <label className={rotulo}>
            Cor no Excel
            <select value={cor} onChange={(e) => setCor(e.target.value)} className={CAMPO}>
              <option value="">Todas</option>
              {cores.map((c) => (
                <option key={c.cor} value={c.cor}>
                  {c.cor} ({c.total})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {botaoDeFiltro('', 'Toda a planilha', linhas.length)}
        {(semModelo.length > 0 || filtro === SEM_MODELO) &&
          botaoDeFiltro(SEM_MODELO, 'Sem modelo', semModelo.length)}
        {RESULTADOS.filter((r) => total(r.valor) > 0 || filtro === r.valor).map((r) =>
          botaoDeFiltro(r.valor, r.texto, total(r.valor))
        )}
        {(fora.length > 0 || filtro === FORA) && botaoDeFiltro(FORA, 'Só na plataforma', fora.length)}
      </div>

      {erro && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {erro}
        </p>
      )}
      {filtro === FORA && (
        <p className="text-sm text-slate-700">
          Em estoque na plataforma, mas fora da planilha, nas lojas que a planilha traz.
        </p>
      )}
      {quantos === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          Nenhuma máquina aqui.
        </p>
      ) : (
        <>
          <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {filtro === FORA
              ? fora.slice(0, MOSTRAR).map((m) => (
                  <li key={m.serie} className="px-4 py-3">
                    <strong>{m.modelo}</strong>{' '}
                    <span className="font-semibold tracking-wider">{m.serie}</span>
                    <span className="block text-sm text-slate-600">Em estoque em {m.unidade}</span>
                  </li>
                ))
              : visiveis.slice(0, MOSTRAR).map((l) => {
                  const r = RESULTADOS.find((x) => x.valor === l.resultado)!;
                  return (
                    <li key={l.id} className="px-4 py-3 flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <strong className={semModeloValido(l) ? 'text-red-700' : ''}>
                            {semModeloValido(l) ? 'Sem modelo' : l.modelo}
                          </strong>
                          <span className="font-semibold tracking-wider">{l.serie}</span>
                          <span className={`text-xs font-semibold border rounded px-1.5 py-0.5 ${r.cor}`}>
                            {r.texto}
                          </span>
                          {separarCores(l.cor).map((c) => (
                            <span
                              key={c}
                              className="text-xs font-semibold border rounded px-1.5 py-0.5 bg-slate-100 border-slate-500 text-slate-900"
                            >
                              {c}
                            </span>
                          ))}
                        </p>
                        <p className="text-sm text-slate-700">{explicar(l)}</p>
                        <p className="text-sm text-slate-500 break-words">
                          {[
                            l.unidade ?? 'Loja não informada',
                            l.nf_numero && `NF ${l.nf_numero} na planilha`,
                            l.data && formatarData(l.data),
                            l.observacao,
                            semModeloValido(l) && l.modelo_fonte && `a nota diz ${l.modelo_fonte}`,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      </div>
                      {retirando === l.id ? (
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => retirar([l.id])}
                          className={`${BOTAO_CLARO} shrink-0 !text-red-700`}
                        >
                          Confirmar
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Retirar a série ${l.serie} da lista`}
                          onClick={() => setRetirando(l.id)}
                          className="shrink-0 p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-slate-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
          </ul>
          {quantos > MOSTRAR && (
            <p className="text-sm text-slate-600">
              Mostrando {MOSTRAR} de {quantos}. Use a procura ou baixe a planilha para ver todas.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={baixar} className={BOTAO_CLARO}>
              <Download className="w-4 h-4" />
              Baixar planilha
            </button>
            {filtro !== FORA &&
              (retirando === 'lista' ? (
                <>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => retirar(visiveis.map((l) => l.id))}
                    className={`${BOTAO_CLARO} !text-red-700`}
                  >
                    Confirmar: retirar {quantos} da comparação
                  </button>
                  <button type="button" onClick={() => setRetirando('')} className={BOTAO_CLARO}>
                    Cancelar
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setRetirando('lista')} className={BOTAO_CLARO}>
                  <Trash2 className="w-4 h-4" />
                  Retirar {quantos === 1 ? 'esta' : `estas ${quantos}`}
                </button>
              ))}
          </div>
        </>
      )}
    </>
  );
}
