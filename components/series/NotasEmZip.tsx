'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileUp, Undo2 } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, formatarData } from '@/components/oficina/comum';
import { ItemDoLote, Lote, NotaFora, lerZip, novoLote } from '@/lib/notasEmLote';
import { supabase } from '@/lib/supabase';
import { baixarPlanilha, buscarModelos, ehZip, guardarNota, mensagemDeErro } from './comum';
import { CampoQuem } from './Pessoas';

const CHAVE_QUEM = 'cial-series-quem';
// Cada envio grava tudo ou nada: se a internet cair, os envios anteriores já valeram
const POR_ENVIO = 25;
const POR_CONSULTA = 200;
const MOSTRAR = 200;

interface Resposta {
  situacao: string;
  pode: boolean;
  antes: 'EM ESTOQUE' | 'NA PLANILHA' | 'SAIU' | 'SEM ENTRADA';
  modelo: string | null;
  detalhe: string | null;
  cor: string | null;
  plaqueta: string | null;
  unidade: string | null;
}
type Linha = ItemDoLote & { r: Resposta };

// Tudo o que o ZIP diz de uma máquina, da nota mais antiga para a mais nova. Vai junto para o
// banco, porque cada nota depende das anteriores.
interface MaquinaDoZip {
  serie: string;
  linhas: Linha[];
  novas: Linha[]; // o que ainda não está registrado e pode ser
  voltaria: boolean;
}

const MOTIVOS: Record<string, string> = {
  'JÁ SAIU': 'Venda ou transferência de máquina que já tinha saído',
  'SEM ENTRADA': 'Venda ou transferência de máquina que não está no estoque nem na planilha',
  'EM OUTRA LOJA': 'Nota de entrada de máquina que está em outra loja',
  'EM PENDÊNCIAS': 'Já está em Pendências; corrija por lá',
  'MODELO DIFERENTE': 'Modelo diferente',
  'SEM MODELO': 'A nota não diz o modelo',
  'VOLTOU DEPOIS': 'Voltou ao estoque depois desta venda',
};
const JA_CERTO = ['JÁ REGISTRADA', 'JÁ EM ESTOQUE', 'NOTA ANTIGA'];
const NOMES = { Entrada: 'Entrada', Transferência: 'Transferência', Saída: 'Venda ou saída' };

const numero = (n: number) => n.toLocaleString('pt-BR');
const maquinasEm = (n: number) => `${numero(n)} ${n === 1 ? 'máquina' : 'máquinas'}`;

// Junta grupos inteiros até o tamanho pedido
function juntar<T>(grupos: T[][], tamanho: number): T[][][] {
  const envios: T[][][] = [];
  let atual: T[][] = [];
  let total = 0;
  for (const grupo of grupos) {
    if (atual.length && total + grupo.length > tamanho) {
      envios.push(atual);
      atual = [];
      total = 0;
    }
    atual.push(grupo);
    total += grupo.length;
  }
  return atual.length ? [...envios, atual] : envios;
}

async function chamar(quem: string, lista: ItemDoLote[], gravar: boolean) {
  const { data, error } = await supabase!.rpc('serie_movimentar_por_nota', {
    p_quem: quem,
    p_itens: lista.map((i) => ({
      operacao: i.operacao,
      serie: i.serie,
      modelo: i.modelo,
      origem: i.origem,
      destino: i.destino,
      nf: i.nota.numero,
      chave: i.nota.chave,
      data: i.nota.data,
      emissao: i.nota.emissao,
      vendedor: i.nota.vendedor,
    })),
    p_gravar: gravar,
  });
  return { respostas: (data ?? []) as Resposta[], erro: error ? mensagemDeErro(error) : '' };
}

