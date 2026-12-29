'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, formatarData } from '@/components/oficina/comum';
import { Lote, NotaFora, SaidaNaNota, costumaVoltar, lerZip, novoLote } from '@/lib/notasEmLote';
import { supabase } from '@/lib/supabase';
import { baixarPlanilha, buscarModelos, ehZip, guardarNota, mensagemDeErro } from './comum';
import { CampoQuem } from './Pessoas';

const CHAVE_QUEM = 'cial-series-quem';
// Cada envio grava tudo ou nada: se a internet cair, os envios anteriores já valeram
const POR_ENVIO = 25;
const POR_CONSULTA = 200;
const MOSTRAR = 200;

interface Conferida {
  serie: string;
  situacao: string;
  pode: boolean;
  modelo: string | null;
  detalhe: string | null;
  cor: string | null;
  plaqueta: string | null;
  unidade: string | null;
}
type Linha = SaidaNaNota & { c: Conferida };

const MOTIVOS: Record<string, string> = {
  'JÁ SAIU': 'Já tinha baixa',
  'SEM ENTRADA': 'Não está no estoque nem na planilha do Estoque inicial',
  'EM PENDÊNCIAS': 'Já está em Pendências; corrija por lá',
  'MODELO DIFERENTE': 'Modelo diferente',
  'SEM MODELO': 'A nota não diz o modelo',
  'VOLTOU DEPOIS': 'Voltou ao estoque depois desta venda',
};

const paraEnvio = (l: SaidaNaNota) => ({
  serie: l.serie,
  modelo: l.modelo,
  origem: l.empresa,
  nf: l.nota.numero,
  chave: l.nota.chave,
  data: l.nota.data,
  vendedor: l.nota.vendedor,
});

const numero = (n: number) => n.toLocaleString('pt-BR');

const dividir = <T,>(lista: T[], tamanho: number) =>
  Array.from({ length: Math.ceil(lista.length / tamanho) }, (_, n) => lista.slice(n * tamanho, (n + 1) * tamanho));

async function chamar(quem: string, lista: SaidaNaNota[], gravar: boolean) {
  const { data, error } = await supabase!.rpc('serie_saida_por_nota', {
    p_quem: quem,
    p_itens: lista.map(paraEnvio),
    p_gravar: gravar,
  });
  return { respostas: (data ?? []) as Conferida[], erro: error ? mensagemDeErro(error) : '' };
}

