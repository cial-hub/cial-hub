'use client';

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { FileUp, Mic } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, formatarData } from '@/components/oficina/comum';
import { lerNota, maquinasDaNota } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';
import { Ouvinte, criarOuvinte, escolherSerie, falar } from '@/lib/voz';
import { Conferencia, buscarModelos, buscarTrocas, guardarNota } from './comum';
import { COR_DA_TROCA } from './TrocaDeChassi';

// As séries da STIHL têm 9 números; antes disso a pessoa ainda está digitando
const SERIE_MINIMA = 9;

const VERDE = 'bg-emerald-50 border-emerald-600 text-emerald-900';
const VERMELHO = 'bg-red-50 border-red-600 text-red-900';
const AMARELO = 'bg-amber-50 border-amber-500 text-amber-900';

function explicar(c: Conferencia, modelo: string): { cor: string; texto: string } {
  const certo = c.fontes[0]?.modelo;
  switch (c.resultado) {
    case 'COMPATÍVEL':
      return { cor: VERDE, texto: `Esta série é de ${certo}.` };
    case 'IDENTIFICADA':
      return { cor: VERDE, texto: `Esta série é de ${certo}.` };
    case 'NÃO COMPATÍVEL':
      return { cor: VERMELHO, texto: `Esta série é de ${certo}, não de ${modelo.toUpperCase()}.` };
    case 'CONFERIR VERSÃO':
      return {
        cor: AMARELO,
        texto: `A fonte diz ${certo}, e você informou ${modelo.toUpperCase()}. O modelo é o mesmo, mas a versão não. Confira na plaqueta.`,
      };
    case 'FONTES DIFERENTES':
      return { cor: VERMELHO, texto: 'As notas ligam esta série a modelos diferentes. Veja abaixo.' };
    default:
      return {
        cor: AMARELO,
        texto: 'Esta série não está em nenhuma nota lida. Adicione o XML da nota de compra e confira de novo.',
      };
  }
}

// Resposta curta para ouvir: as letras do modelo saem separadas, "F S 221"
function paraFalar(c: Conferencia) {
  const modelo = c.fontes[0]?.modelo.replace(/[A-Z]+/g, (letras) => letras.split('').join(' '));
  if (c.resultado === 'NÃO ENCONTRADA') return 'Série não encontrada';
  if (c.resultado === 'FONTES DIFERENTES') return 'Atenção, as notas têm modelos diferentes';
  if (c.resultado === 'IDENTIFICADA') return modelo;
  return `${c.resultado.toLowerCase()}. A série é de ${modelo}`;
}

const ERROS_DE_VOZ: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere o microfone para este site no navegador.',
  'service-not-allowed': 'O reconhecimento de voz está desligado neste aparelho.',
  'audio-capture': 'Não achei um microfone neste aparelho.',
  network: 'A voz precisa de internet. Confira a conexão e tente de novo.',
};