// Notas canceladas que já tinham sido registradas e ainda não foram desfeitas
async function canceladasRegistradas(chaves: string[]) {
  const achadas = new Map<string, string>();
  for (let n = 0; n < chaves.length; n += 80) {
    const { data, error } = await supabase!
      .from('serie_movimentacoes')
      .select('id, nf_chave, nf_numero, desfaz')
      .eq('status', 'APROVADO')
      .in('nf_chave', chaves.slice(n, n + 80))
      .returns<{ id: string; nf_chave: string; nf_numero: string; desfaz: string | null }[]>();
    if (error) return null;
    const desfeitas = new Set(data.map((m) => m.desfaz));
    data
      .filter((m) => chaves.includes(m.nf_chave) && !m.desfaz && !desfeitas.has(m.id))
      .forEach((m) => achadas.set(m.nf_chave, m.nf_numero));
  }
  return Array.from(achadas, ([chave, nf]) => ({ chave, nf }));
}

const descrever = (l: ItemDoLote) =>
  [
    `NF ${l.nota.numero}`,
    formatarData(l.nota.data),
    [l.origem, l.destino].filter(Boolean).join(' para '),
    l.operacao === 'Saída' && `Vendedor: ${l.nota.vendedor || 'a nota não informa'}`,
    l.nota.natureza,
  ]
    .filter(Boolean)
    .join(' • ');

function ondeEsta({ antes, unidade, cor }: Resposta) {
  if (antes === 'EM ESTOQUE') return `em estoque em ${unidade}`;
  if (antes === 'SAIU') return 'já saiu';
  if (antes === 'SEM ENTRADA') return 'sem registro';
  return `só na planilha${unidade ? `, em ${unidade}` : ''}${cor ? ` (${cor})` : ''}`;
}

function comoFica(m: MaquinaDoZip) {
  const { operacao, destino } = m.novas[m.novas.length - 1];
  return operacao === 'Saída' ? 'saiu do estoque' : `em estoque em ${destino}`;
}

