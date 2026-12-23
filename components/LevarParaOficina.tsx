'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ClipboardList } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface OrdemAberta {
  id: string;
  numero: string;
  maquina: string;
  cliente_nome: string | null;
}

// Copia as peças escolhidas no catálogo para uma OS aberta da oficina.
// O endereço pode trazer ?os=, quando a pessoa abriu o catálogo a partir de uma OS.
export default function LevarParaOficina({
  itens,
}: {
  itens: { pecaId: string; quantidade: number }[];
}) {
  const router = useRouter();
  const osDoEndereco = useSearchParams().get('os') || '';
  const [ordens, setOrdens] = useState<OrdemAberta[] | null>(null);
  const [escolhida, setEscolhida] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    async function carregar() {
      if (!supabase) return;
      const { data, error } = await supabase
        .from('ordens_servico')
        .select('id, numero, maquina, cliente_nome')
        .eq('situacao', 'aberta')
        .order('criado_em', { ascending: false });
      if (error) {
        setErro('Não foi possível carregar as OS da oficina.');
        return;
      }
      setOrdens(data);
      if (data.some((o) => o.id === osDoEndereco)) setEscolhida(osDoEndereco);
    }
    carregar();
  }, [osDoEndereco]);

  async function levar() {
    if (!supabase || !escolhida || enviando) return;
    setEnviando(true);
    setErro('');
    const { error } = await supabase.rpc('incluir_pecas_na_os', {
      p_ordem: escolhida,
      p_itens: itens.map((i) => ({ peca_id: i.pecaId, quantidade: i.quantidade })),
    });
    if (error) {
      setEnviando(false);
      setErro('Não foi possível levar as peças. Confira a internet e tente de novo.');
      return;
    }
    router.push(`/oficina?id=${escolhida}`);
  }

  return (
    <div className="border-t border-slate-200 pt-3 space-y-2">
      <label htmlFor="os-oficina" className="block text-sm font-semibold text-slate-900">
        Levar para uma OS da oficina
      </label>
      {ordens?.length === 0 ? (
        <p className="text-sm text-slate-600">
          Nenhuma OS aberta.{' '}
          <Link href="/oficina" className="font-semibold text-orange-700 underline">
            Lançar uma OS
          </Link>
        </p>
      ) : (
        <div className="flex gap-2">
          <select
            id="os-oficina"
            value={escolhida}
            onChange={(e) => setEscolhida(e.target.value)}
            className="flex-1 min-w-0 text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-2.5"
          >
            <option value="">{ordens ? 'Escolha a OS...' : 'Carregando...'}</option>
            {ordens?.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.numero, o.maquina, o.cliente_nome].filter(Boolean).join(' • ')}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={levar}
            disabled={!escolhida || enviando}
            className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-700 disabled:opacity-50 text-white font-semibold px-4 rounded-lg text-sm transition"
          >
            <ClipboardList className="w-4 h-4" />
            {enviando ? 'Levando...' : 'Levar'}
          </button>
        </div>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
    </div>
  );
}
