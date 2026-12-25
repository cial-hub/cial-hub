'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowRight, Download, Handshake, Undo2 } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import { LOJAS, useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import { Maquina, baixarPlanilha, buscarModelos, descreverSituacao, mensagemDeErro } from './comum';

const CHAVE_QUEM = 'cial-series-quem';
const LIMITE = 1000;
const rotulo = 'block text-sm font-medium text-slate-700';
const bloco = 'bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4';
// Azul só aparece no que é de loja parceira
const AZUL = 'bg-sky-50 border-sky-700 text-sky-950';

interface Registro {
  id: string;
  quita: string | null;
  parceiro: string;
  unidade_origem: string | null;
  unidade_destino: string | null;
  data_movimento: string;
  quem: string | null;
  serie_maquinas: Pick<Maquina, 'serie' | 'modelo' | 'situacao' | 'unidade'>;
}

function contarDias(de: string, ate: string) {
  const dias = Math.round((Date.parse(ate) - Date.parse(de)) / 86400000);
  if (dias < 1) return 'no mesmo dia';
  return dias === 1 ? '1 dia' : `${dias} dias`;
}

export default function LojaParceira() {
  const [registros, setRegistros] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState(false);
  const [recebendo, setRecebendo] = useState(false);
  const [devolvendo, setDevolvendo] = useState('');
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('serie_movimentacoes')
      .select(
        'id, quita, parceiro, unidade_origem, unidade_destino, data_movimento, quem, ' +
          'serie_maquinas(serie, modelo, situacao, unidade)'
      )
      .not('parceiro', 'is', null)
      .eq('status', 'APROVADO')
      .order('criado_em', { ascending: false })
      .limit(LIMITE)
      .returns<Registro[]>();
    setErro(Boolean(error));
    setRegistros(data ?? []);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  function terminar(texto: string) {
    setRecebendo(false);
    setDevolvendo('');
    setAviso(texto);
    carregar();
  }

  const entradas = (registros ?? []).filter((r) => !r.quita);
  const devolucoes = new Map((registros ?? []).map((r) => [r.quita, r]));
  const abertas = entradas.filter((e) => !devolucoes.has(e.id));
  const acertadas = entradas.filter((e) => devolucoes.has(e.id));
  // Cada máquina ainda não devolvida deixa o estoque físico com uma a mais que o fiscal, mesmo depois
  // de vendida: a venda baixou no fiscal uma máquina que nunca entrou por nota
  const diferencas = new Map<string, { empresa: string; modelo: string; desde: string; total: number }>();
  for (const e of abertas) {
    const empresa = e.unidade_destino ?? '';
    const { modelo } = e.serie_maquinas;
    const atual = diferencas.get(`${empresa} ${modelo}`);
    diferencas.set(`${empresa} ${modelo}`, {
      empresa,
      modelo,
      desde: atual && atual.desde < e.data_movimento ? atual.desde : e.data_movimento,
      total: (atual?.total ?? 0) + 1,
    });
  }

  function baixar() {
    baixarPlanilha(
      `loja-parceira-${diaDeHoje()}.csv`,
      'Parceiro;Empresa que recebeu;Modelo;Série recebida;Início da diferença;Série devolvida;Devolvida por;Fim da diferença;Duração;Situação',
      entradas.map((e) => {
        const d = devolucoes.get(e.id);
        return [
          e.parceiro,
          e.unidade_destino ?? '',
          e.serie_maquinas.modelo,
          e.serie_maquinas.serie,
          formatarData(e.data_movimento),
          d?.serie_maquinas.serie ?? '',
          d?.unidade_origem ?? '',
          d ? formatarData(d.data_movimento) : '',
          contarDias(e.data_movimento, d?.data_movimento ?? diaDeHoje()),
          d ? 'Devolvida' : 'Falta devolver',
        ];
      })
    );
  }

  const parceiros = Array.from(new Set(entradas.map((e) => e.parceiro))).sort();

  return (
    <section className="max-w-2xl space-y-4">
      {aviso && (
        <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 font-semibold text-emerald-900">
          {aviso}
        </p>
      )}

      {recebendo ? (
        <Receber parceiros={parceiros} aoTerminar={terminar} aoCancelar={() => setRecebendo(false)} />
      ) : (
        <button
          type="button"
          className={BOTAO}
          onClick={() => {
            setRecebendo(true);
            setAviso('');
          }}
        >
          <Handshake className="w-4 h-4" />
          Receber máquina de parceiro
        </button>
      )}

      {erro ? (
        <p role="alert" className="text-red-700 text-center py-10">
          Não foi possível carregar. Confira a internet e tente de novo.
        </p>
      ) : !registros ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : (
        <>
          {diferencas.size > 0 && (
            <div className={`rounded-xl border border-l-8 p-4 ${AZUL}`}>
              <h2 className="text-lg font-bold">Diferença de estoque agora</h2>
              <p className="text-sm">
                O estoque físico está com mais máquinas que o fiscal até a devolução ao parceiro.
              </p>
              <ul className="mt-2 space-y-1">
                {Array.from(diferencas.values()).map((d) => (
                  <li key={`${d.empresa} ${d.modelo}`}>
                    <strong>
                      {d.empresa} • {d.modelo}: {d.total} a mais
                    </strong>{' '}
                    desde {formatarData(d.desde)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {entradas.length > 0 && (
            <button type="button" onClick={baixar} className={BOTAO_CLARO}>
              <Download className="w-4 h-4" />
              Baixar planilha
            </button>
          )}
          <h2 className="text-lg font-bold pt-2">Falta devolver ({abertas.length})</h2>
          {abertas.length === 0 && (
            <p className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center text-slate-600">
              Nada para devolver a parceiros.
            </p>
          )}
          {abertas.map((e) => (
            <article key={e.id} className={`rounded-xl border border-l-8 p-4 space-y-3 ${AZUL}`}>
              <div>
                <p className="text-sm font-semibold">{e.parceiro}</p>
                <h3 className="text-lg font-bold">
                  {e.serie_maquinas.modelo}{' '}
                  <span className="tracking-wider">{e.serie_maquinas.serie}</span>
                </h3>
                <p className="text-sm">
                  Recebida em {formatarData(e.data_movimento)} por {e.unidade_destino} • Sem NF • Por {e.quem}
                </p>
                <p className="text-sm font-semibold">{descreverSituacao(e.serie_maquinas)}</p>
              </div>
              {devolvendo === e.id ? (
                <Devolver entrada={e} aoTerminar={terminar} aoCancelar={() => setDevolvendo('')} />
              ) : (
                <button
                  type="button"
                  className={BOTAO_CLARO}
                  onClick={() => {
                    setDevolvendo(e.id);
                    setAviso('');
                  }}
                >
                  <Undo2 className="w-4 h-4" />
                  Devolver ao parceiro
                </button>
              )}
            </article>
          ))}

          {acertadas.length > 0 && (
            <>
              <h2 className="text-lg font-bold pt-2">Já devolvidas ({acertadas.length})</h2>
              <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
                {acertadas.map((e) => {
                  const d = devolucoes.get(e.id)!;
                  return (
                    <li key={e.id} className="px-4 py-3">
                      <p className="font-bold">
                        {e.parceiro} • {e.serie_maquinas.modelo}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-2 font-semibold tracking-wider">
                        {e.serie_maquinas.serie}
                        <ArrowRight aria-label="devolvida com" className="w-4 h-4 text-slate-500" />
                        {d.serie_maquinas.serie}
                      </p>
                      <p className="text-sm text-slate-600">
                        Recebida por {e.unidade_destino} • Devolvida por {d.unidade_origem} • Sem NF •
                        Por {d.quem}
                      </p>
                      <p className="text-sm text-slate-600">
                        Diferença de estoque de {formatarData(e.data_movimento)} a{' '}
                        {formatarData(d.data_movimento)} ({contarDias(e.data_movimento, d.data_movimento)})
                      </p>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {registros.length === LIMITE && (
            <p className="text-sm text-slate-600">
              Mostrando os {LIMITE} registros mais recentes. Os outros estão no Relatório.
            </p>
          )}
        </>
      )}
    </section>
  );
}

// Campos iguais no recebimento e na devolução
function useAcerto() {
  const [serie, setSerie] = useState('');
  const [conferida, setConferida] = useState(false);
  const [data, setData] = useState(diaDeHoje());
  const [observacao, setObservacao] = useState('');
  const [quem, setQuem] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => setQuem(localStorage.getItem(CHAVE_QUEM) ?? ''), []);

  async function enviar(funcao: string, dados: Record<string, string | null>) {
    if (!supabase || salvando) return false;
    setSalvando(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    const { error } = await supabase.rpc(funcao, {
      ...dados,
      p_serie: serie,
      p_data: data,
      p_observacao: observacao,
      p_quem: quem,
    });
    setSalvando(false);
    if (error) setErro(mensagemDeErro(error));
    return !error;
  }

  const campoDaSerie = (texto: string) => (
    <label className={rotulo}>
      {texto}
      <input
        required
        autoComplete="off"
        spellCheck={false}
        maxLength={40}
        value={serie}
        onChange={(e) => {
          setSerie(e.target.value);
          setConferida(false);
          setErro('');
        }}
        className={`${CAMPO} !text-xl !font-bold tracking-wider`}
      />
    </label>
  );

  const resto = (
    <>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className={rotulo}>
          Data
          <input required type="date" value={data} onChange={(e) => setData(e.target.value)} className={CAMPO} />
        </label>
        <label className={rotulo}>
          Quem está registrando
          <input required maxLength={60} value={quem} onChange={(e) => setQuem(e.target.value)} className={CAMPO} />
        </label>
        <label className={rotulo}>
          Observação (opcional)
          <input maxLength={300} value={observacao} onChange={(e) => setObservacao(e.target.value)} className={CAMPO} />
        </label>
      </div>
      <label className="flex items-start gap-3 text-sm font-medium text-slate-800">
        <input
          required
          type="checkbox"
          checked={conferida}
          onChange={(e) => setConferida(e.target.checked)}
          className="mt-0.5 w-5 h-5 accent-orange-600"
        />
        Conferi a série e o modelo na plaqueta
      </label>
      {erro && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {erro}
        </p>
      )}
    </>
  );

  return { serie, salvando, enviar, campoDaSerie, resto };
}

function Receber({
  parceiros,
  aoTerminar,
  aoCancelar,
}: {
  parceiros: string[];
  aoTerminar: (texto: string) => void;
  aoCancelar: () => void;
}) {
  const loja = useLoja();
  const { serie, salvando, enviar, campoDaSerie, resto } = useAcerto();
  const [parceiro, setParceiro] = useState('');
  const [modelo, setModelo] = useState('');
  const [unidade, setUnidade] = useState(loja ?? '');
  const [modelos, setModelos] = useState<string[]>([]);
  useEffect(() => {
    buscarModelos().then(setModelos);
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    // "agro sul" e "Agro Sul" são o mesmo parceiro
    const digitado = parceiro.trim().replace(/\s+/g, ' ');
    const nome = parceiros.find((p) => p.toLowerCase() === digitado.toLowerCase()) ?? digitado;
    const certo = await enviar('serie_receber_de_parceiro', {
      p_parceiro: nome,
      p_unidade: unidade,
      p_modelo: modelo,
    });
    if (certo) aoTerminar(`${modelo.toUpperCase()} ${serie} recebida de ${nome}. Já pode ser vendida.`);
  }

  return (
    <form onSubmit={salvar} className={bloco}>
      <h2 className="text-lg font-bold">Receber máquina de parceiro</h2>
      <datalist id="parceiros">
        {parceiros.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="modelos-parceiro">
        {modelos.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className={rotulo}>
          Loja parceira
          <input
            required
            autoFocus
            list="parceiros"
            autoComplete="off"
            maxLength={80}
            value={parceiro}
            onChange={(e) => setParceiro(e.target.value)}
            className={CAMPO}
          />
        </label>
        {loja ? (
          <p className="text-sm text-slate-700 self-center">
            Entra em: <strong>{loja}</strong>
          </p>
        ) : (
          <label className={rotulo}>
            Entra em
            <select required value={unidade} onChange={(e) => setUnidade(e.target.value)} className={CAMPO}>
              <option value="">Escolha</option>
              {LOJAS.map((l) => (
                <option key={l.nome}>{l.nome}</option>
              ))}
            </select>
          </label>
        )}
        {campoDaSerie('Série da plaqueta')}
        <label className={rotulo}>
          Modelo
          <input
            required
            list="modelos-parceiro"
            autoComplete="off"
            maxLength={40}
            value={modelo}
            onChange={(e) => setModelo(e.target.value)}
            placeholder="Ex.: MS 170"
            className={`${CAMPO} !text-xl !font-bold`}
          />
        </label>
      </div>
      {resto}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={salvando} className={BOTAO}>
          {salvando ? 'Registrando...' : 'Registrar entrada'}
        </button>
        <button type="button" disabled={salvando} onClick={aoCancelar} className={BOTAO_CLARO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Devolver({
  entrada,
  aoTerminar,
  aoCancelar,
}: {
  entrada: Registro;
  aoTerminar: (texto: string) => void;
  aoCancelar: () => void;
}) {
  const { serie, salvando, enviar, campoDaSerie, resto } = useAcerto();
  const { modelo, serie: recebida } = entrada.serie_maquinas;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const certo = await enviar('serie_devolver_a_parceiro', { p_entrada: entrada.id });
    if (certo) aoTerminar(`Devolução a ${entrada.parceiro} registrada: veio ${recebida}, voltou ${serie.trim()}.`);
  }

  return (
    <form onSubmit={salvar} className={bloco}>
      <p className="text-sm text-slate-700">
        Pode ser outro número, desde que seja {modelo} e esteja em estoque.
      </p>
      {campoDaSerie('Série da máquina devolvida')}
      {resto}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={salvando} className={BOTAO}>
          {salvando ? 'Registrando...' : 'Registrar devolução'}
        </button>
        <button type="button" disabled={salvando} onClick={aoCancelar} className={BOTAO_CLARO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
