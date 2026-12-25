'use client';

import { useEffect, useState } from 'react';
import { Replace } from 'lucide-react';
import { formatarData } from '@/components/oficina/comum';
import { supabase } from '@/lib/supabase';
import { COLUNAS_MOVIMENTACAO, Movimentacao, descreverUnidade } from './comum';

const LIMITE = 200;

// Roxo só aparece em troca de chassi, para chamar atenção em qualquer tela
export const COR_DA_TROCA = 'bg-fuchsia-50 border-fuchsia-700 text-fuchsia-950';

export function EtiquetaDeTroca({ nota, plaqueta }: { nota: string | null; plaqueta: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-md bg-fuchsia-700 text-white px-2 py-0.5 text-xs font-semibold">
      <Replace className="w-3.5 h-3.5" />
      Troca de chassi: nota {nota}, plaqueta {plaqueta}
    </span>
  );
}

export default function TrocasDeChassi() {
  const [lista, setLista] = useState<Movimentacao[] | null>(null);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    supabase
      ?.from('serie_movimentacoes')
      .select(COLUNAS_MOVIMENTACAO, { count: 'exact' })
      .eq('troca', true)
      .eq('status', 'APROVADO')
      .order('criado_em', { ascending: false })
      .limit(LIMITE)
      .returns<Movimentacao[]>()
      .then(({ data, error, count }) => {
        setErro(Boolean(error));
        setLista(data ?? []);
        setTotal(count ?? 0);
      });
  }, []);

  if (erro) {
    return (
      <p role="alert" className="text-red-700 text-center py-10">
        Não foi possível carregar. Confira a internet e tente de novo.
      </p>
    );
  }
  if (!lista) return <p className="text-slate-500 text-center py-10">Carregando...</p>;
  if (!lista.length) {
    return (
      <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
        Nenhuma troca de chassi. Quando a plaqueta tiver um número diferente da nota, a troca aparece
        aqui.
      </p>
    );
  }
  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-600">
        {total} {total === 1 ? 'registro' : 'registros'} com troca de chassi
        {total > LIMITE && `. Mostrando os ${LIMITE} mais recentes`}
      </p>
      {lista.map((m) => (
        <article key={m.id} className={`rounded-xl border border-l-8 p-4 ${COR_DA_TROCA}`}>
          <h2 className="text-lg font-bold">{m.serie_maquinas?.modelo ?? m.modelo_lido}</h2>
          <dl className="mt-1 flex flex-wrap gap-x-8 gap-y-1">
            <div>
              <dt className="text-sm">Número na nota</dt>
              <dd className="text-lg font-semibold tracking-wider line-through">{m.serie_fonte}</dd>
            </div>
            <div>
              <dt className="text-sm">Número na plaqueta</dt>
              <dd className="text-lg font-bold tracking-wider">{m.serie_maquinas?.serie}</dd>
            </div>
          </dl>
          <p className="mt-2 text-sm">
            {m.operacao} • {descreverUnidade(m)} • {formatarData(m.data_movimento)} • NF{' '}
            {m.nf_numero ?? 'não informada'} • Por {m.quem}
          </p>
        </article>
      ))}
    </section>
  );
}