export default function ConferirSerie() {
  const [serie, setSerie] = useState('');
  const [modelo, setModelo] = useState('');
  const [modelos, setModelos] = useState<string[]>([]);
  const [conferencia, setConferencia] = useState<{ dados: Conferencia; modelo: string } | null>(null);
  const [plaqueta, setPlaqueta] = useState('');
  const [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [lidas, setLidas] = useState<string[]>([]);
  const [tentativa, setTentativa] = useState(0);
  const [temVoz, setTemVoz] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const [avisoDeVoz, setAvisoDeVoz] = useState('');
  const ouvinte = useRef<Ouvinte | null>(null);
  const responderFalando = useRef(false);
  const campoSerie = useRef<HTMLInputElement>(null);

  useEffect(() => {
    buscarModelos().then(setModelos);
    setTemVoz(Boolean(criarOuvinte()));
    return () => ouvinte.current?.abort();
  }, []);

  function ouvir() {
    if (ouvindo) {
      ouvinte.current?.abort();
      return;
    }
    const novo = criarOuvinte();
    if (!novo) return;
    ouvinte.current = novo;
    setAvisoDeVoz('');
    novo.onresult = (e) => {
      const ouvida = escolherSerie(
        Array.from(e.results[0]).map((o) => o.transcript),
        SERIE_MINIMA
      );
      if (ouvida.length !== SERIE_MINIMA) {
        setSerie(ouvida);
        setAvisoDeVoz(
          ouvida
            ? `Ouvi ${ouvida.length} números, e a série tem ${SERIE_MINIMA}. Corrija ou fale de novo, um número por vez.`
            : 'Não entendi os números. Fale um por vez, sem pausa longa.'
        );
        return;
      }
      responderFalando.current = true;
      setSerie(ouvida);
      setTentativa((t) => t + 1);
      setAvisoDeVoz('Confira se o número que ouvi é igual ao da plaqueta.');
    };
    novo.onerror = ({ error }) => {
      if (error !== 'aborted') {
        setAvisoDeVoz(ERROS_DE_VOZ[error] ?? 'Não ouvi nada. Toque em Falar a série e tente de novo.');
      }
    };
    novo.onend = () => setOuvindo(false);
    try {
      novo.start();
      setOuvindo(true);
    } catch {
      setAvisoDeVoz('Não foi possível ligar o microfone. Tente de novo.');
    }
  }

  // Confere sozinho enquanto a pessoa digita ou o leitor de código de barras escreve
  useEffect(() => {
    const limpa = serie.replace(/\s/g, '');
    setErro('');
    if (limpa.length < SERIE_MINIMA) {
      setConferencia(null);
      setBuscando(false);
      return;
    }
    let cancelado = false;
    setBuscando(true);
    const espera = setTimeout(async () => {
      if (!supabase) return;
      const [{ data, error }, trocas] = await Promise.all([
        supabase.rpc('serie_conferir', { p_serie: limpa, p_modelo: modelo }),
        buscarTrocas([limpa]),
      ]);
      if (cancelado) return;
      setPlaqueta(trocas[limpa]?.plaqueta ?? '');
      setBuscando(false);
      setConferencia(error ? null : { dados: data as Conferencia, modelo: modelo.trim() });
      if (!error && responderFalando.current) falar(paraFalar(data as Conferencia));
      responderFalando.current = false;
      if (error) setErro('Não foi possível conferir. Confira a internet e tente de novo.');
    }, 250);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [serie, modelo, tentativa]);

  // Enter (o leitor manda um no fim) confere de novo e deixa a série pronta para a próxima
  function aoTeclarEnter(e: FormEvent) {
    e.preventDefault();
    setTentativa((t) => t + 1);
    campoSerie.current?.select();
  }

  async function adicionarNotas(e: ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(e.target.files ?? []);
    e.target.value = '';
    setLendo(true);
    setLidas([]);
    for (const arquivo of arquivos) {
      const nota = lerNota(await arquivo.text());
      const maquinas = nota ? maquinasDaNota(nota, modelos).filter((m) => m.modelo) : [];
      let texto: string;
      if (!nota) texto = `${arquivo.name}: não é o XML de uma NF-e`;
      else if (!maquinas.length) texto = `NF ${nota.numero}: nenhuma série encontrada`;
      else {
        const r = await guardarNota(nota, maquinas);
        texto = r.erro
          ? `NF ${nota.numero}: ${r.erro}`
          : `NF ${nota.numero}: ${maquinas.length} ${maquinas.length === 1 ? 'série' : 'séries'}, ${r.novas} ${r.novas === 1 ? 'nova' : 'novas'}`;
      }
      setLidas((l) => [...l, texto]);
    }
    setLendo(false);
    setTentativa((t) => t + 1);
  }

  const resposta = conferencia && explicar(conferencia.dados, conferencia.modelo);

  return (
    <section className="max-w-2xl space-y-4">
      <form
        onSubmit={aoTeclarEnter}
        className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4"
      >
        <datalist id="modelos-conferir">
          {modelos.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block text-sm font-medium text-slate-700">
            Número de série
            <input
              ref={campoSerie}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={40}
              value={serie}
              onChange={(e) => {
                setSerie(e.target.value);
                setAvisoDeVoz('');
              }}
              className={`${CAMPO} !text-xl !font-bold tracking-wider`}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Comparar com o modelo (opcional)
            <input
              list="modelos-conferir"
              autoComplete="off"
              maxLength={40}
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              placeholder="Ex.: FS 221"
              className={`${CAMPO} !text-xl !font-bold`}
            />
          </label>
        </div>
        {temVoz && (
          <div className="space-y-2">
            <button
              type="button"
              aria-pressed={ouvindo}
              onClick={ouvir}
              className={`${ouvindo ? BOTAO : BOTAO_CLARO} w-full sm:w-auto !text-base`}
            >
              <Mic className={`w-5 h-5 ${ouvindo ? 'animate-pulse' : ''}`} />
              {ouvindo ? 'Ouvindo... fale os 9 números' : 'Falar a série'}
            </button>
            {avisoDeVoz && (
              <p aria-live="polite" className="text-sm text-slate-700">
                {avisoDeVoz}
              </p>
            )}
          </div>
        )}
        <button type="submit" className="sr-only">
          Conferir
        </button>
        {erro && (
          <p role="alert" className="text-sm text-red-700">
            {erro}
          </p>
        )}
      </form>

      {buscando && !conferencia && <p className="text-slate-500">Procurando a série...</p>}

      {conferencia && plaqueta && (
        <p role="alert" className={`rounded-xl border border-l-8 p-5 font-semibold ${COR_DA_TROCA}`}>
          Troca de chassi: este é o número da nota. Na plaqueta da máquina está {plaqueta}.
        </p>
      )}

      {conferencia && resposta && (
        <div
          role="status"
          className={`rounded-xl border border-l-8 p-5 ${resposta.cor} ${buscando ? 'opacity-50' : ''}`}
        >
          {conferencia.dados.resultado === 'IDENTIFICADA' ? (
            <>
              <p className="text-sm font-semibold">Modelo da máquina</p>
              <h2 className="text-4xl font-bold">{conferencia.dados.fontes[0].modelo}</h2>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold">{conferencia.dados.resultado}</h2>
              <p className="mt-1 text-lg">{resposta.texto}</p>
            </>
          )}
          {conferencia.dados.fontes.length > 0 && (
            <ul className="mt-3 text-sm space-y-1">
              {conferencia.dados.fontes.map((f, i) => (
                <li key={i}>
                  {f.fonte}
                  {f.nf_numero && ` ${f.nf_numero}`}
                  {f.nf_data && ` de ${formatarData(f.nf_data)}`}: <strong>{f.modelo}</strong>
                </li>
              ))}
            </ul>
          )}
          {conferencia.dados.resultado !== 'NÃO ENCONTRADA' && (
            <p className="mt-3 text-sm">
              {conferencia.dados.situacao === 'em_estoque'
                ? `Em estoque em ${conferencia.dados.unidade}.`
                : conferencia.dados.situacao === 'saiu'
                  ? 'Já saiu do estoque.'
                  : 'Ainda sem entrada no estoque.'}
            </p>
          )}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">Notas usadas na conferência</h2>
        <p className="text-sm text-slate-600">
          Adicione os XML das notas da STIHL, vários de uma vez. Isso não dá entrada no estoque.
        </p>
        <label className={`${BOTAO_CLARO} cursor-pointer`}>
          <FileUp className="w-4 h-4" />
          {lendo ? 'Lendo...' : 'Adicionar XML'}
          <input
            type="file"
            multiple
            disabled={lendo}
            accept=".xml,text/xml"
            onChange={adicionarNotas}
            className="sr-only"
          />
        </label>
        {lidas.length > 0 && (
          <ul aria-label="Notas lidas" className="text-sm text-slate-700 space-y-1">
            {lidas.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
