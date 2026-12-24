'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

interface Parecida {
  id: string;
  codigo: string;
  codigo_infopoint: string | null;
  nome: string;
  estoque: number | null;
}

// Para a peça digitada que não bateu com o cadastro: o banco sugere as mais parecidas
export default function PecasParecidas({
  itemId,
  aoLigar,
}: {
  itemId: string;
  aoLigar: () => void;
}) {
  const [parecidas, setParecidas] = useState<Parecida[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(false);

  async function procurar() {
    setOcupado(true);
    const resposta = await supabase?.rpc('pedido_pecas_parecidas', { p_item: itemId });
    setErro(!resposta?.data);
    setParecidas(resposta?.data ?? null);
    setOcupado(false);
  }

  async function ligar(peca: Parecida) {
    setOcupado(true);
    const resposta = await supabase?.rpc('pedido_ligar_peca', { p_item: itemId, p_peca: peca.id });
    setOcupado(false);
    if (!resposta || resposta.error) return setErro(true);
    aoLigar();
  }

  return (
    <div className="mt-2">
      {!parecidas && (
        <button
          type="button"
          disabled={ocupado}
          onClick={procurar}
          className="text-sm font-semibold text-sky-800 underline disabled:opacity-50"
        >
          Procurar peças parecidas
        </button>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          Não deu certo. Confira a internet e tente de novo.
        </p>
      )}
      {parecidas?.length === 0 && (
        <p className="text-sm text-slate-600">Nenhuma parecida no cadastro.</p>
      )}
      {parecidas && parecidas.length > 0 && (
        <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100">
          {parecidas.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1 min-w-0 text-sm">
                {p.nome}
                <span className="block text-xs text-slate-500">
                  {p.codigo}
                  {p.codigo_infopoint
                    ? ` • Infopoint ${p.codigo_infopoint} • estoque ${p.estoque ?? '—'}`
                    : ' • sem código na Infopoint'}
                </span>
              </span>
              <button
                type="button"
                disabled={ocupado}
                onClick={() => ligar(p)}
                aria-label={`É esta: ${p.nome}, ${p.codigo}`}
                className="px-3 py-2 rounded-lg text-sm font-semibold bg-sky-700 hover:bg-sky-800 text-white disabled:opacity-50 whitespace-nowrap"
              >
                É esta
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
