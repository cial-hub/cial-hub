'use client';

import { ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import { LOJAS, useLoja } from '@/lib/lojas';
import { Aba, Colunas, abrirAba, lerAbas, nomesDasColunas } from '@/lib/planilha';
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

interface Linha {
  id: string;
  serie: string;
  modelo: string | null;
  unidade: string | null;
  nf_numero: string | null;
  data: string | null;
  observacao: string | null;
  arquivo: string;
  quem: string;
  situacao: Maquina['situacao'] | null;
  unidade_plataforma: string | null;
  nf_entrada: string | null;
  plaqueta: string | null;
  modelo_fonte: string | null;
  resultado: Resultado;
}

interface Comparacao {
  linhas: Linha[];
  fora: { serie: string; modelo: string; unidade: string }[];
}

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
export default function EstoqueInicial() {
  const loja = useLoja();
  const [modelos, setModelos] = useState<string[] | null>(null);
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [arquivo, setArquivo] = useState('');
  const [abas, setAbas] = useState<Aba[]>([]);
  const [lojaPadrao, setLojaPadrao] = useState(loja ?? '');
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [registros, setRegistros] = useState<Record<string, Registro>>({});
  const [consultando, setConsultando] = useState(false);

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('serie_planilha_comparar');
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
      i.modelo && i.modelo !== (antes.modelo ?? '') && `antes ${antes.modelo ?? 'sem modelo'}, agora ${i.modelo}`,
      i.unidade && i.unidade !== (antes.unidade ?? '') && `antes ${antes.unidade ?? 'sem loja'}, agora ${i.unidade}`,
      i.nf && soNumeros(i.nf) !== soNumeros(antes.nf_numero) && `antes ${antes.nf_numero ? `NF ${antes.nf_numero}` : 'sem NF'}, agora NF ${i.nf}`,
    ].filter(Boolean);
    return [
      {
        serie: i.serie,
        modelo: i.modelo,
        onde: `Já lançada por ${antes.quem}${mudou.length ? `. Mudou na planilha: ${mudou.join('; ')}` : ''}`,
      },
    ];
  });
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
  const semModelo = leitura.itens.filter((i) => !i.modelo).length;

  function fechar() {
    setAbas([]);
    setArquivo('');
    setErro('');
  }

  async function abrir(e: ChangeEvent<HTMLInputElement>) {
    const escolhido = e.target.files?.[0];
    e.target.value = '';
    if (!escolhido) return;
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
      const abertas = lidas.map((a) => abrirAba(a.sheet, a.data as Aba['linhas'], modelos ?? []));
      if (abertas.some((a) => a.linhas.length)) {
        setAbas(abertas.filter((a) => a.linhas.length));
        setArquivo(escolhido.name);
        if (abertas.every((a) => a.colunas.serie < 0)) {
          setErro('Não achei a coluna com os números de série. Escolha a coluna abaixo.');
        }
      } else setErro('Esta planilha está vazia.');
    } catch {
      setErro('Não foi possível ler este arquivo. Se ele tiver senha, tire a senha e salve de novo.');
    }
    setOcupado(false);
  }

  function escolher(nome: string, campo: keyof Colunas, coluna: number) {
    setErro('');
    setAbas((todas) =>
      todas.map((a) => (a.nome === nome ? { ...a, colunas: { ...a.colunas, [campo]: coluna } } : a))
    );
  }

  async function lancar() {
    if (!supabase || ocupado) return;
    setOcupado(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    const { data, error } = await supabase.rpc('serie_planilha_lancar', {
      p_arquivo: arquivo,
      p_quem: quem,
      p_itens: novos,
    });
    if (error) setErro(mensagemDeErro(error));
    else {
      fechar();
      setAviso(`${data} ${data === 1 ? 'máquina lançada' : 'máquinas lançadas'} para comparação. O estoque não mudou.`);
      await carregar();
    }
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
            onChange={abrir}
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
              <EscolhaDeColunas key={a.nome} aba={a} aoEscolher={escolher} />
            ))}
            <p className="text-slate-900">
              <strong>
                {leitura.itens.length} {leitura.itens.length === 1 ? 'máquina lida' : 'máquinas lidas'}
              </strong>
              {semModelo > 0 && ` • ${semModelo} sem modelo`}
              {semLoja > 0 && ` • ${semLoja} sem loja`}
              {leitura.outrasMarcas > 0 && ` • ${leitura.outrasMarcas} de outra marca, fora da lista`}
            </p>
            {leitura.itens.length > 0 && (
              <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100 text-sm">
                {leitura.itens.slice(0, 5).map((i) => (
                  <li key={i.serie} className="px-3 py-2">
                    <strong>{i.modelo || 'Sem modelo'}</strong>{' '}
                    <span className="font-semibold tracking-wider">{i.serie}</span> • {i.unidade || 'Sem loja'}
                    {i.nf && ` • NF ${i.nf}`}
                    {i.data && ` • ${formatarData(i.data)}`}
                  </li>
                ))}
                {leitura.itens.length > 5 && (
                  <li className="px-3 py-2 text-slate-600">e mais {leitura.itens.length - 5}</li>
                )}
              </ul>
            )}
            <CaixaDeRepetidas
              titulo={`${repetidas.length} ${
                repetidas.length === 1 ? 'série já lançada, que não entra' : 'séries já lançadas, que não entram'
              } de novo`}
              lista={repetidas}
            />
            {repetidas.some((r) => r.onde.includes('Mudou')) && (
              <p className="text-sm text-slate-700">
                Para trocar uma linha já lançada, retire a série da lista abaixo e lance a planilha de novo.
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
                  {leitura.recusadas.length === 1 ? 'linha não vai ser lançada' : 'linhas não vão ser lançadas'}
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
                Loja das linhas que não dizem a loja
                <select value={lojaPadrao} onChange={(e) => setLojaPadrao(e.target.value)} className={CAMPO}>
                  <option value="">Não informada</option>
                  {LOJAS.map((l) => (
                    <option key={l.nome}>{l.nome}</option>
                  ))}
                </select>
              </label>
              <CampoQuem rotulo="Quem está lançando" valor={quem} aoMudar={setQuem} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={ocupado || consultando || !comparacao || !novos.length || !quem.trim()}
                onClick={lancar}
                className={BOTAO}
              >
                {ocupado
                  ? 'Lançando...'
                  : consultando
                    ? 'Conferindo repetidas...'
                    : novos.length
                      ? `Lançar ${novos.length} para comparar`
                      : 'Nada novo para lançar'}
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
            Nenhuma planilha lançada ainda.
          </p>
        )
      ) : (
        <Resultados comparacao={comparacao} aoMudar={carregar} />
      )}
    </section>
  );
}

