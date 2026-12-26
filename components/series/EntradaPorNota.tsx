'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { CheckCheck, FileUp } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje } from '@/components/oficina/comum';
import { lojaDoCnpj } from '@/lib/lojas';
import { MaquinaNaNota, NotaLida, lerNota, maquinasDaNota } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';
import {
  Registro,
  avisoDeRepetidas,
  buscarModelos,
  ehExcel,
  buscarRegistros,
  buscarTrocas,
  guardarNota,
  mensagemDeErro,
} from './comum';
import { CampoQuem } from './Pessoas';
import { CaixaDeRepetidas, consultarRegistros, ondeJaEsta } from './Repetidas';
import { COR_DA_TROCA } from './TrocaDeChassi';

const CHAVE_QUEM = 'cial-series-quem';

// Compra com várias máquinas: a nota abre com todas as séries marcadas, a pessoa desmarca a que
// estiver diferente da plaqueta e registra tudo de uma vez.
// Cada máquina passa pela mesma conferência do banco que o registro avulso.
export default function EntradaPorNota({
  aoCancelar,
  aoAbrirPlanilha,
}: {
  aoCancelar: () => void;
  aoAbrirPlanilha: (arquivo: File) => void;
}) {
  const [modelos, setModelos] = useState<string[]>([]);
  const [nota, setNota] = useState<NotaLida | null>(null);
  const [maquinas, setMaquinas] = useState<MaquinaNaNota[]>([]);
  // Séries desmarcadas uma a uma, com o número da plaqueta. Vazio = a máquina não entra.
  const [naPlaqueta, setNaPlaqueta] = useState<Record<string, string>>({});
  const [registros, setRegistros] = useState<Record<string, Registro | null>>({});
  const [semModelo, setSemModelo] = useState<string[]>([]);
  const [jaRegistradas, setJaRegistradas] = useState<Record<string, string>>({});
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [resultados, setResultados] = useState<Record<string, string>>({});
  const [data, setData] = useState(diaDeHoje());
  const [quem, setQuem] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setQuem(localStorage.getItem(CHAVE_QUEM) ?? '');
    buscarModelos().then(setModelos);
  }, []);

  const destino = nota ? lojaDoCnpj(nota.destinatario) : null;

  async function abrir(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo || !supabase) return;
    if (ehExcel(arquivo)) return aoAbrirPlanilha(arquivo);
    setNota(null);
    setErro('');
    setMarcadas([]);
    setResultados({});
    setNaPlaqueta({});
    setRegistros({});
    const lida = lerNota(await arquivo.text());
    if (!lida) return setErro('Este arquivo não é o XML de uma NF-e.');
    const para = lojaDoCnpj(lida.destinatario);
    if (lojaDoCnpj(lida.emitente)) {
      return setErro('Esta nota foi emitida pela CIAL. Use a aba Registrar para saída ou transferência.');
    }
    if (!para) return setErro('O destinatário desta nota não é uma loja da CIAL.');
    const todas = maquinasDaNota(lida, modelos);
    const lista = todas.filter((m) => m.modelo);
    setSemModelo(todas.filter((m) => !m.modelo).map((m) => m.serie));
    if (!lista.length) return setErro('Não achei números de série nesta nota. Use a aba Registrar.');
    // Fica disponível na aba Conferir. Se falhar, a entrada continua valendo.
    await guardarNota(lida, lista);
    const existentes = await consultarRegistros(lista.map((m) => m.serie));
    if (!existentes) return setErro('Não foi possível consultar o estoque. Confira a internet e tente de novo.');
    const trocadas = Object.entries(await buscarTrocas(lista.map((m) => m.serie))).filter(
      ([, t]) => t.entrada && t.chave === lida.chave
    );
    const jaEntraram = Object.fromEntries([
      ...lista
        .map((m) => [m.serie, ondeJaEsta(existentes[m.serie])])
        .filter(([, onde]) => onde),
      ...trocadas.map(([serie, t]) => [serie, `Entrou com troca de chassi: plaqueta ${t.plaqueta}`]),
    ]);
    setJaRegistradas(jaEntraram);
    setMarcadas(lista.map((m) => m.serie).filter((serie) => !jaEntraram[serie]));
    setMaquinas(lista);
    setNota(lida);
  }

  function marcar(serie: string, sim: boolean) {
    setMarcadas((c) => (sim ? [...c, serie] : c.filter((s) => s !== serie)));
    setNaPlaqueta((n) => {
      const resto = Object.fromEntries(Object.entries(n).filter(([s]) => s !== serie));
      return sim ? resto : { ...resto, [serie]: '' };
    });
  }

  async function digitarPlaqueta(serie: string, valor: string) {
    const nova = valor.replace(/\D/g, '').slice(0, 9);
    setNaPlaqueta((n) => ({ ...n, [serie]: nova }));
    if (nova.length < 9) return;
    const achado = (await buscarRegistros([nova]))[nova] ?? null;
    setRegistros((x) => ({ ...x, [nova]: achado }));
  }

  // Por que o número digitado ainda não serve. Vazio = pode registrar a troca.
  function problemaDaTroca(serie: string) {
    const nova = naPlaqueta[serie];
    if (nova.length < 9) return `Faltam ${9 - nova.length} números.`;
    if (nova === serie) return 'É o mesmo número da nota. Marque a caixa.';
    const outra = Object.entries(naPlaqueta).some(([s, n]) => s !== serie && n === nova);
    if (outra || maquinas.some((m) => m.serie === nova)) {
      return 'Este número já é de outra máquina desta nota.';
    }
    if (!(nova in registros)) return 'Conferindo o número...';
    const registro = registros[nova];
    return registro?.situacao === 'em_estoque' ? `Este número já está em estoque em ${registro.unidade}.` : '';
  }

  async function registrar() {
    if (!supabase || !nota || salvando) return;
    setSalvando(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    // Uma por vez: se a internet cair, as anteriores já ficaram registradas
    for (const m of maquinas.filter((x) => aRegistrar.includes(x.serie))) {
      const plaqueta = naPlaqueta[m.serie];
      const { data: r, error } = await supabase.rpc('serie_registrar', {
        p_operacao: 'Entrada',
        p_origem: null,
        p_destino: destino,
        p_serie: plaqueta || m.serie,
        p_troca: Boolean(plaqueta),
        p_modelo: m.modelo,
        p_leitura_ok: true,
        p_fonte: 'nota_fiscal',
        p_serie_fonte: m.serie,
        p_modelo_fonte: m.modelo,
        p_nf: nota.numero,
        p_chave: nota.chave,
        p_data: data,
        p_observacao: null,
        p_quem: quem,
      });
      if (error) {
        setErro(`Parou na série ${m.serie}. ${mensagemDeErro(error)}`);
        break;
      }
      setMarcadas((c) => c.filter((s) => s !== m.serie));
      setResultados((x) => ({
        ...x,
        [m.serie]: r.status === 'APROVADO' ? 'APROVADO' : `${r.status}: ${r.observacao}`,
      }));
    }
    setSalvando(false);
  }

  const livres = maquinas
    .map((m) => m.serie)
    .filter((serie) => !resultados[serie] && !jaRegistradas[serie]);
  const todasMarcadas = livres.every((serie) => marcadas.includes(serie));
  const comPlaqueta = livres.filter((serie) => naPlaqueta[serie]);
  const problemas = comPlaqueta.filter((serie) => problemaDaTroca(serie));
  const aRegistrar = livres.filter((serie) => marcadas.includes(serie) || naPlaqueta[serie]);

  const repetidas = maquinas
    .filter((m) => jaRegistradas[m.serie])
    .map((m) => ({ ...m, onde: jaRegistradas[m.serie] }));
  const grupos = Array.from(new Set(maquinas.map((m) => m.modelo)));

  return (
    <section className="max-w-2xl space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <p className="text-slate-700">
          Abra o XML da nota de compra. As séries já vêm marcadas: desmarque só a que estiver diferente
          da plaqueta ou que não chegou.
        </p>
        <label className={`${nota ? BOTAO_CLARO : BOTAO} cursor-pointer`}>
          <FileUp className="w-4 h-4" />
          {nota ? 'Abrir outra nota' : 'Abrir XML da nota'}
          <input type="file" accept=".xml,text/xml,.xlsx,.xlsm" onChange={abrir} className="sr-only" />
        </label>
        {nota && (
          <p>
            <strong>NF {nota.numero}</strong> para {destino} • {maquinas.length}{' '}
            {maquinas.length === 1 ? 'máquina' : 'máquinas'}
          </p>
        )}
        {nota && (
          <CaixaDeRepetidas
            titulo={`${repetidas.length} ${
              repetidas.length === 1 ? 'série repetida, que não entra' : 'séries repetidas, que não entram'
            } de novo`}
            lista={repetidas}
          />
        )}
        {nota && livres.length > 0 && (
          <button
            type="button"
            disabled={salvando}
            onClick={() => {
              setMarcadas(todasMarcadas ? [] : livres);
              setNaPlaqueta({});
            }}
            className={BOTAO_CLARO}
          >
            <CheckCheck className="w-4 h-4" />
            {todasMarcadas ? 'Desmarcar todas' : `Marcar todas (${livres.length})`}
          </button>
        )}
        {nota && (nota.repetidas.length > 0 || semModelo.length > 0) && (
          <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            {[
              avisoDeRepetidas(nota),
              semModelo.length > 0 &&
                `A nota não diz o modelo de ${semModelo.join(', ')}. Registre na aba Registrar.`,
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        {erro && (
          <p role="alert" className="text-sm text-red-700">
            {erro}
          </p>
        )}
      </div>

      {nota && (
        <>
          {grupos.map((modelo) => (
            <fieldset key={modelo} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <legend className="sr-only">{modelo}</legend>
              <h2 className="text-lg font-bold mb-2">
                {modelo}{' '}
                <span className="text-sm font-medium text-slate-600">
                  ({maquinas.filter((m) => m.modelo === modelo).length})
                </span>
              </h2>
              <ul className="grid sm:grid-cols-2 gap-x-6">
                {maquinas
                  .filter((m) => m.modelo === modelo)
                  .map((m) => {
                    const feito = resultados[m.serie] ?? jaRegistradas[m.serie];
                    const plaqueta = naPlaqueta[m.serie];
                    const desmarcada = !feito && plaqueta !== undefined;
                    const problema = desmarcada && plaqueta ? problemaDaTroca(m.serie) : '';
                    return (
                      <li
                        key={m.serie}
                        className={desmarcada ? `rounded-lg border px-3 pb-3 my-1 ${COR_DA_TROCA}` : ''}
                      >
                        <label className="flex items-start gap-3 py-2">
                          <input
                            type="checkbox"
                            disabled={Boolean(feito) || salvando}
                            checked={marcadas.includes(m.serie)}
                            onChange={(e) => marcar(m.serie, e.target.checked)}
                            className="mt-0.5 w-5 h-5 accent-orange-600"
                          />
                          <span>
                            <span
                              className={`font-semibold tracking-wider ${desmarcada ? 'line-through' : ''}`}
                            >
                              {m.serie}
                            </span>
                            {feito && (
                              <span
                                className={`block text-sm ${
                                  resultados[m.serie] ? 'text-slate-600' : 'font-semibold text-red-800'
                                }`}
                              >
                                {feito}
                              </span>
                            )}
                          </span>
                        </label>
                        {desmarcada && (
                          <>
                            <label className="block text-sm font-medium">
                              Número na plaqueta
                              <input
                                inputMode="numeric"
                                autoComplete="off"
                                disabled={salvando}
                                value={plaqueta}
                                onChange={(e) => digitarPlaqueta(m.serie, e.target.value)}
                                className={`${CAMPO} !font-bold tracking-wider`}
                              />
                            </label>
                            <p
                              aria-live="polite"
                              className={`mt-1 text-sm ${problema ? 'font-semibold text-red-800' : ''}`}
                            >
                              {!plaqueta
                                ? 'Deixe vazio se a máquina não chegou.'
                                : problema || 'Entra com este número, como troca de chassi.'}
                            </p>
                          </>
                        )}
                      </li>
                    );
                  })}
              </ul>
            </fieldset>
          ))}

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <CampoQuem rotulo="Quem conferiu" valor={quem} aoMudar={setQuem} />
              <label className="block text-sm font-medium text-slate-700">
                Data da entrada
                <input
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className={CAMPO}
                />
              </label>
            </div>
            {problemas.length > 0 && (
              <p role="alert" className="text-sm font-semibold text-red-800">
                Corrija ou apague o número da plaqueta de {problemas.join(', ')}.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={
                  salvando || !aRegistrar.length || problemas.length > 0 || !quem.trim() || !data
                }
                onClick={registrar}
                className={BOTAO}
              >
                {salvando
                  ? `Registrando... faltam ${aRegistrar.length}`
                  : `Registrar ${aRegistrar.length} ${aRegistrar.length === 1 ? 'máquina' : 'máquinas'}`}
              </button>
              <button type="button" disabled={salvando} onClick={aoCancelar} className={BOTAO_CLARO}>
                Cancelar
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
