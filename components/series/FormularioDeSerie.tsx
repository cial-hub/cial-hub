'use client';

import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Copy, FileUp } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, mesmoTexto } from '@/components/oficina/comum';
import { LOJAS, empresaDaNota, useLoja } from '@/lib/lojas';
import { MaquinaNaNota, NotaLida, lerNota, maquinasDaNota, modeloDoItem } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';
import {
  CORES,
  FONTES,
  Movimentacao,
  OPERACOES,
  Operacao,
  Conferencia,
  Registro,
  Status,
  avisoDeRepetidas,
  buscarModelos,
  buscarRegistros,
  mensagemDeErro,
  motivoDeRepetida,
  podeSerLiberada,
  Trocas,
  buscarTrocas,
  textoPadrao,
} from './comum';
import LiberarRepetida, { Liberacao } from './LiberarRepetida';
import { CampoQuem } from './Pessoas';
import { COR_DA_TROCA } from './TrocaDeChassi';

const CHAVE_QUEM = 'cial-series-quem';
const rotulo = 'block text-sm font-medium text-slate-700';
const bloco = 'bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4';

interface Resultado {
  troca: boolean;
  status: Status;
  observacao: string;
  texto: string;
}

export default function FormularioDeSerie({
  corrigir,
  aoTerminar,
  aoCancelar,
}: {
  corrigir?: Movimentacao;
  aoTerminar?: () => void;
  aoCancelar?: () => void;
}) {
  const loja = useLoja();
  const [operacao, setOperacao] = useState<Operacao>(corrigir?.operacao ?? 'Entrada');
  const [unidade, setUnidade] = useState(
    corrigir?.unidade_origem ?? corrigir?.unidade_destino ?? loja ?? ''
  );
  const [destino, setDestino] = useState(
    corrigir?.operacao === 'Transferência' ? corrigir.unidade_destino ?? '' : ''
  );
  const [serie, setSerie] = useState(corrigir?.serie_maquinas?.serie ?? '');
  const [modelo, setModelo] = useState(corrigir?.modelo_lido ?? '');
  const [leituraOk, setLeituraOk] = useState(false);
  const [fonte, setFonte] = useState(corrigir?.origem_dado ?? '');
  const [serieFonte, setSerieFonte] = useState(corrigir?.serie_fonte ?? '');
  const [modeloFonte, setModeloFonte] = useState(corrigir?.modelo_fonte ?? '');
  const [nf, setNf] = useState(corrigir?.nf_numero ?? '');
  const [chave, setChave] = useState(corrigir?.nf_chave ?? '');
  const [data, setData] = useState(corrigir?.data_movimento ?? diaDeHoje());
  const [observacao, setObservacao] = useState('');
  const [quem, setQuem] = useState('');

  const [modelos, setModelos] = useState<string[]>([]);
  const [nota, setNota] = useState<NotaLida | null>(null);
  const [item, setItem] = useState(-1);
  const [maquinas, setMaquinas] = useState<MaquinaNaNota[]>([]);
  const [registros, setRegistros] = useState<Record<string, Registro>>({});
  const [trocas, setTrocas] = useState<Trocas>({});
  const [troca, setTroca] = useState(false);
  const [liberacao, setLiberacao] = useState<Liberacao | null>(null);
  const [avisoDaNota, setAvisoDaNota] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    setQuem(localStorage.getItem(CHAVE_QUEM) ?? '');
    buscarModelos().then(setModelos);
  }, []);

  const foraDoCatalogo =
    modelo.trim() && modelos.length > 0 && !modelos.some((m) => mesmoTexto(m, modelo));
  const duvidosa = /[OISB]/i.test(serie);

  const serieLimpa = serie.replace(/\s/g, '').toUpperCase();
  const registro = registros[serieLimpa];
  const repetida = motivoDeRepetida(registro, operacao, corrigir?.id);
  const bloqueada = Boolean(repetida) && !liberacao;
  // A liberação vale para uma série em uma operação
  useEffect(() => setLiberacao(null), [serieLimpa, operacao]);

  // A plaqueta tem um número e a fonte outro: só vale se a pessoa confirmar a troca de chassi
  const fonteLimpa = serieFonte.replace(/\s/g, '').toUpperCase();
  const difere = Boolean(fonte && fonteLimpa) && serieLimpa.length >= 9 && fonteLimpa !== serieLimpa;
  const trocaConhecida = difere && trocas[fonteLimpa]?.plaqueta.toUpperCase() === serieLimpa;

  // O modelo desta série, pelo registro já conferido ou pela nota
  const modeloDaSerie = registro?.modelo_confirmado
    ? registro.modelo
    : fonteLimpa === serieLimpa
      ? modeloFonte
      : '';
  const outroModelo = Boolean(modelo.trim() && modeloDaSerie) && !mesmoTexto(modelo, modeloDaSerie);

  // Uma série não pode ser registrada duas vezes: avisa antes de enviar
  useEffect(() => {
    if (serieLimpa.length < 5) return;
    let cancelado = false;
    const espera = setTimeout(async () => {
      const achados = await buscarRegistros([serieLimpa]);
      if (!cancelado) setRegistros((r) => ({ ...r, ...achados }));
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [serieLimpa]);

  // Série e modelo vêm da nota; a pessoa confere na plaqueta e marca a caixa
  function usarMaquina(m: MaquinaNaNota, conhecidas = trocas, qual = operacao) {
    // Entrou com outro chassi: na saída a máquina é a da plaqueta
    const plaqueta = qual === 'Entrada' ? undefined : conhecidas[m.serie]?.plaqueta;
    setTroca(false);
    setSerie(plaqueta ?? m.serie);
    setModelo(m.modelo);
    setLeituraOk(false);
    setFonte('nota_fiscal');
    setSerieFonte(m.serie);
    setModeloFonte(m.modelo);
    if (plaqueta) {
      setAvisoDaNota(`A nota traz ${m.serie}, e esta máquina entrou com a plaqueta ${plaqueta}.`);
      return;
    }
    setAvisoDaNota(
      m.modelo
        ? `Preenchi a série ${m.serie} e o modelo ${m.modelo} pela nota. Confira na plaqueta.`
        : `Preenchi a série ${m.serie} pela nota, mas ela não diz o modelo. Digite o modelo.`
    );
  }

  function aoDigitarSerie(valor: string) {
    setSerie(valor);
    setLeituraOk(false);
    setTroca(false);
    if (nota && maquinas.length > 1) {
      const limpa = valor.replace(/\s/g, '');
      const achada = maquinas.find((m) => m.serie === limpa);
      // Corrigindo o número de uma máquina da nota: a fonte continua sendo a mesma máquina
      if (!achada && fonte && serieFonte) {
        setAvisoDaNota('');
        return;
      }
      setFonte(achada ? 'nota_fiscal' : '');
      setSerieFonte(achada?.serie ?? '');
      setModeloFonte(achada?.modelo ?? '');
      setAvisoDaNota(
        achada
          ? `A série está na nota${achada.modelo && ` como ${achada.modelo}`}.`
          : limpa.length >= 9
            ? 'Esta série não está nesta nota. Confira a plaqueta e a nota.'
            : ''
      );
    } else if (!nota && !corrigir && avisoDaNota) {
      setFonte('');
      setSerieFonte('');
      setModeloFonte('');
      setAvisoDaNota('');
    }
  }

  // Sem nota aberta, procura a série nas notas já lidas (aba Conferir)
  useEffect(() => {
    if (nota || corrigir || serie.trim().length < 5) return;
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      const { data: c } = await supabase.rpc('serie_conferir', { p_serie: serie });
      const achada = c as Conferencia | null;
      if (cancelado || achada?.resultado !== 'IDENTIFICADA' || achada.fontes[0].ordem > 2) return;
      setFonte('nota_fiscal');
      setSerieFonte(achada.serie);
      setModeloFonte(achada.fontes[0].modelo);
      setAvisoDaNota(
        `Esta série está na NF ${achada.fontes[0].nf_numero} como ${achada.fontes[0].modelo}.`
      );
    }, 400);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [nota, corrigir, serie]);

  const daNota = nota && empresaDaNota(nota);

  async function abrirNota(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    const lida = lerNota(await arquivo.text());
    setNota(lida);
    setItem(-1);
    setMaquinas([]);
    if (!lida) {
      setAvisoDaNota('Este arquivo não é o XML de uma NF-e.');
      return;
    }
    setNf(lida.numero);
    setChave(lida.chave);
    setAvisoDaNota('');
    // O que veio da nota anterior sai; o que a pessoa digitou da plaqueta fica
    const digitada = serieLimpa && !maquinas.some((m) => m.serie === serieLimpa);
    if (serieLimpa && !digitada) {
      setSerie('');
      setModelo('');
    }
    if (!digitada) setLeituraOk(false);
    setFonte('');
    setSerieFonte('');
    setModeloFonte('');
    // A empresa vem da nota, e não de quem entrou no sistema
    const daNota = empresaDaNota(lida);
    const qual = daNota?.operacao ?? operacao;
    if (daNota) {
      setOperacao(qual);
      setUnidade(daNota.empresa);
      if (daNota.destino) setDestino(daNota.destino);
    } else if (!corrigir) {
      setUnidade(loja ?? '');
    }
    const lista = maquinasDaNota(lida, modelos);
    setMaquinas(lista);
    if (!lista.length) {
      // Sem série escrita: pelo menos o modelo dá para aproveitar
      const comModelo = lida.itens.flatMap((i, n) => (modeloDoItem(i.descricao, modelos) ? [n] : []));
      if (comModelo.length === 1) escolherItem(lida, comModelo[0]);
      else setAvisoDaNota('Não achei número de série nesta nota. Digite o da plaqueta.');
      return;
    }
    const { achados, conhecidas } = await consultarNota(lista);
    // Quem já digitou a série da plaqueta fica com ela, e a nota serve para comparar
    if (digitada) {
      const igual = lista.find((m) => m.serie === serieLimpa);
      const base = igual ?? (lista.length === 1 ? lista[0] : null);
      setFonte(base ? 'nota_fiscal' : '');
      setSerieFonte(base?.serie ?? '');
      setModeloFonte(base?.modelo ?? '');
      setAvisoDaNota(
        igual
          ? `A série está na nota${igual.modelo && ` como ${igual.modelo}`}.`
          : `A série digitada não está nesta nota${base ? `, que traz ${base.serie}` : ''}.`
      );
      return;
    }
    usarProxima(lista, achados, qual, conhecidas, lida.chave);
  }

  async function consultarNota(lista: MaquinaNaNota[]) {
    const series = lista.map((m) => m.serie);
    const conhecidas = await buscarTrocas(series);
    const achados = await buscarRegistros([
      ...series,
      ...Object.values(conhecidas).map((t) => t.plaqueta),
    ]);
    setTrocas(conhecidas);
    setRegistros((r) => ({ ...r, ...achados }));
    return { achados, conhecidas };
  }

  // A primeira da nota que ainda não foi registrada
  function usarProxima(
    lista: MaquinaNaNota[],
    achados: Record<string, Registro>,
    qual: Operacao,
    conhecidas: Trocas,
    chaveDaNota: string
  ) {
    const livre = lista.find((m) => {
      const t = conhecidas[m.serie];
      if (qual === 'Entrada' && t?.entrada && t.chave === chaveDaNota) return false;
      const daPlaqueta = qual === 'Entrada' ? undefined : t?.plaqueta;
      return !motivoDeRepetida(achados[daPlaqueta ?? m.serie], qual);
    });
    if (livre) usarMaquina(livre, conhecidas, qual);
    else setAvisoDaNota('Todas as séries desta nota já foram registradas.');
  }

  function escolherItem(lida: NotaLida, indice: number) {
    const achado = modeloDoItem(lida.itens[indice].descricao, modelos);
    setItem(indice);
    setFonte('nota_fiscal');
    setModelo((atual) => (atual.trim() ? atual : (achado ?? '')));
    setModeloFonte(achado ?? '');
    setSerieFonte('');
    setAvisoDaNota(
      `${achado ? `Modelo na nota: ${achado}.` : 'Não reconheci o modelo neste item.'} A nota não traz o número de série. Digite o da plaqueta e use outra fonte, se tiver.`
    );
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || salvando || bloqueada) return;
    setSalvando(true);
    setErro('');
    localStorage.setItem(CHAVE_QUEM, quem.trim());
    const sai = operacao === 'Saída' || operacao === 'Transferência';
    const { data: r, error } = await supabase.rpc('serie_registrar', {
      p_operacao: operacao,
      p_origem: sai ? unidade : null,
      p_destino: operacao === 'Transferência' ? destino : sai ? null : unidade,
      p_serie: serie,
      p_modelo: modelo,
      p_leitura_ok: leituraOk,
      p_fonte: fonte || null,
      p_serie_fonte: fonte ? serieFonte : null,
      p_modelo_fonte: fonte ? modeloFonte : null,
      p_nf: nf,
      p_chave: chave,
      p_data: data,
      p_observacao: observacao,
      p_quem: quem,
      p_corrigir: corrigir?.id ?? null,
      p_liberacao: liberacao?.id ?? null,
      p_troca: difere && (troca || trocaConhecida),
    });
    setSalvando(false);
    if (error) return setErro(mensagemDeErro(error));
    setCopiado(false);
    setResultado({
      status: r.status,
      troca: r.troca,
      observacao: r.observacao,
      texto: textoPadrao({
        status: r.status,
        operacao,
        unidade: operacao === 'Transferência' ? `${unidade} para ${destino}` : unidade,
        nf: nf.trim(),
        modelo: r.modelo,
        serie: r.serie,
        observacao: r.observacao,
      }),
    });
  }

  // Mantém operação, unidade e nota: a mesma NF costuma ter várias máquinas
  async function proxima() {
    // Consulta antes de abrir o formulário, para não apagar o que a pessoa já começou a digitar
    setSalvando(true);
    const consulta = maquinas.length ? await consultarNota(maquinas) : null;
    setSalvando(false);
    setResultado(null);
    setSerie('');
    setModelo('');
    setLeituraOk(false);
    setTroca(false);
    setFonte('');
    setSerieFonte('');
    setModeloFonte('');
    setObservacao('');
    setItem(-1);
    setAvisoDaNota('');
    if (consulta) {
      usarProxima(maquinas, consulta.achados, operacao, consulta.conhecidas, nota?.chave ?? '');
    }
  }

  if (resultado) {
    return (
      <section className="max-w-2xl space-y-4">
        {resultado.troca && (
          <p className={`rounded-xl border-l-8 border p-4 font-semibold ${COR_DA_TROCA}`}>
            {resultado.status === 'APROVADO'
              ? 'Troca de chassi registrada. Ela aparece na aba Trocas de chassi.'
              : 'Troca de chassi ainda não aprovada. Resolva a pendência abaixo.'}
          </p>
        )}
        <div role="status" className={`rounded-xl border-l-8 border p-5 ${CORES[resultado.status]}`}>
          <h2 className="text-2xl font-bold">{resultado.status}</h2>
          <pre className="mt-3 whitespace-pre-wrap font-sans text-base">
            {resultado.texto.split('\n').slice(1).join('\n')}
          </pre>
          {resultado.status !== 'APROVADO' && (
            <p className="mt-3 text-sm font-semibold">
              O estoque não mudou. O registro ficou em Pendências para corrigir.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={salvando} onClick={corrigir ? aoTerminar : proxima} className={BOTAO}>
            {corrigir ? 'Voltar para as pendências' : 'Registrar outra máquina'}
          </button>
          <button
            type="button"
            className={BOTAO_CLARO}
            onClick={() =>
              navigator.clipboard.writeText(resultado.texto).then(
                () => setCopiado(true),
                () => setErro('Não foi possível copiar neste aparelho.')
              )
            }
          >
            <Copy className="w-4 h-4" />
            {copiado ? 'Copiado' : 'Copiar resultado'}
          </button>
        </div>
        {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      </section>
    );
  }

  const seletorDeLoja = (valor: string, mudar: (v: string) => void, menos?: string) => (
    <select required value={valor} onChange={(e) => mudar(e.target.value)} className={CAMPO}>
      <option value="">Escolha</option>
      {LOJAS.filter((l) => l.nome !== menos).map((l) => (
        <option key={l.nome}>{l.nome}</option>
      ))}
    </select>
  );

  return (
    <form onSubmit={enviar} className="max-w-2xl space-y-4">
      <datalist id="modelos-stihl">
        {modelos.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <fieldset aria-label="Operação" className={bloco}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {OPERACOES.map((o) => (
            <button
              key={o.valor}
              type="button"
              aria-pressed={operacao === o.valor}
              onClick={() => setOperacao(o.valor)}
              className={`text-left rounded-lg border-2 p-3 transition ${
                operacao === o.valor
                  ? 'border-orange-600 bg-orange-50'
                  : 'border-slate-200 hover:border-orange-400'
              }`}
            >
              <span className="block font-bold">{o.valor}</span>
              <span className="block text-xs text-slate-600">{o.ajuda}</span>
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          {loja ? (
            <p className="text-sm text-slate-700 self-center">
              {operacao === 'Transferência' ? 'Sai de' : 'Unidade'}: <strong>{unidade}</strong>
            </p>
          ) : (
            <label className={rotulo}>
              {operacao === 'Transferência' ? 'Sai de' : 'Unidade'}
              {seletorDeLoja(unidade, setUnidade)}
            </label>
          )}
          {operacao === 'Transferência' && (
            <label className={rotulo}>
              Vai para
              {seletorDeLoja(destino, setDestino, unidade)}
            </label>
          )}
        </div>
      </fieldset>

      <section className={bloco}>
        <h2 className="text-lg font-bold">1. Plaqueta da máquina</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className={rotulo}>
            Número de série
            <input
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              value={serie}
              onChange={(e) => aoDigitarSerie(e.target.value)}
              className={`${CAMPO} !text-xl !font-bold tracking-wider`}
            />
          </label>
          <label className={rotulo}>
            Modelo
            <input
              required
              list="modelos-stihl"
              autoComplete="off"
              maxLength={40}
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              placeholder="Ex.: MS 170"
              className={`${CAMPO} !text-xl !font-bold`}
            />
          </label>
        </div>
        {outroModelo && (
          <p role="alert" className="text-sm font-semibold text-red-900 bg-red-50 border border-red-300 rounded-lg p-3">
            Modelo não compatível: a série {serieLimpa} é de {modeloDaSerie}, não de{' '}
            {modelo.trim().toUpperCase()}.
          </p>
        )}
        {repetida && (
          <div className="bg-red-50 border border-red-300 rounded-lg p-3 space-y-3">
            <p role="alert" className="text-sm font-semibold text-red-900">
              Número repetido: a série {serieLimpa} {repetida}.
            </p>
            {liberacao ? (
              <p role="status" className="text-sm font-semibold text-emerald-900">
                Liberado por {liberacao.quem}. Registre em até 15 minutos.
              </p>
            ) : (
              podeSerLiberada(registro, operacao) &&
              (outroModelo ? (
                <p className="text-sm text-red-900">Corrija o modelo antes de pedir a liberação.</p>
              ) : (
                <LiberarRepetida
                  key={`${serieLimpa} ${operacao}`}
                  serie={serieLimpa}
                  operacao={operacao}
                  aoLiberar={setLiberacao}
                />
              ))
            )}
          </div>
        )}
        {difere && (
          <div className={`rounded-lg border border-l-8 p-3 space-y-2 ${COR_DA_TROCA}`}>
            <p className="font-semibold">
              Na nota: <span className="tracking-wider line-through">{fonteLimpa}</span> • Na plaqueta:{' '}
              <span className="tracking-wider">{serieLimpa}</span>
            </p>
            {trocaConhecida ? (
              <p className="text-sm">Troca de chassi já registrada na entrada desta máquina.</p>
            ) : (
              <label className="flex items-start gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={troca}
                  onChange={(e) => setTroca(e.target.checked)}
                  className="mt-0.5 w-5 h-5 accent-fuchsia-700"
                />
                Registrar como troca de chassi: é a máquina desta nota, com outro número na plaqueta
              </label>
            )}
          </div>
        )}
        {duvidosa && (
          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            A série tem letra que se confunde com número (O e 0, I e 1, S e 5, B e 8). Confira na
            plaqueta.
          </p>
        )}
        {foraDoCatalogo && (
          <p className="text-sm text-slate-600">
            Este modelo não está no catálogo da CIAL. Confira se foi digitado certo.
          </p>
        )}
        <label className="flex items-start gap-3 text-sm font-medium text-slate-800">
          <input
            type="checkbox"
            checked={leituraOk}
            onChange={(e) => setLeituraOk(e.target.checked)}
            className="mt-0.5 w-5 h-5 accent-orange-600"
          />
          Conferi na plaqueta: a série está legível, completa e igual, e o modelo é este
        </label>
      </section>

      <section className={bloco}>
        <h2 className="text-lg font-bold">2. Nota fiscal</h2>
        <div>
          <label className={`${BOTAO_CLARO} cursor-pointer`}>
            <FileUp className="w-4 h-4" />
            Ler XML da NF-e
            <input type="file" accept=".xml,text/xml" onChange={abrirNota} className="sr-only" />
          </label>
        </div>
        {nota && nota.itens.length > 1 && maquinas.length === 0 && (
          <label className={rotulo}>
            Qual item da nota é esta máquina?
            <select
              value={item < 0 ? '' : item}
              onChange={(e) => escolherItem(nota, Number(e.target.value))}
              className={CAMPO}
            >
              <option value="" disabled>
                Escolha o item
              </option>
              {nota.itens.map((i, n) => (
                <option key={n} value={n}>
                  {i.numero}. {i.descricao}
                </option>
              ))}
            </select>
          </label>
        )}
        {maquinas.length > 1 && (
          <label className={rotulo}>
            Máquinas com série nesta nota ({maquinas.length})
            <select
              value={maquinas.find((m) => m.serie === serieLimpa || m.serie === fonteLimpa)?.serie ?? ''}
              onChange={(e) => {
                const m = maquinas.find((x) => x.serie === e.target.value);
                if (m) usarMaquina(m);
              }}
              className={CAMPO}
            >
              <option value="" disabled>
                Escolha a máquina
              </option>
              {maquinas.map((m) => {
                const motivo = motivoDeRepetida(registros[m.serie], operacao, corrigir?.id);
                return (
                  <option key={m.serie} value={m.serie}>
                    {m.serie} • {m.modelo || 'modelo não informado'}
                    {motivo && ` (${motivo})`}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {nota && nota.repetidas.length > 0 && (
          <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            {avisoDeRepetidas(nota)}
          </p>
        )}
        {daNota && (
          <p role="status" className="text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg p-3">
            Nota da empresa {daNota.empresa}
            {daNota.destino && ` para ${daNota.destino}`}. O registro vai para ela.
          </p>
        )}
        {nota && !daNota && (
          <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            Não reconheci nenhuma empresa da CIAL nesta nota. Confira se é a nota certa.
          </p>
        )}
        {avisoDaNota && (
          <p role="status" className="text-sm text-slate-700">
            {avisoDaNota}
          </p>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <label className={rotulo}>
            Número da NF
            <input
              inputMode="numeric"
              autoComplete="off"
              maxLength={20}
              value={nf}
              onChange={(e) => setNf(e.target.value)}
              className={CAMPO}
            />
          </label>
          <label className={rotulo}>
            Data da movimentação
            <input
              required
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className={CAMPO}
            />
          </label>
          <label className={`${rotulo} sm:col-span-2`}>
            Chave da NF (opcional)
            <input
              inputMode="numeric"
              autoComplete="off"
              maxLength={60}
              value={chave}
              onChange={(e) => setChave(e.target.value)}
              className={CAMPO}
            />
          </label>
        </div>
        {operacao !== 'Saldo inicial' && !nf.trim() && (
          <p className="text-sm text-slate-600">Sem o número da NF, o registro fica pendente.</p>
        )}
      </section>

      <section className={bloco}>
        <h2 className="text-lg font-bold">3. De onde vem a série com o modelo?</h2>
        <p className="text-sm text-slate-600">
          Copie da fonte, não da plaqueta. Máquina que já foi conferida antes não precisa.
        </p>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className={rotulo}>
            Fonte
            <select value={fonte} onChange={(e) => setFonte(e.target.value)} className={CAMPO}>
              <option value="">Não tenho agora</option>
              {FONTES.map((f) => (
                <option key={f.valor} value={f.valor}>
                  {f.texto}
                </option>
              ))}
            </select>
          </label>
          {fonte && (
            <>
              <label className={rotulo}>
                Série na fonte
                <input
                  autoComplete="off"
                  maxLength={40}
                  value={serieFonte}
                  onChange={(e) => setSerieFonte(e.target.value)}
                  className={CAMPO}
                />
              </label>
              <label className={rotulo}>
                Modelo na fonte
                <input
                  list="modelos-stihl"
                  autoComplete="off"
                  maxLength={40}
                  value={modeloFonte}
                  onChange={(e) => setModeloFonte(e.target.value)}
                  className={CAMPO}
                />
              </label>
            </>
          )}
        </div>
      </section>

      <section className={bloco}>
        <div className="grid sm:grid-cols-2 gap-4">
          <CampoQuem rotulo="Quem está registrando" valor={quem} aoMudar={setQuem} />
          <label className={rotulo}>
            Observação (opcional)
            <input
              maxLength={300}
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              className={CAMPO}
            />
          </label>
        </div>
        {erro && (
          <p role="alert" className="text-sm text-red-700">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={salvando || bloqueada} className={BOTAO}>
            {salvando ? 'Conferindo...' : 'Conferir e registrar'}
          </button>
          <button
            type="button"
            disabled={salvando}
            onClick={corrigir ? aoTerminar : aoCancelar}
            className={BOTAO_CLARO}
          >
            Cancelar
          </button>
        </div>
      </section>
    </form>
  );
}