function EscolhaDeColunas({
  aba,
  aoEscolher,
}: {
  aba: Aba;
  aoEscolher: (nome: string, campo: keyof Colunas, coluna: number) => void;
}) {
  const nomes = nomesDasColunas(aba);
  const campos: [keyof Colunas, string, string][] = [
    ['serie', 'Coluna da série', 'Não usar esta aba'],
    ['modelo', 'Coluna do modelo', 'Não tem'],
    ['unidade', 'Coluna da loja', 'Não tem'],
  ];
  return (
    <fieldset className="rounded-lg border border-slate-200 px-3 pb-3">
      <legend className="px-1 text-sm font-bold">Aba {aba.nome}</legend>
      <div className="grid sm:grid-cols-3 gap-3">
        {campos
          .filter(([campo]) => campo === 'serie' || aba.colunas.serie >= 0)
          .map(([campo, texto, vazio]) => (
            <label key={campo} className={rotulo}>
              {texto}
              <select
                value={aba.colunas[campo]}
                onChange={(e) => aoEscolher(aba.nome, campo, Number(e.target.value))}
                className={CAMPO}
              >
                <option value={-1}>{vazio}</option>
                {nomes.map((n, c) => (
                  <option key={c} value={c}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
    </fieldset>
  );
}

function Resultados({ comparacao, aoMudar }: { comparacao: Comparacao; aoMudar: () => Promise<void> }) {
  const [filtro, setFiltro] = useState<string>('');
  const [empresa, setEmpresa] = useState('');
  const [busca, setBusca] = useState('');
  const [retirando, setRetirando] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  const procurado = busca.toUpperCase().replace(/[\s-]/g, '');
  const serve = (x: { serie: string; modelo: string | null; unidade: string | null }) =>
    (!empresa || x.unidade === empresa) &&
    (!procurado || `${x.serie} ${(x.modelo ?? '').toUpperCase().replace(/[\s-]/g, '')}`.includes(procurado));
  const linhas = comparacao.linhas.filter(serve);
  const fora = comparacao.fora.filter(serve);
  const visiveis = filtro ? linhas.filter((l) => l.resultado === filtro) : linhas;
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
      'Resultado;Modelo;Série;Loja na planilha;NF na planilha;Data na planilha;NF de entrada;Loja na plataforma;Explicação;Observação;Arquivo;Lançado por',
      filtro === FORA
        ? fora.map((m) => ['SÓ NA PLATAFORMA', m.modelo, m.serie, '', '', '', '', m.unidade, 'Em estoque na plataforma e fora da planilha', '', '', ''])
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
      <div className="grid sm:grid-cols-2 gap-3">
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
      </div>
      <div className="flex flex-wrap gap-2">
        {botaoDeFiltro('', 'Toda a planilha', linhas.length)}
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
                          <strong>{l.modelo ?? 'Sem modelo'}</strong>
                          <span className="font-semibold tracking-wider">{l.serie}</span>
                          <span className={`text-xs font-semibold border rounded px-1.5 py-0.5 ${r.cor}`}>
                            {r.texto}
                          </span>
                        </p>
                        <p className="text-sm text-slate-700">{explicar(l)}</p>
                        <p className="text-sm text-slate-500 break-words">
                          {[
                            l.unidade ?? 'Loja não informada',
                            l.nf_numero && `NF ${l.nf_numero} na planilha`,
                            l.data && formatarData(l.data),
                            l.observacao,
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