// Registra as notas de um ZIP conforme o tipo que está em cada XML. Mostra o que vai mudar e só grava
// quando a pessoa confirma. Quem decide se cada registro vale é o banco, com a mesma regra do e-mail.
export default function NotasEmZip({
  zip,
  aoReceber,
  aoCancelar,
}: {
  zip: File | null;
  aoReceber: () => void;
  aoCancelar: () => void;
}) {
  const [lote, setLote] = useState<Lote | null>(null);
  const [maquinas, setMaquinas] = useState<MaquinaDoZip[]>([]);
  const [desfazer, setDesfazer] = useState<{ chave: string; nf: string }[]>([]);
  const [dataDaPlanilha, setDataDaPlanilha] = useState('');
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [feitas, setFeitas] = useState<Set<string>>(new Set());
  const [visiveis, setVisiveis] = useState(MOSTRAR);
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState('');
  const recebido = useRef<File | null>(null);

  useEffect(() => setQuem(localStorage.getItem(CHAVE_QUEM) ?? ''), []);

  // Pergunta ao banco o que cada nota mudaria, sem gravar
  const conferir = useCallback(async (lido: Lote) => {
    const porSerie = new Map<string, ItemDoLote[]>();
    lido.itens.forEach((i) => {
      const lista = porSerie.get(i.serie);
      if (lista) lista.push(i);
      else porSerie.set(i.serie, [i]);
    });
    const { data: gravacoes, error } = await supabase!.rpc('serie_planilha_gravacoes');
    const canceladas = await canceladasRegistradas(lido.canceladas);
    if (error || !canceladas) return 'Não foi possível consultar o estoque. Confira a internet e tente de novo.';
    const daPlanilha = ((gravacoes as { em: string }[])[0]?.em ?? '').slice(0, 10);
    const lista: MaquinaDoZip[] = [];
    for (const envio of juntar(Array.from(porSerie.values()), POR_CONSULTA)) {
      setOcupado(`Conferindo as séries... ${numero(lista.length)} de ${numero(porSerie.size)}`);
      const { respostas, erro: falha } = await chamar('', envio.flat(), false);
      if (falha) return falha;
      let n = 0;
      for (const itens of envio) {
        const linhas = itens.map((i) => ({ ...i, r: respostas[n++] }));
        const novas = linhas.filter((l) => l.r.pode);
        const ultima = novas[novas.length - 1];
        const { antes, cor } = linhas[0].r;
        // Nota antiga que poria no estoque uma máquina que a planilha, mais nova, não conta como
        // sua: ela pode ter sido vendida em nota sem o número de série
        const voltaria =
          Boolean(ultima) &&
          ultima.operacao !== 'Saída' &&
          ultima.nota.data <= daPlanilha &&
          (antes === 'SEM ENTRADA' || antes === 'SAIU' || (antes === 'NA PLANILHA' && Boolean(cor)));
        lista.push({ serie: itens[0].serie, linhas, novas, voltaria });
      }
    }
    setDataDaPlanilha(daPlanilha);
    setDesfazer(canceladas);
    setMaquinas(lista);
    setFeitas(new Set());
    setVisiveis(MOSTRAR);
    setMarcadas(new Set(lista.filter((m) => m.novas.length && !m.voltaria).map((m) => m.serie)));
    return '';
  }, []);

  const abrir = useCallback(
    async (arquivos: File[]) => {
      if (!arquivos.length || !supabase) return;
      setLote(null);
      setMaquinas([]);
      setErro('');
      setAviso('');
      setOcupado('Lendo as notas...');
      try {
        const novo = novoLote(await buscarModelos());
        const fora: NotaFora[] = [];
        let lidos = 0;
        let avisado = 0;
        const ler = (nome: string, texto: string, feito = 0) => {
          novo.ler(nome, texto);
          lidos += 1;
          if (Date.now() - avisado < 300) return;
          avisado = Date.now();
          setOcupado(`Lendo as notas... ${numero(lidos)} arquivos${feito ? `, ${Math.floor(feito * 100)}%` : ''}`);
        };
        for (const arquivo of arquivos) {
          if (ehZip(arquivo)) {
            try {
              fora.push(...(await lerZip(new Uint8Array(await arquivo.arrayBuffer()), ler)));
            } catch {
              fora.push({ nome: arquivo.name, motivo: 'Não consegui abrir este ZIP. Ele pode ter senha ou ser grande demais' });
            }
          } else if (/\.xml$/i.test(arquivo.name)) {
            ler(arquivo.name, await arquivo.text());
          } else {
            fora.push({ nome: arquivo.name, motivo: 'Abra um ZIP ou o XML da nota' });
          }
        }
        if (!lidos) {
          return setErro(fora[0] ? `${fora[0].nome}: ${fora[0].motivo}.` : 'Não achei nenhum XML de nota neste arquivo.');
        }
        const lido = novo.terminar();
        lido.fora.unshift(...fora);
        const falha = await conferir(lido);
        if (falha) return setErro(falha);
        setLote(lido);
      } catch {
        setErro('Não foi possível ler as notas. Confira o arquivo e tente de novo.');
      } finally {
        setOcupado('');
      }
    },
    [conferir]
  );

  // ZIP que veio da aba Registrar
  useEffect(() => {
    if (!zip || recebido.current === zip) return;
    recebido.current = zip;
    aoReceber();
    abrir([zip]);
  }, [zip, aoReceber, abrir]);

  function marcar(series: string[], sim: boolean) {
    setMarcadas((atuais) => {
      const novas = new Set(atuais);
      series.forEach((s) => (sim ? novas.add(s) : novas.delete(s)));
      return novas;
    });
  }

  const comNovidade = maquinas.filter((m) => m.novas.length);
  const aRegistrar = comNovidade.filter((m) => marcadas.has(m.serie) && !feitas.has(m.serie));

  async function registrar() {
    if (!supabase || !lote || ocupado || !aRegistrar.length) return;
    setErro('');
    setAviso('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    let faltam = aRegistrar.length;
    const mudaram: string[] = [];
    const certas = new Set<string>();
    // Se algo mudou depois de abrir o ZIP, como outra pessoa registrando, a linha mostra a situação nova
    const novasLinhas = new Map<string, Linha[]>();
    for (const envio of juntar(aRegistrar.map((m) => m.linhas), POR_ENVIO)) {
      setOcupado(`Registrando... faltam ${maquinasEm(faltam)}`);
      const { respostas, erro: falha } = await chamar(quem, envio.flat(), true);
      if (falha) {
        setErro(`Parou com ${maquinasEm(faltam)} sem registro. ${falha}`);
        break;
      }
      let n = 0;
      for (const linhas of envio) {
        const daVez = linhas.map((l) => ({ l, r: respostas[n++] }));
        const { serie } = linhas[0];
        if (daVez.every(({ l, r }) => !l.r.pode || r.situacao === 'REGISTRADA' || r.situacao === 'JÁ REGISTRADA')) {
          certas.add(serie);
        } else {
          mudaram.push(serie);
          novasLinhas.set(serie, daVez.map(({ l, r }) => ({ ...l, r: { ...r, pode: false } })));
        }
      }
      setFeitas((f) => new Set([...Array.from(f), ...Array.from(certas)]));
      faltam -= envio.length;
    }
    if (mudaram.length) {
      setMaquinas((atuais) =>
        atuais.map((m) =>
          novasLinhas.has(m.serie) ? { ...m, linhas: novasLinhas.get(m.serie)!, novas: [] } : m
        )
      );
      setAviso(`O estoque mudou enquanto o ZIP estava aberto. Confira na lista: ${mudaram.join(', ')}.`);
    }
    // As notas da STIHL ficam disponíveis na aba Conferir. Se falhar, os registros continuam valendo.
    const daStihl = new Map<string, ItemDoLote[]>();
    lote.itens
      .filter((i) => i.daStihl && i.modelo)
      .forEach((i) => daStihl.set(i.nota.chave, [...(daStihl.get(i.nota.chave) ?? []), i]));
    if (daStihl.size) setOcupado('Terminando...');
    for (const itens of Array.from(daStihl.values())) {
      await guardarNota(itens[0].nota, itens.map(({ serie, modelo }) => ({ serie, modelo })));
    }
    setOcupado('');
  }

  async function desfazerCanceladas() {
    if (!supabase || !lote || ocupado || !quem.trim()) return;
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    setOcupado('Desfazendo as notas canceladas...');
    let voltou = 0;
    const presas: string[] = [];
    for (const { chave, nf } of desfazer) {
      const { data, error } = await supabase.rpc('serie_nota_cancelar', { p_quem: quem, p_chave: chave });
      if (error) {
        setErro(mensagemDeErro(error));
        break;
      }
      voltou += data.voltou;
      if (data.conferir) presas.push(`NF ${nf}`);
    }
    setAviso(
      `${maquinasEm(voltou)} de volta para onde ${voltou === 1 ? 'estava' : 'estavam'}.` +
        (presas.length ? ` Confira à mão ${presas.join(', ')}: é compra, ou a máquina já teve outro registro depois.` : '')
    );
    // O estoque mudou: confere o ZIP de novo
    const falha = await conferir(lote);
    if (falha) setErro(falha);
    else setDesfazer((d) => d.filter((x) => !presas.includes(`NF ${x.nf}`)));
    setOcupado('');
  }

  const todas = maquinas.flatMap((m) => m.linhas);
  const naoEntram = todas.filter((l) => !l.r.pode);
  const jaCertas = naoEntram.filter((l) => JA_CERTO.includes(l.r.situacao));
  const paradas = naoEntram.filter((l) => !JA_CERTO.includes(l.r.situacao));
  const motivos = Array.from(new Set(paradas.map((l) => l.r.situacao)));

  function baixarLista() {
    if (!lote) return;
    const situacao = (l: Linha) => {
      if (l.r.pode) return feitas.has(l.serie) ? 'Registrada' : 'Sem registro';
      return JA_CERTO.includes(l.r.situacao) ? 'Já estava certa' : MOTIVOS[l.r.situacao] ?? l.r.situacao;
    };
    const vazias = (n: number) => Array.from({ length: n }, () => '');
    baixarPlanilha(
      'notas-em-zip.csv',
      'Situação;Operação;Série;Modelo;NF;Data da NF;Sai de;Vai para;Vendedor;Natureza;Detalhe;Cor no Excel',
      [
        ...todas.map((l) => [
          situacao(l),
          NOMES[l.operacao],
          l.serie,
          l.r.modelo ?? l.modelo,
          l.nota.numero,
          formatarData(l.nota.data),
          l.origem ?? '',
          l.destino ?? '',
          l.operacao === 'Saída' ? l.nota.vendedor : '',
          l.nota.natureza,
          l.r.detalhe ?? '',
          l.r.cor ?? '',
        ]),
        ...lote.semSerie.map((nome) => ['Nota de máquina sem número de série', ...vazias(3), nome, ...vazias(7)]),
        ...lote.fora.map((f) => ['Não movimenta máquina', ...vazias(3), f.nome, ...vazias(5), f.motivo, '']),
      ]
    );
  }

  const contar = (operacao: ItemDoLote['operacao']) =>
    comNovidade.reduce((t, m) => t + m.novas.filter((l) => l.operacao === operacao).length, 0);
  const [entradas, transferencias, saidas] = [contar('Entrada'), contar('Transferência'), contar('Saída')];
  const seguras = comNovidade.filter((m) => !m.voltaria);
  const duvidosas = comNovidade.filter((m) => m.voltaria);
  const motivosDeFora = Array.from(new Set((lote?.fora ?? []).map((f) => f.motivo)))
    .map((motivo) => ({ motivo, lista: lote!.fora.filter((f) => f.motivo === motivo) }))
    .sort((a, b) => b.lista.length - a.lista.length);
  const livres = seguras.filter((m) => !feitas.has(m.serie)).map((m) => m.serie);
  const todasMarcadas = livres.every((s) => marcadas.has(s));

  const cartao = (m: MaquinaDoZip) => {
    const feita = feitas.has(m.serie);
    const primeira = m.linhas[0].r;
    return (
      <li key={m.serie} className="py-3">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            disabled={feita || Boolean(ocupado)}
            checked={feita || marcadas.has(m.serie)}
            onChange={(e) => marcar([m.serie], e.target.checked)}
            className="mt-0.5 w-5 h-5 shrink-0 accent-orange-600"
          />
          <span className="min-w-0">
            <span className="font-semibold tracking-wider">{m.serie}</span> {m.novas[0].r.modelo}
            {feita && <strong className="text-emerald-800"> • Registrada</strong>}
            {m.novas.map((l) => (
              <span key={`${l.nota.chave} ${l.operacao}`} className="block text-sm text-slate-700">
                <strong>{NOMES[l.operacao]}</strong> • {descrever(l)}
              </span>
            ))}
            <span className="block text-sm text-slate-600">
              Antes: {ondeEsta(primeira)}. Depois: {comoFica(m)}.
              {primeira.plaqueta && ` Número na plaqueta: ${primeira.plaqueta}.`}
            </span>
          </span>
        </label>
      </li>
    );
  };

  const caixa = (titulo: string, lista: Linha[], cor: string, ajuda = '') => (
    <details key={titulo} className={`text-sm border rounded-lg p-3 ${cor}`}>
      <summary className="cursor-pointer font-bold">
        {titulo}: {numero(lista.length)}
      </summary>
      {ajuda && <p className="mt-1">{ajuda}</p>}
      <ul className="mt-2 space-y-1">
        {lista.slice(0, MOSTRAR).map((l) => (
          <li key={`${l.serie} ${l.nota.chave}`}>
            <strong className="tracking-wider">{l.serie}</strong> {l.modelo || 'sem modelo'} • {NOMES[l.operacao]} •{' '}
            {descrever(l)}
            {l.r.detalhe && ` • ${l.r.detalhe}`}
          </li>
        ))}
        {lista.length > MOSTRAR && <li>e mais {numero(lista.length - MOSTRAR)}; veja todas em Baixar lista</li>}
      </ul>
    </details>
  );
  const AMARELO = 'text-amber-900 bg-amber-50 border-amber-300';
  const BRANCO = 'text-slate-700 bg-white border-slate-200';
  const varios = (nomes: string[]) =>
    nomes.slice(0, 50).join(', ') + (nomes.length > 50 ? ` e mais ${numero(nomes.length - 50)}` : '');

  return (
    <section className="max-w-2xl space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <p className="text-slate-700">
          Abra o ZIP com os XML. Cada nota é registrada pelo tipo que está nela: compra e devolução entram,
          transferência muda de loja e venda dá baixa. Nada é gravado antes de você confirmar.
        </p>
        <label className={`${lote ? BOTAO_CLARO : BOTAO} cursor-pointer`}>
          <FileUp className="w-4 h-4" />
          {lote ? 'Abrir outro ZIP' : 'Abrir ZIP ou XML das notas'}
          <input
            type="file"
            multiple
            disabled={Boolean(ocupado)}
            accept=".zip,application/zip,.xml,text/xml"
            onChange={(e) => {
              const arquivos = Array.from(e.target.files ?? []);
              e.target.value = '';
              abrir(arquivos);
            }}
            className="sr-only"
          />
        </label>
        {!lote && ocupado && <p role="status" className="text-sm text-slate-600">{ocupado}</p>}
        {!lote && erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
        {lote && (
          <>
            <p>
              <strong>
                {numero(lote.notas)} {lote.notas === 1 ? 'nota lida' : 'notas lidas'}
              </strong>
              {lote.de && lote.de !== lote.ate && `, de ${formatarData(lote.de)} a ${formatarData(lote.ate)}`}
            </p>
            <dl className="grid grid-cols-3 gap-3 text-sm">
              {(
                [
                  ['Entradas', entradas],
                  ['Transferências', transferencias],
                  ['Vendas e saídas', saidas],
                ] as const
              ).map(([nome, total]) => (
                <div key={nome}>
                  <dt className="text-slate-600">{nome}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{numero(total)}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              {livres.length > 0 && (
                <button type="button" disabled={Boolean(ocupado)} onClick={() => marcar(livres, !todasMarcadas)} className={BOTAO_CLARO}>
                  {todasMarcadas ? 'Desmarcar todas' : `Marcar todas (${numero(livres.length)})`}
                </button>
              )}
              <button type="button" onClick={baixarLista} className={BOTAO_CLARO}>
                <Download className="w-4 h-4" />
                Baixar lista
              </button>
            </div>
          </>
        )}
      </div>

      {lote && lote.empresasNovas.length > 0 && (
        <p role="alert" className="text-sm text-red-900 bg-red-50 border border-red-300 rounded-lg p-3">
          <strong>Notas de máquina de empresa da CIAL que o site ainda não conhece:</strong>{' '}
          {lote.empresasNovas.map((e) => `CNPJ ${e.cnpj} (${numero(e.notas)})`).join(', ')}. Elas não são registradas.
        </p>
      )}
      {lote && lote.semSerie.length > 0 && (
        <p role="alert" className={`text-sm border rounded-lg p-3 ${AMARELO}`}>
          <strong>Notas de máquina sem número de série:</strong> {varios(lote.semSerie)}. Registre na aba Registrar,
          com o número da plaqueta.
        </p>
      )}
      {lote && lote.semProtocolo.length > 0 && (
        <p role="alert" className={`text-sm border rounded-lg p-3 ${AMARELO}`}>
          <strong>XML sem a autorização da Sefaz:</strong> {varios(lote.semProtocolo)}. Confira se estas notas valem
          antes de registrar.
        </p>
      )}

      {seguras.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h2 className="text-lg font-bold">Prontas para registrar: {maquinasEm(seguras.length)}</h2>
          <ul className="divide-y divide-slate-100">{seguras.slice(0, visiveis).map(cartao)}</ul>
          {seguras.length > visiveis && (
            <button type="button" onClick={() => setVisiveis((v) => v + MOSTRAR)} className={BOTAO_CLARO}>
              Mostrar mais ({numero(seguras.length - visiveis)})
            </button>
          )}
        </div>
      )}
      {duvidosas.length > 0 && (
        <details open={duvidosas.length <= 10} className={`border rounded-lg p-3 ${AMARELO}`}>
          <summary className="cursor-pointer font-bold">
            Entrariam no estoque sem estar na planilha: {maquinasEm(duvidosas.length)}
          </summary>
          <p className="mt-1 text-sm">
            A nota é anterior à planilha de {formatarData(dataDaPlanilha)}, que não conta estas máquinas como estoque.
            Elas podem ter sido vendidas em nota sem o número de série. Marque só as que estão mesmo na loja.
          </p>
          <ul className="divide-y divide-amber-200">{duvidosas.slice(0, visiveis).map(cartao)}</ul>
          {duvidosas.length > visiveis && (
            <button type="button" onClick={() => setVisiveis((v) => v + MOSTRAR)} className={BOTAO_CLARO}>
              Mostrar mais ({numero(duvidosas.length - visiveis)})
            </button>
          )}
        </details>
      )}

      {motivos.map((motivo) =>
        caixa(
          MOTIVOS[motivo] ?? motivo,
          paradas.filter((l) => l.r.situacao === motivo),
          AMARELO,
          motivo === 'SEM ENTRADA' ? 'É normal em nota antiga, de máquina que saiu antes deste controle.' : ''
        )
      )}
      {jaCertas.length > 0 && caixa('O estoque já está certo', jaCertas, BRANCO)}
      {motivosDeFora.map(({ motivo, lista }) => (
        <details key={motivo} className={`text-sm border rounded-lg p-3 ${BRANCO}`}>
          <summary className="cursor-pointer font-bold">
            {motivo}: {numero(lista.length)}
          </summary>
          <ul className="mt-2 space-y-1">
            {lista.slice(0, MOSTRAR).map((f, n) => (
              <li key={n} className="break-all">{f.nome}</li>
            ))}
            {lista.length > MOSTRAR && <li>e mais {numero(lista.length - MOSTRAR)}; veja todas em Baixar lista</li>}
          </ul>
        </details>
      ))}

      {lote && (comNovidade.length > 0 || desfazer.length > 0 || aviso) && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <CampoQuem rotulo="Quem está registrando" valor={quem} aoMudar={setQuem} />
          {desfazer.length > 0 && (
            <div className={`text-sm border rounded-lg p-3 space-y-2 ${AMARELO}`}>
              <p>
                <strong>Canceladas depois de registradas:</strong> {varios(desfazer.map((d) => `NF ${d.nf}`))}. Desfaça
                antes de registrar as outras.
              </p>
              <button type="button" disabled={Boolean(ocupado) || !quem.trim()} onClick={desfazerCanceladas} className={BOTAO_CLARO}>
                <Undo2 className="w-4 h-4" />
                Desfazer {desfazer.length === 1 ? 'esta nota' : `estas ${numero(desfazer.length)} notas`}
              </button>
            </div>
          )}
          {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
          {aviso && <p role="status" className={`text-sm border rounded-lg p-3 ${AMARELO}`}>{aviso}</p>}
          {feitas.size > 0 && !ocupado && (
            <p role="status" className="text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg p-3">
              Notas registradas em {maquinasEm(feitas.size)}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(ocupado) || !aRegistrar.length || !quem.trim()}
              onClick={registrar}
              className={BOTAO}
            >
              {ocupado || `Registrar ${maquinasEm(aRegistrar.length)}`}
            </button>
            <button type="button" disabled={Boolean(ocupado)} onClick={aoCancelar} className={BOTAO_CLARO}>
              {feitas.size > 0 ? 'Fechar' : 'Cancelar'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
