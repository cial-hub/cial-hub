'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { CheckCheck, FileUp } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje } from '@/components/oficina/comum';
import { lojaDoCnpj } from '@/lib/lojas';
import { MaquinaNaNota, NotaLida, lerNota, maquinasDaNota } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';
import { Maquina, avisoDeRepetidas, buscarModelos, descreverSituacao, guardarNota, mensagemDeErro } from './comum';

const CHAVE_QUEM = 'cial-series-quem';

// Compra com várias máquinas: marca-se cada série conferida na plaqueta e registra tudo de uma vez.
// Cada máquina passa pela mesma conferência do banco que o registro avulso.
export default function EntradaPorNota({ aoCancelar }: { aoCancelar: () => void }) {
  const [modelos, setModelos] = useState<string[]>([]);
  const [nota, setNota] = useState<NotaLida | null>(null);
  const [maquinas, setMaquinas] = useState<MaquinaNaNota[]>([]);
  const [semModelo, setSemModelo] = useState<string[]>([]);
  const [jaRegistradas, setJaRegistradas] = useState<Record<string, string>>({});
  const [conferidas, setConferidas] = useState<string[]>([]);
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
    setNota(null);
    setErro('');
    setConferidas([]);
    setResultados({});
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
    const { data: existentes, error } = await supabase
      .from('serie_maquinas')
      .select('id, modelo, serie, situacao, unidade, modelo_confirmado')
      .in('serie', lista.map((m) => m.serie))
      .eq('situacao', 'em_estoque')
      .returns<Maquina[]>();
    if (error) return setErro('Não foi possível consultar o estoque. Confira a internet e tente de novo.');
    setJaRegistradas(Object.fromEntries(existentes.map((m) => [m.serie, descreverSituacao(m)])));
    setMaquinas(lista);
    setNota(lida);
  }

  async function registrar() {
    if (!supabase || !nota || salvando) return;
    setSalvando(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    // Uma por vez: se a internet cair, as anteriores já ficaram registradas
    for (const m of maquinas.filter((x) => conferidas.includes(x.serie))) {
      const { data: r, error } = await supabase.rpc('serie_registrar', {
        p_operacao: 'Entrada',
        p_origem: null,
        p_destino: destino,
        p_serie: m.serie,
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
      setConferidas((c) => c.filter((s) => s !== m.serie));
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
  const todasMarcadas = conferidas.length === livres.length;

  const grupos = Array.from(new Set(maquinas.map((m) => m.modelo)));

  return (
    <section className="max-w-2xl space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <p className="text-slate-700">
          Abra o XML da nota de compra e marque as séries, uma a uma ou todas de vez. Desmarque a que
          estiver diferente da plaqueta.
        </p>
        <label className={`${nota ? BOTAO_CLARO : BOTAO} cursor-pointer`}>
          <FileUp className="w-4 h-4" />
          {nota ? 'Abrir outra nota' : 'Abrir XML da nota'}
          <input type="file" accept=".xml,text/xml" onChange={abrir} className="sr-only" />
        </label>
        {nota && (
          <p>
            <strong>NF {nota.numero}</strong> para {destino} • {maquinas.length}{' '}
            {maquinas.length === 1 ? 'máquina' : 'máquinas'}
          </p>
        )}
        {nota && livres.length > 0 && (
          <button
            type="button"
            disabled={salvando}
            onClick={() => setConferidas(todasMarcadas ? [] : livres)}
            className={todasMarcadas ? BOTAO_CLARO : BOTAO}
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
                    return (
                      <li key={m.serie}>
                        <label className="flex items-start gap-3 py-2">
                          <input
                            type="checkbox"
                            disabled={Boolean(feito) || salvando}
                            checked={conferidas.includes(m.serie)}
                            onChange={(e) =>
                              setConferidas((c) =>
                                e.target.checked ? [...c, m.serie] : c.filter((s) => s !== m.serie)
                              )
                            }
                            className="mt-0.5 w-5 h-5 accent-orange-600"
                          />
                          <span>
                            <span className="font-semibold tracking-wider">{m.serie}</span>
                            {feito && <span className="block text-sm text-slate-600">{feito}</span>}
                          </span>
                        </label>
                      </li>
                    );
                  })}
              </ul>
            </fieldset>
          ))}

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm font-medium text-slate-700">
                Quem conferiu
                <input
                  maxLength={60}
                  value={quem}
                  onChange={(e) => setQuem(e.target.value)}
                  className={CAMPO}
                />
              </label>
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
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={salvando || !conferidas.length || !quem.trim() || !data}
                onClick={registrar}
                className={BOTAO}
              >
                {salvando ? `Registrando... faltam ${conferidas.length}` : `Registrar conferidas (${conferidas.length})`}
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
