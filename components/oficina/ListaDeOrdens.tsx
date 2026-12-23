'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import FormularioDaOrdem from './FormularioDaOrdem';
import { BOTAO, COLUNAS_ORDEM, DadosDaOrdem, Ordem, formatarData, limparBusca } from './comum';

const LIMITE = 100;

export default function ListaDeOrdens() {
  const router = useRouter();
  const [situacao, setSituacao] = useState<Ordem['situacao']>('aberta');
  const [busca, setBusca] = useState('');
  const [ordens, setOrdens] = useState<Ordem[] | null>(null);
  const [erro, setErro] = useState('');

  const [criando, setCriando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroAoSalvar, setErroAoSalvar] = useState('');
  // OS já lançadas com o mesmo número: a pessoa decide se abre ou se lança outra
  const [repetidas, setRepetidas] = useState<{ numero: string; ordens: Ordem[] } | null>(null);

  const termo = limparBusca(busca);

  useEffect(() => {
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      let consulta = supabase.from('ordens_servico').select(COLUNAS_ORDEM);
      // Com busca, procura nas duas situações: quem digita o número quer achar a OS
      consulta = termo
        ? consulta.or(`numero.ilike."${termo}%",cliente_nome.ilike."%${termo}%"`)
        : consulta.eq('situacao', situacao);
      const { data, error } = await consulta
        .order('criado_em', { ascending: false })
        .limit(LIMITE)
        .returns<Ordem[]>();
      if (cancelado) return;
      setErro(error ? 'Não foi possível carregar as OS. Confira a internet e tente de novo.' : '');
      setOrdens(data ?? []);
    }, termo ? 300 : 0);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [situacao, termo]);

  async function criar(dados: DadosDaOrdem) {
    if (!supabase || salvando) return;
    setSalvando(true);
    setErroAoSalvar('');
    const falhou = () => {
      setSalvando(false);
      setErroAoSalvar('Não foi possível salvar. Confira a internet e tente de novo.');
    };

    if (repetidas?.numero !== dados.numero) {
      const { data, error } = await supabase
        .from('ordens_servico')
        .select(COLUNAS_ORDEM)
        .eq('numero', dados.numero)
        .returns<Ordem[]>();
      if (error) return falhou();
      if (data.length > 0) {
        setRepetidas({ numero: dados.numero, ordens: data });
        setSalvando(false);
        return;
      }
    }

    const { data, error } = await supabase
      .from('ordens_servico')
      .insert(dados)
      .select('id')
      .single();
    if (error) return falhou();
    router.push(`/oficina?id=${data.id}`);
  }

  if (criando) {
    return (
      <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm max-w-2xl">
        <h2 className="text-lg font-bold mb-4">Lançar OS da etiqueta</h2>
        <FormularioDaOrdem
          rotuloSalvar={repetidas ? 'Salvar mesmo assim' : 'Salvar e incluir peças'}
          salvando={salvando}
          aoSalvar={criar}
          aoCancelar={() => {
            setCriando(false);
            setRepetidas(null);
            setErroAoSalvar('');
          }}
        >
          {repetidas && (
            <div role="alert" className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-sm">
              <p className="font-semibold text-amber-900">
                O número {repetidas.numero} já foi lançado. Confira antes de salvar de novo:
              </p>
              <ul className="mt-1 space-y-1">
                {repetidas.ordens.map((o) => (
                  <li key={o.id}>
                    <Link href={`/oficina?id=${o.id}`} className="text-orange-700 underline">
                      Abrir {[o.numero, o.maquina, o.cliente_nome].filter(Boolean).join(' • ')}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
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
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
          <input
            type="search"
            aria-label="Buscar OS"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por número ou cliente..."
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

      {erro ? (
        <p role="alert" className="text-red-700 text-center py-10">
          {erro}
        </p>
      ) : !ordens ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : ordens.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          {termo
            ? 'Nenhuma OS com esse número ou cliente.'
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
                      {[o.maquina, o.modelo].filter(Boolean).join(' • ')}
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
