'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { CAMPO, formatarData, limparBusca } from '@/components/oficina/comum';
import { LOJAS, useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import {
  COLUNAS_MAQUINA,
  COLUNAS_MOVIMENTACAO,
  Maquina,
  Movimentacao,
  descreverSituacao,
  descreverUnidade,
  nomeDaFonte,
} from './comum';
import { EtiquetaDeLiberada } from './LiberarRepetida';
import { EtiquetaDeTroca } from './TrocaDeChassi';

const LIMITE = 100;

// Sem busca, mostra o estoque da loja. Com busca, procura em todas as unidades e situações.
export default function ConsultaDeSeries() {
  const loja = useLoja();
  const [busca, setBusca] = useState('');
  const [unidade, setUnidade] = useState(loja ?? '');
  const [maquinas, setMaquinas] = useState<Maquina[] | null>(null);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState(false);
  const [aberta, setAberta] = useState('');

  const termo = limparBusca(busca);

  useEffect(() => {
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      const flexivel = termo.replace(/[\s-]+/g, '%').replace(/([a-z])(\d)/gi, '$1%$2');
      let consulta = supabase.from('serie_maquinas').select(COLUNAS_MAQUINA, { count: 'exact' });
      if (termo) {
        consulta = consulta.or(
          `serie.ilike."%${termo.replace(/\s/g, '')}%",modelo.ilike."%${flexivel}%"`
        );
      } else {
        consulta = consulta.eq('situacao', 'em_estoque');
        if (unidade) consulta = consulta.eq('unidade', unidade);
      }
      const { data, error, count } = await consulta
        .order('modelo')
        .order('serie')
        .limit(LIMITE)
        .returns<Maquina[]>();
      if (cancelado) return;
      setErro(Boolean(error));
      setMaquinas(data ?? []);
      setTotal(count ?? 0);
    }, termo ? 300 : 0);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [termo, unidade]);

  return (
    <section>
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-4" />
          <input
            type="search"
            aria-label="Buscar série ou modelo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por série ou modelo..."
            className={`${CAMPO} !pl-10`}
          />
        </div>
        {!termo && (
          <select
            aria-label="Unidade"
            value={unidade}
            onChange={(e) => setUnidade(e.target.value)}
            className={`${CAMPO} sm:!w-56`}
          >
            <option value="">Todas as unidades</option>
            {LOJAS.map((l) => (
              <option key={l.nome}>{l.nome}</option>
            ))}
          </select>
        )}
      </div>

      {erro ? (
        <p role="alert" className="text-red-700 text-center py-10">
          Não foi possível carregar. Confira a internet e tente de novo.
        </p>
      ) : !maquinas ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : maquinas.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          {termo ? 'Nenhuma máquina com essa série ou modelo.' : 'Nenhuma máquina em estoque aqui.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600 mb-2">
            {total} {total === 1 ? 'máquina' : 'máquinas'}
            {termo ? '' : ' em estoque'}
            {total > LIMITE && `. Mostrando as primeiras ${LIMITE}; use a busca para achar as outras`}
          </p>
          <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {maquinas.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  aria-expanded={aberta === m.id}
                  onClick={() => setAberta(aberta === m.id ? '' : m.id)}
                  className="w-full text-left flex items-center gap-4 px-4 py-3 hover:bg-orange-50"
                >
                  <span className="font-bold w-20 shrink-0">{m.modelo}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold tracking-wider break-all">{m.serie}</span>
                    <span className="block text-sm text-slate-600">
                      {descreverSituacao(m)}
                      {!m.modelo_confirmado && ' • modelo não confirmado'}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-400 shrink-0 ${aberta === m.id ? 'rotate-180' : ''}`}
                  />
                </button>
                {aberta === m.id && <Historico maquinaId={m.id} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Historico({ maquinaId }: { maquinaId: string }) {
  const [lista, setLista] = useState<Movimentacao[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    supabase
      ?.from('serie_movimentacoes')
      .select(COLUNAS_MOVIMENTACAO)
      .eq('maquina_id', maquinaId)
      .order('criado_em', { ascending: false })
      .returns<Movimentacao[]>()
      .then(({ data, error }) => {
        setErro(Boolean(error));
        setLista(data ?? []);
      });
  }, [maquinaId]);

  if (erro) return <p className="px-4 pb-4 text-sm text-red-700">Não foi possível carregar.</p>;
  if (!lista) return <p className="px-4 pb-4 text-sm text-slate-500">Carregando...</p>;
  return (
    <ol className="px-4 pb-4 space-y-2 text-sm">
      {lista.map((m) => (
        <li key={m.id} className="border-l-2 border-slate-300 pl-3">
          <strong>{m.operacao}</strong> em {formatarData(m.data_movimento)} •{' '}
          {descreverUnidade(m)} • NF {m.nf_numero ?? 'não informada'} •{' '}
          {m.descartado_em ? 'Descartado' : m.status}
          {m.liberacao && (
            <span className="block my-1">
              <EtiquetaDeLiberada /> {m.observacao}
            </span>
          )}
          {m.troca && (
            <span className="block my-1">
              <EtiquetaDeTroca nota={m.serie_fonte} plaqueta={m.serie_maquinas?.serie ?? ''} />
            </span>
          )}
          <span className="block text-slate-600">
            Fonte: {nomeDaFonte(m.origem_dado)} • Por {m.quem ?? 'não informado'}
          </span>
        </li>
      ))}
    </ol>
  );
}
