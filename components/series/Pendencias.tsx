'use client';

import { useCallback, useEffect, useState } from 'react';
import { BOTAO_CLARO, formatarData } from '@/components/oficina/comum';
import { useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import {
  COLUNAS_MOVIMENTACAO,
  CORES,
  Movimentacao,
  descreverUnidade,
  mensagemDeErro,
} from './comum';
import FormularioDeSerie from './FormularioDeSerie';

const LIMITE = 100;

export default function Pendencias() {
  const loja = useLoja();
  const [lista, setLista] = useState<Movimentacao[] | null>(null);
  const [erro, setErro] = useState('');
  const [corrigindo, setCorrigindo] = useState<Movimentacao | null>(null);
  const [descartando, setDescartando] = useState('');
  const [quem, setQuem] = useState('');

  const carregar = useCallback(async () => {
    if (!supabase) return;
    let consulta = supabase
      .from('serie_movimentacoes')
      .select(COLUNAS_MOVIMENTACAO)
      .neq('status', 'APROVADO')
      .is('descartado_em', null);
    // Corrige a empresa do registro (a origem ou, sem origem, o destino) ou a loja que registrou
    if (loja) {
      consulta = consulta.or(
        `loja_login.eq."${loja}",unidade_origem.eq."${loja}",and(unidade_origem.is.null,unidade_destino.eq."${loja}")`
      );
    }
    const { data, error } = await consulta
      .order('criado_em', { ascending: false })
      .limit(LIMITE)
      .returns<Movimentacao[]>();
    setErro(error ? 'Não foi possível carregar. Confira a internet e tente de novo.' : '');
    setLista(data ?? []);
  }, [loja]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function descartar(id: string) {
    if (!supabase || !quem.trim()) return;
    const { error } = await supabase.rpc('serie_descartar', { p_id: id, p_quem: quem });
    if (error) return setErro(mensagemDeErro(error));
    setDescartando('');
    carregar();
  }

  if (corrigindo) {
    return (
      <FormularioDeSerie
        corrigir={corrigindo}
        aoTerminar={() => {
          setCorrigindo(null);
          carregar();
        }}
      />
    );
  }

  return (
    <section className="space-y-3">
      {erro && (
        <p role="alert" className="text-red-700">
          {erro}
        </p>
      )}
      {!lista ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : lista.length === 0 && !erro ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          Nenhuma pendência.
        </p>
      ) : (
        lista.map((m) => (
          <article key={m.id} className={`rounded-xl border border-l-8 p-4 ${CORES[m.status]}`}>
            <p className="text-sm font-bold">{m.status}</p>
            <h2 className="text-lg font-bold">
              {m.modelo_lido} <span className="tracking-wider">{m.serie_maquinas?.serie}</span>
            </h2>
            <p className="text-sm">
              {m.operacao} • {descreverUnidade(m)} • {formatarData(m.data_movimento)} • NF{' '}
              {m.nf_numero ?? 'não informada'} • Por {m.quem}
            </p>
            <p className="mt-2">{m.observacao}</p>
            {descartando === m.id ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  autoFocus
                  aria-label="Quem está descartando"
                  placeholder="Seu nome"
                  maxLength={60}
                  value={quem}
                  onChange={(e) => setQuem(e.target.value)}
                  className="px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                />
                <button
                  type="button"
                  disabled={!quem.trim()}
                  onClick={() => descartar(m.id)}
                  className={BOTAO_CLARO}
                >
                  Confirmar descarte
                </button>
                <button type="button" onClick={() => setDescartando('')} className={BOTAO_CLARO}>
                  Voltar
                </button>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => setCorrigindo(m)} className={BOTAO_CLARO}>
                  Corrigir
                </button>
                <button type="button" onClick={() => setDescartando(m.id)} className={BOTAO_CLARO}>
                  Descartar
                </button>
              </div>
            )}
          </article>
        ))
      )}
      {lista?.length === LIMITE && (
        <p className="text-sm text-slate-600 text-center">Mostrando as {LIMITE} mais recentes.</p>
      )}
    </section>
  );
}
