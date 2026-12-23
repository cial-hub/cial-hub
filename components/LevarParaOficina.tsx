'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ClipboardList } from 'lucide-react';
import { useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import {
  COLUNAS_ORDEM,
  Ordem,
  descreverMaquina,
  mesmoTexto,
} from '@/components/oficina/comum';

// Leva as peças escolhidas no catálogo para a OS da oficina. A pessoa só digita o
// número da etiqueta: o modelo é o da máquina aberta na tela. Se a OS já existe com
// outra máquina, avisa antes de misturar.
export default function LevarParaOficina({
  equipamento,
  itens,
}: {
  equipamento: { categoria: string; modelo: string } | null;
  itens: { pecaId: string; quantidade: number }[];
}) {
  const router = useRouter();
  const loja = useLoja();
  // Vem no endereço quando o catálogo foi aberto a partir de uma OS
  const osDoEndereco = useSearchParams().get('os') || '';
  const [numero, setNumero] = useState('');
  // null: a pessoa não mexeu no nome, vale o que já está na OS
  const [clienteDigitado, setClienteDigitado] = useState<string | null>(null);
  const [busca, setBusca] = useState<{ numero: string; ordem: Ordem | null } | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    async function carregar() {
      if (!supabase || !osDoEndereco) return;
      const { data } = await supabase
        .from('ordens_servico')
        .select('numero')
        .eq('id', osDoEndereco)
        .maybeSingle();
      if (data) setNumero((atual) => atual || data.numero);
    }
    carregar();
  }, [osDoEndereco]);

  useEffect(() => {
    if (!numero) return;
    let cancelado = false;
    const espera = setTimeout(async () => {
      if (!supabase) return;
      const { data, error } = await supabase
        .from('ordens_servico')
        .select(COLUNAS_ORDEM)
        .eq('numero', numero)
        .maybeSingle<Ordem>();
      if (cancelado) return;
      if (error) setErro('Não foi possível procurar a OS. Confira a internet e tente de novo.');
      else setBusca({ numero, ordem: data });
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [numero, tentativa]);

  if (!equipamento) return null;
  if (!loja) {
    return (
      <p className="border-t border-slate-200 pt-3 text-sm text-slate-600">
        Para levar as peças para a oficina, entre com a senha da sua loja.
      </p>
    );
  }

  // Vale só a resposta do número que está no campo agora
  const resposta = numero && busca?.numero === numero ? busca : null;
  // Veio de uma OS aberta: o número já está decidido, não precisa do campo
  const osDefinida = Boolean(osDoEndereco) && resposta?.ordem?.id === osDoEndereco;
  const nova = resposta !== null && resposta.ordem === null;
  const ordem = resposta?.ordem?.situacao === 'aberta' ? resposta.ordem : undefined;
  const jaLancada = resposta?.ordem?.situacao === 'lancada' ? resposta.ordem : undefined;
  const cliente = clienteDigitado ?? ordem?.cliente_nome ?? '';
  const maquinaDiferente =
    ordem !== undefined &&
    (ordem.modelo
      ? !mesmoTexto(ordem.modelo, equipamento.modelo)
      : ordem.maquina !== null && !mesmoTexto(ordem.maquina, equipamento.categoria));

  async function levar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !equipamento || enviando || !(ordem || nova)) return;
    setEnviando(true);
    setErro('');
    const daTela = { maquina: equipamento.categoria.trim(), modelo: equipamento.modelo.trim() };

    let id = ordem?.id;
    let falhou = false;
    if (!id) {
      const { data, error } = await supabase
        .from('ordens_servico')
        .insert({
          numero,
          data_etiqueta: new Date().toLocaleDateString('sv-SE'),
          cliente_nome: cliente.trim() || null,
          ...daTela,
        })
        .select('id')
        .single();
      falhou = Boolean(error);
      id = data?.id;
    } else if (ordem) {
      const completar = {
        ...(!ordem.modelo && !maquinaDiferente ? daTela : {}),
        ...(cliente.trim() !== (ordem.cliente_nome ?? '')
          ? { cliente_nome: cliente.trim() || null }
          : {}),
      };
      if (Object.keys(completar).length > 0) {
        const { error } = await supabase.from('ordens_servico').update(completar).eq('id', id);
        falhou = Boolean(error);
      }
    }
    if (!falhou) {
      const { error } = await supabase.rpc('incluir_pecas_na_os', {
        p_ordem: id,
        p_itens: itens.map((i) => ({ peca_id: i.pecaId, quantidade: i.quantidade })),
      });
      falhou = Boolean(error);
    }
    if (falhou) {
      setEnviando(false);
      // Procura de novo: a OS pode ter sido criada agora, aqui ou em outro aparelho
      setTentativa((t) => t + 1);
      setErro('Não foi possível levar as peças. Confira a internet e tente de novo.');
      return;
    }
    router.push(`/oficina?id=${id}`);
  }

  return (
    <form
      onSubmit={levar}
      className={`space-y-2 ${osDoEndereco ? '' : 'border-t border-slate-200 pt-3'}`}
    >
      {osDefinida && ordem ? (
        <p className="text-slate-900">
          <span className="block text-xl font-bold">OS {ordem.numero}</span>
          <span className="block text-sm font-semibold text-orange-700">
            {descreverMaquina(ordem)}
          </span>
        </p>
      ) : (
        <label className="block text-sm font-semibold text-slate-900">
          Levar para a oficina: número da etiqueta da OS
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={numero}
            onChange={(e) => {
              setErro('');
              setClienteDigitado(null);
              setNumero(e.target.value.replace(/\D/g, ''));
            }}
            className="mt-1 w-full text-lg font-bold bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </label>
      )}

      <div role="status" className="text-sm">
        {nova && (
          <p className="text-slate-700">
            OS nova: <strong>{numero}</strong>, máquina <strong>{equipamento.modelo}</strong>.
            Confira com a etiqueta.
          </p>
        )}
        {ordem && !maquinaDiferente && !osDefinida && (
          <p className="text-emerald-800">
            OS {ordem.numero} encontrada:{' '}
            {[descreverMaquina(ordem), ordem.cliente_nome].filter(Boolean).join(' • ')}
          </p>
        )}
        {ordem && maquinaDiferente && (
          <p className="rounded-lg bg-amber-50 border border-amber-300 text-amber-900 p-2">
            <strong>Atenção:</strong> a OS {ordem.numero} é de {descreverMaquina(ordem)}, mas estas
            peças são da {equipamento.modelo}. Confira a etiqueta.
          </p>
        )}
        {jaLancada && (
          <p className="text-amber-900">
            A OS {jaLancada.numero} já foi passada para o sistema.{' '}
            <Link href={`/oficina?id=${jaLancada.id}`} className="font-semibold underline">
              Abrir para conferir
            </Link>
          </p>
        )}
      </div>
      {(nova || ordem) && (
        <label className="block text-xs font-medium text-slate-700">
          Nome do cliente (opcional)
          <input
            autoComplete="off"
            value={cliente}
            onChange={(e) => setClienteDigitado(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </label>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
      <button
        type="submit"
        disabled={!(ordem || nova) || enviando}
        className={`w-full inline-flex items-center justify-center gap-2 disabled:opacity-50 text-white font-semibold py-3 rounded-xl text-sm transition ${
          osDoEndereco ? 'bg-orange-600 hover:bg-orange-700' : 'bg-slate-900 hover:bg-slate-700'
        }`}
      >
        <ClipboardList className="w-4 h-4" />
        {enviando
          ? 'Levando...'
          : maquinaDiferente
            ? 'Levar mesmo assim'
            : ordem
              ? `Levar as peças para a OS ${ordem.numero}`
              : 'Levar as peças para a OS'}
      </button>
    </form>
  );
}
