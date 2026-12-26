'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, ChevronRight, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import FormularioDaOrdem from './FormularioDaOrdem';
import {
  BOTAO,
  COLUNAS_ORDEM,
  DadosDaOrdem,
  NUMERO_REPETIDO,
  Ordem,
  descreverMaquina,
  diaDeHoje,
  formatarData,
  limparBusca,
} from './comum';

const LIMITE = 100;

export default function ListaDeOrdens() {
  const router = useRouter();
  // Número da OS que acabou de ser salva, para a pessoa ver onde ela ficou
  const salva = useSearchParams().get('salva')?.replace(/\D/g, '');
  const [situacao, setSituacao] = useState<Ordem['situacao']>('aberta');
  const [busca, setBusca] = useState('');
  // Período pela data da etiqueta; vazio = sem limite
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [ordens, setOrdens] = useState<Ordem[] | null>(null);
  const [erro, setErro] = useState('');

  const [criando, setCriando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroAoSalvar, setErroAoSalvar] = useState('');
  const [repetida, setRepetida] = useState<Ordem | null>(null);

  const termo = limparBusca(busca);
  const temPeriodo = Boolean(de || ate);
  const hoje = diaDeHoje();
  const periodos = [
    { texto: 'Todas as datas', de: '', ate: '' },
    { texto: 'Hoje', de: hoje, ate: hoje },
    { texto: '7 dias', de: diaDeHoje(6), ate: hoje },
    { texto: 'Este mês', de: `${hoje.slice(0, 8)}01`, ate: hoje },
  ];

  useEffect(() => {
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      // "ms250" também acha "MS 250"
      const modeloFlexivel = termo.replace(/[\s-]+/g, '%').replace(/([a-z])(\d)/gi, '$1%$2');
      let consulta = supabase.from('ordens_servico').select(COLUNAS_ORDEM);
      // Com busca, procura nas duas situações: quem digita o número quer achar a OS
      consulta = termo
        ? consulta.or(
            [
              `numero.ilike."${termo}%"`,
              `cliente_nome.ilike."%${termo}%"`,
              `maquina.ilike."%${termo}%"`,
              `modelo.ilike."%${modeloFlexivel}%"`,
            ].join(',')
          )
        : consulta.eq('situacao', situacao);
      // Datas trocadas (de depois de até) valem como o mesmo período
      const [inicio, fim] = de && ate && de > ate ? [ate, de] : [de, ate];
      if (inicio) consulta = consulta.gte('data_etiqueta', inicio);
      if (fim) consulta = consulta.lte('data_etiqueta', fim);
      if (inicio || fim) consulta = consulta.order('data_etiqueta', { ascending: false });
      const { data, error } = await consulta
        .order('criado_em', { ascending: false })
        .limit(LIMITE)
        .returns<Ordem[]>();
      if (cancelado) return;
      setErro(error ? 'Não foi possível carregar as OS. Confira a internet e tente de novo.' : '');
      setOrdens(data ?? []);
    }, termo || de || ate ? 300 : 0);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [situacao, termo, de, ate]);

  async function criar(dados: DadosDaOrdem) {
    if (!supabase || salvando) return;
    setSalvando(true);
    setErroAoSalvar('');
    setRepetida(null);
    const { data, error } = await supabase
      .from('ordens_servico')
      .insert(dados)
      .select('id')
      .single();
    if (!error) {
      router.push(`/oficina?id=${data.id}`);
      return;
    }
    if (error.code === NUMERO_REPETIDO) {
      const { data: existente } = await supabase
        .from('ordens_servico')
        .select(COLUNAS_ORDEM)
        .eq('numero', dados.numero)
        .maybeSingle<Ordem>();
      setRepetida(existente);
      if (!existente) setErroAoSalvar('Este número já foi lançado.');
    } else {
      setErroAoSalvar('Não foi possível salvar. Confira a internet e tente de novo.');
    }
    setSalvando(false);
  }

  if (criando) {
    return (
      <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm max-w-2xl">
        <h2 className="text-lg font-bold mb-4">Lançar OS da etiqueta</h2>
        <FormularioDaOrdem
          rotuloSalvar="Salvar e incluir peças"
          salvando={salvando}
          aoSalvar={criar}
          aoCancelar={() => {
            setCriando(false);
            setRepetida(null);
            setErroAoSalvar('');
          }}
        >
          {repetida && (
            <p role="alert" className="rounded-lg bg-amber-50 border border-amber-300 text-amber-900 p-3 text-sm">
              <strong>A OS {repetida.numero} já foi lançada.</strong> Confira o número ou{' '}
              <Link href={`/oficina?id=${repetida.id}`} className="font-semibold underline">
                abra a OS de{' '}
                {[descreverMaquina(repetida), repetida.cliente_nome].filter(Boolean).join(' • ')}
              </Link>
              .
            </p>
          )}
          {erroAoSalvar && (
            <p role="alert" className="text-sm text-red-700">
              {erroAoSalvar}
            </p>
          )}
        </FormularioDaOrdem>
      </section>
    );
  }

  return (
    <section>
      {salva && (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm p-3"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>
            <strong>OS {salva} salva em orçamento.</strong> Depois de lançar no sistema, abra a OS e
            confirme.
          </span>
        </p>
      )}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
          <input
            type="search"
            aria-label="Buscar OS"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar OS por número, cliente ou máquina..."
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <button type="button" onClick={() => setCriando(true)} className={BOTAO}>
          <Plus className="w-4 h-4" />
          Lançar OS
        </button>
      </div>

      {!termo && (
        <div className="flex gap-2 mb-4">
          {(
            [
              ['aberta', 'Em orçamento'],
              ['lancada', 'Já lançadas no sistema'],
            ] as const
          ).map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={situacao === valor}
              onClick={() => {
                setOrdens(null);
                setSituacao(valor);
              }}
              className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
                situacao === valor
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {periodos.map((p) => {
          const ativo = de === p.de && ate === p.ate;
          return (
            <button
              key={p.texto}
              type="button"
              aria-pressed={ativo}
              onClick={() => {
                setDe(p.de);
                setAte(p.ate);
              }}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border transition ${
                ativo
                  ? 'bg-orange-100 text-orange-900 border-orange-400'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
              }`}
            >
              {p.texto}
            </button>
          );
        })}
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          {(
            [
              ['De', de, setDe],
              ['Até', ate, setAte],
            ] as const
          ).map(([rotulo, valor, mudar]) => (
            <label key={rotulo} className="flex items-center gap-1.5">
              {rotulo}
              <input
                type="date"
                value={valor}
                onChange={(e) => mudar(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </label>
          ))}
        </div>
      </div>

      {erro ? (
        <p role="alert" className="text-red-700 text-center py-10">
          {erro}
        </p>
      ) : !ordens ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : ordens.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          {termo
            ? `Nenhuma OS com esse número, cliente ou máquina${temPeriodo ? ' nessas datas' : ''}.`
            : temPeriodo
              ? `Nenhuma OS nessas datas em "${
                  situacao === 'aberta' ? 'Em orçamento' : 'Já lançadas no sistema'
                }".`
            : situacao === 'aberta'
              ? 'Nenhuma OS em orçamento. Clique em "Lançar OS" e digite o número da etiqueta.'
              : 'Nenhuma OS lançada no sistema ainda.'}
        </p>
      ) : (
        <>
          <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {ordens.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/oficina?id=${o.id}`}
                  className="flex items-center gap-4 px-4 py-3 hover:bg-orange-50"
                >
                  <span className="text-xl font-bold w-20 shrink-0">{o.numero}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium truncate">
                      {descreverMaquina(o)}
                    </span>
                    <span className="block text-sm text-slate-600 truncate">
                      {[formatarData(o.data_etiqueta), o.cliente_nome].filter(Boolean).join(' • ')}
                    </span>
                  </span>
                  {termo && o.situacao === 'lancada' && (
                    <span className="text-xs font-semibold text-emerald-700">Já lançada</span>
                  )}
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
          {ordens.length === LIMITE && (
            <p className="text-sm text-slate-600 text-center mt-3">
              Mostrando as {LIMITE} mais recentes. Use a busca para achar as outras.
            </p>
          )}
        </>
      )}
    </section>
  );
}