// Baixa das máquinas vendidas: abre o ZIP com os XML das notas, mostra o que vai sair e só grava
// quando a pessoa confirma. Quem decide se cada série pode sair é o banco.
export default function SaidaPorNota({
  zip,
  aoReceber,
  aoCancelar,
}: {
  zip: File | null;
  aoReceber: () => void;
  aoCancelar: () => void;
}) {
  const [lote, setLote] = useState<Lote | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [feitas, setFeitas] = useState<Set<string>>(new Set());
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');
  const recebido = useRef<File | null>(null);

  useEffect(() => setQuem(localStorage.getItem(CHAVE_QUEM) ?? ''), []);

  const abrir = useCallback(async (arquivos: File[]) => {
    if (!arquivos.length || !supabase) return;
    setLote(null);
    setLinhas([]);
    setFeitas(new Set());
    setErro('');
    setOcupado('Lendo as notas...');
    try {
      const novo = novoLote(await buscarModelos());
      const fora: NotaFora[] = [];
      let lidos = 0;
      let aviso = 0;
      const ler = (nome: string, texto: string, feito = 0) => {
        novo.ler(nome, texto);
        lidos += 1;
        if (Date.now() - aviso < 300) return;
        aviso = Date.now();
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
      const conferidas: Linha[] = [];
      for (const parte of dividir(lido.saidas, POR_CONSULTA)) {
        setOcupado(`Conferindo as séries... ${numero(conferidas.length)} de ${numero(lido.saidas.length)}`);
        const { respostas, erro: falha } = await chamar('', parte, false);
        if (falha) return setErro(falha);
        parte.forEach((s, n) => conferidas.push({ ...s, c: respostas[n] }));
      }
      setLinhas(conferidas);
      setMarcadas(
        new Set(conferidas.filter((l) => l.c.pode && !costumaVoltar(l.nota.natureza)).map((l) => l.serie))
      );
      setLote({ ...lido, fora: [...fora, ...lido.fora] });
    } catch {
      setErro('Não foi possível ler as notas. Confira o arquivo e tente de novo.');
    } finally {
      setOcupado('');
    }
  }, []);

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

  const prontas = linhas.filter((l) => l.c.pode);
  const paradas = linhas.filter((l) => !l.c.pode);
  const aBaixar = prontas.filter((l) => marcadas.has(l.serie) && !feitas.has(l.serie));

  async function darBaixa() {
    if (!supabase || ocupado || !aBaixar.length) return;
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    const mudou: Record<string, Conferida> = {};
    let faltam = aBaixar.length;
    for (const parte of dividir(aBaixar, POR_ENVIO)) {
      setOcupado(`Dando baixa... faltam ${faltam}`);
      const { respostas, erro: falha } = await chamar(quem, parte, true);
      if (falha) {
        setErro(`Parou com ${faltam} ${faltam === 1 ? 'máquina' : 'máquinas'} sem baixa. ${falha}`);
        break;
      }
      const certas = parte.filter((_, n) => respostas[n].situacao === 'BAIXA FEITA').map((l) => l.serie);
      setFeitas((f) => new Set([...Array.from(f), ...certas]));
      // Mudou entre abrir e gravar, como outra pessoa dando a mesma baixa
      parte.forEach((l, n) => {
        if (respostas[n].situacao !== 'BAIXA FEITA') mudou[l.serie] = respostas[n];
      });
      faltam -= parte.length;
    }
    setLinhas((atuais) => atuais.map((l) => (mudou[l.serie] ? { ...l, c: mudou[l.serie] } : l)));
    // Deixa as séries disponíveis na aba Conferir. Se falhar, a baixa continua valendo.
    const porNota = new Map<string, Linha[]>();
    aBaixar.filter((l) => l.modelo).forEach((l) => porNota.set(l.nota.chave, [...(porNota.get(l.nota.chave) ?? []), l]));
    let guardadas = 0;
    for (const grupo of dividir(Array.from(porNota.values()), 6)) {
      setOcupado(`Terminando... ${numero(guardadas)} de ${numero(porNota.size)} notas`);
      await Promise.all(
        grupo.map((g) => guardarNota(g[0].nota, g.map(({ serie, modelo }) => ({ serie, modelo }))))
      );
      guardadas += grupo.length;
    }
    setOcupado('');
  }

  function baixarLista() {
    if (!lote) return;
    baixarPlanilha(
      'saida-por-nota.csv',
      'Situação;Série;Modelo;NF;Data da NF;Empresa;Vendedor;Natureza;Detalhe;Cor no Excel',
      [
        ...linhas.map((l) => [
          feitas.has(l.serie) ? 'Baixa feita' : l.c.pode ? 'Sem baixa' : MOTIVOS[l.c.situacao] ?? l.c.situacao,
          l.serie,
          l.c.modelo ?? l.modelo,
          l.nota.numero,
          formatarData(l.nota.data),
          l.empresa,
          l.nota.vendedor,
          l.nota.natureza,
          l.c.detalhe ?? '',
          l.c.cor ?? '',
        ]),
        ...lote.semSerie.map((nome) => ['Nota de máquina sem número de série', '', '', nome, '', '', '', '', '', '']),
        ...lote.fora.map((f) => ['Fora da baixa', '', '', f.nome, '', '', '', '', f.motivo, '']),
      ]
    );
  }

  const grupos = new Map<string, Linha[]>();
  prontas.forEach((l) => {
    const grupo = grupos.get(l.nota.chave);
    if (grupo) grupo.push(l);
    else grupos.set(l.nota.chave, [l]);
  });
  const notas = Array.from(grupos.values());
  const motivosDeFora = Array.from(new Set((lote?.fora ?? []).map((f) => f.motivo)))
    .map((motivo) => ({ motivo, lista: lote!.fora.filter((f) => f.motivo === motivo) }))
    .sort((a, b) => b.lista.length - a.lista.length);
  const motivos = Array.from(new Set(paradas.map((l) => l.c.situacao)));
  const daPlanilha = prontas.filter((l) => l.c.situacao === 'NA PLANILHA').length;
  const livres = prontas.filter((l) => !feitas.has(l.serie)).map((l) => l.serie);
  const todas = livres.length > 0 && livres.every((s) => marcadas.has(s));

  return (
    <section className="max-w-2xl space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <p className="text-slate-700">
          Abra o ZIP com os XML das notas de venda. O número da nota, a data, a empresa e o vendedor vêm de
          cada nota, e nada é gravado antes de você confirmar.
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
              {lote.de && lote.de !== lote.ate && `, de ${formatarData(lote.de)} a ${formatarData(lote.ate)}`} •{' '}
              {prontas.length} {prontas.length === 1 ? 'máquina pronta' : 'máquinas prontas'} para baixa
              {paradas.length > 0 && ` • ${numero(paradas.length)} fora da baixa, com o motivo abaixo`}
            </p>
            {daPlanilha > 0 && (
              <p className="text-sm text-slate-600">
                {daPlanilha} {daPlanilha === 1 ? 'está' : 'estão'} só na planilha do Estoque inicial. Com a baixa,{' '}
                {daPlanilha === 1 ? 'ela deixa' : 'elas deixam'} de contar no total de máquinas do Painel.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {livres.length > 0 && (
                <button type="button" disabled={Boolean(ocupado)} onClick={() => marcar(livres, !todas)} className={BOTAO_CLARO}>
                  {todas ? 'Desmarcar todas' : `Marcar todas (${livres.length})`}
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

      {notas.map((doNota) => {
        const { nota, empresa } = doNota[0];
        return (
          <fieldset key={nota.chave} aria-label={`NF ${nota.numero}`} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <p>
              <strong>NF {nota.numero}</strong> • {formatarData(nota.data)} • {empresa}
            </p>
            <p className="text-sm text-slate-600">
              Vendedor: {nota.vendedor || 'a nota não informa'} • {nota.natureza}
            </p>
            {costumaVoltar(nota.natureza) && (
              <p className="mt-2 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
                Esta saída costuma voltar para a loja. Marque só se for para dar baixa.
              </p>
            )}
            <ul className="mt-2 divide-y divide-slate-100">
              {doNota.map((l) => {
                const feita = feitas.has(l.serie);
                return (
                  <li key={l.serie}>
                    <label className="flex items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        disabled={feita || Boolean(ocupado)}
                        checked={feita || marcadas.has(l.serie)}
                        onChange={(e) => marcar([l.serie], e.target.checked)}
                        className="mt-0.5 w-5 h-5 accent-orange-600"
                      />
                      <span>
                        <span className="font-semibold tracking-wider">{l.serie}</span> {l.c.modelo}
                        {feita && <strong className="text-emerald-800"> • Baixa feita</strong>}
                        <span className="block text-sm text-slate-600">
                          {[
                            l.c.situacao === 'NA PLANILHA'
                              ? `Só na planilha${l.c.unidade ? `, em ${l.c.unidade}` : ''}`
                              : `Em estoque em ${l.c.unidade}`,
                            l.c.cor && `no Excel: ${l.c.cor}`,
                            l.c.plaqueta && `plaqueta ${l.c.plaqueta}`,
                            l.outras.length > 0 && `também na ${l.outras.join(', ')}; vale a mais nova`,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}

      {motivos.map((motivo) => {
        const lista = paradas.filter((l) => l.c.situacao === motivo);
        return (
          <details key={motivo} open={lista.length <= 10} className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            <summary className="cursor-pointer font-bold">
              {MOTIVOS[motivo] ?? motivo}: {numero(lista.length)}
            </summary>
            {motivo === 'SEM ENTRADA' && (
              <p className="mt-1">É normal em venda antiga, de máquina que saiu antes deste controle.</p>
            )}
            <ul className="mt-2 space-y-1">
              {lista.slice(0, MOSTRAR).map((l) => (
                <li key={l.serie}>
                  <strong className="tracking-wider">{l.serie}</strong> {l.modelo || 'sem modelo'} • NF {l.nota.numero} de{' '}
                  {formatarData(l.nota.data)}
                  {l.nota.vendedor && ` • ${l.nota.vendedor}`}
                  {l.c.detalhe && ` • ${l.c.detalhe}`}
                </li>
              ))}
              {lista.length > MOSTRAR && <li>e mais {lista.length - MOSTRAR}; veja todas em Baixar lista</li>}
            </ul>
          </details>
        );
      })}

      {lote && lote.semSerie.length > 0 && (
        <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
          <strong>Notas de máquina sem número de série:</strong> {lote.semSerie.slice(0, 50).join(', ')}
          {lote.semSerie.length > 50 && ` e mais ${numero(lote.semSerie.length - 50)}; veja todas em Baixar lista`}. Dê baixa na aba
          Registrar, com o número da plaqueta.
        </p>
      )}
      {lote && lote.empresasNovas.length > 0 && (
        <p role="alert" className="text-sm text-red-900 bg-red-50 border border-red-300 rounded-lg p-3">
          <strong>Notas de máquina de empresa da CIAL que o site ainda não conhece:</strong>{' '}
          {lote.empresasNovas.map((e) => `CNPJ ${e.cnpj} (${numero(e.notas)})`).join(', ')}. Elas ficaram fora da baixa.
        </p>
      )}
      {motivosDeFora.map(({ motivo, lista }) => (
        <details key={motivo} className="text-sm text-slate-700 bg-white border border-slate-200 rounded-lg p-3">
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

      {prontas.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <CampoQuem rotulo="Quem está dando baixa" valor={quem} aoMudar={setQuem} />
          {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
          {feitas.size > 0 && !ocupado && (
            <p role="status" className="text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg p-3">
              Baixa feita em {feitas.size} {feitas.size === 1 ? 'máquina' : 'máquinas'}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(ocupado) || !aBaixar.length || !quem.trim()}
              onClick={darBaixa}
              className={BOTAO}
            >
              {ocupado || `Dar baixa em ${aBaixar.length} ${aBaixar.length === 1 ? 'máquina' : 'máquinas'}`}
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
