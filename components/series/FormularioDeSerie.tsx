'use client';

import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Copy, FileUp } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, mesmoTexto } from '@/components/oficina/comum';
import { LOJAS, lojaDoCnpj, useLoja } from '@/lib/lojas';
import { NotaLida, acharModelo, lerNota, modeloDoItem, temSerie } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';
import {
  CORES,
  FONTES,
  Movimentacao,
  OPERACOES,
  Operacao,
  Conferencia,
  Status,
  buscarModelos,
  mensagemDeErro,
  textoPadrao,
} from './comum';

const CHAVE_QUEM = 'cial-series-quem';
const rotulo = 'block text-sm font-medium text-slate-700';
const bloco = 'bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4';

interface Resultado {
  status: Status;
  observacao: string;
  texto: string;
}

export default function FormularioDeSerie({
  corrigir,
  aoTerminar,
}: {
  corrigir?: Movimentacao;
  aoTerminar?: () => void;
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

  // Nota da STIHL com a lista de séries: acha o modelo pela série da plaqueta
  useEffect(() => {
    const limpa = serie.replace(/\s/g, '');
    if (!nota?.numeradas.length) return;
    const achada = nota.numeradas.find((m) => m.serie === limpa);
    setFonte(achada ? 'nota_fiscal' : '');
    setSerieFonte(achada?.serie ?? '');
    setModeloFonte(achada?.modelo ?? '');
    setAvisoDaNota(
      achada
        ? `A série está na nota como ${achada.modelo}.`
        : limpa.length >= 9
          ? 'Esta série não está na lista desta nota. Confira a plaqueta e a nota.'
          : `A nota lista ${nota.numeradas.length} séries. Digite a série da plaqueta para procurar.`
    );
  }, [nota, serie]);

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

  const lojaDaNota = nota && (lojaDoCnpj(nota.emitente) ?? lojaDoCnpj(nota.destinatario));

  async function abrirNota(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    const lida = lerNota(await arquivo.text());
    setNota(lida);
    if (!lida) {
      setAvisoDaNota('Este arquivo não é o XML de uma NF-e.');
      return;
    }
    setNf(lida.numero);
    setChave(lida.chave);
    setAvisoDaNota('');
    // Quem emitiu e quem recebeu dizem a operação. Na correção vale o que já estava.
    const de = lojaDoCnpj(lida.emitente);
    const para = lojaDoCnpj(lida.destinatario);
    if (!corrigir && (de || para)) {
      setOperacao(de && para && de !== para ? 'Transferência' : de ? 'Saída' : 'Entrada');
      if (!loja) setUnidade(de ?? para ?? '');
      if (de && para) setDestino(para);
    }
    // Nota da STIHL: a série digitada é procurada na lista (efeito acima)
    if (lida.numeradas.length) return;
    // Óleo, peça e acessório não têm modelo do catálogo: sobra a máquina
    const maquinas = lida.itens.flatMap((i, n) => (acharModelo(i.descricao, modelos) ? [n] : []));
    const unico = lida.itens.length === 1 ? 0 : maquinas.length === 1 ? maquinas[0] : -1;
    setItem(unico);
    if (unico >= 0) escolherItem(lida, unico);
  }

  // Só preenche o que está escrito na nota, mesmo que seja diferente da plaqueta
  function escolherItem(lida: NotaLida, indice: number) {
    const escolhido = lida.itens[indice];
    const achado = modeloDoItem(escolhido.descricao, modelos);
    const naNota =
      temSerie(escolhido.texto, serie) ||
      (lida.itens.length === 1 && temSerie(lida.complemento, serie));
    const { series } = escolhido;
    setItem(indice);
    setFonte('nota_fiscal');
    setModeloFonte(achado ?? '');
    setSerieFonte(naNota ? serie.trim() : series.length === 1 ? series[0] : '');
    setAvisoDaNota(
      [
        achado ? `Modelo na nota: ${achado}.` : 'Não reconheci o modelo neste item. Digite abaixo.',
        naNota
          ? 'A série da plaqueta aparece na nota.'
          : series.length
            ? `Série (lote) na nota: ${series.join(', ')}. Compare com a plaqueta.`
            : 'Não achei a série neste item. Confira na nota ou use outra fonte.',
      ].join(' ')
    );
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || salvando) return;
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
    });
    setSalvando(false);
    if (error) return setErro(mensagemDeErro(error));
    setCopiado(false);
    setResultado({
      status: r.status,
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
  function proxima() {
    setResultado(null);
    setSerie('');
    setModelo('');
    setLeituraOk(false);
    setSerieFonte('');
    setModeloFonte('');
    setObservacao('');
    setItem(-1);
    setAvisoDaNota('');
  }

  if (resultado) {
    return (
      <section className="max-w-2xl space-y-4">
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
          <button type="button" onClick={corrigir ? aoTerminar : proxima} className={BOTAO}>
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
              {operacao === 'Transferência' ? 'Sai de' : 'Unidade'}: <strong>{loja}</strong>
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
              onChange={(e) => {
                setSerie(e.target.value);
                setLeituraOk(false);
                if (!nota && !corrigir && avisoDaNota) {
                  setFonte('');
                  setSerieFonte('');
                  setModeloFonte('');
                  setAvisoDaNota('');
                }
              }}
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
          A série está legível, completa e igual à plaqueta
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
        {nota && nota.itens.length > 1 && nota.numeradas.length === 0 && (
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
        {loja && lojaDaNota && lojaDaNota !== loja && (
          <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            Esta nota é da loja {lojaDaNota}, e você entrou como {loja}.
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
          <label className={rotulo}>
            Quem está registrando
            <input
              required
              maxLength={60}
              value={quem}
              onChange={(e) => setQuem(e.target.value)}
              className={CAMPO}
            />
          </label>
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
          <button type="submit" disabled={salvando} className={BOTAO}>
            {salvando ? 'Conferindo...' : 'Conferir e registrar'}
          </button>
          {corrigir && (
            <button type="button" onClick={aoTerminar} className={BOTAO_CLARO}>
              Cancelar
            </button>
          )}
        </div>
      </section>
    </form>
  );
}
