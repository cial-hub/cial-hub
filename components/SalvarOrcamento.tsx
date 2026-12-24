'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import { useLoja } from '@/lib/lojas';
import { UNIDADES, numeroWhatsApp } from '@/lib/orcamento';
import { supabase } from '@/lib/supabase';

interface Props {
  equipamento: string;
  itens: { peca: { id: string }; quantidade: number; numero?: string }[];
  // Todas as peças são sob consulta: não há estoque para conferir ainda
  soPedirPreco?: boolean;
}

const CHAVE_UNIDADE = 'cial-unidade';

export default function SalvarOrcamento({ equipamento, itens, soPedirPreco }: Props) {
  const router = useRouter();
  const loja = useLoja();
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [unidade, setUnidade] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Só para a senha antiga da equipe, que não diz a loja: lembra a última escolhida no aparelho
  useEffect(() => {
    const guardada = localStorage.getItem(CHAVE_UNIDADE);
    if (guardada && UNIDADES.includes(guardada)) setUnidade(guardada);
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || salvando) return;
    if (whatsapp.trim() && !numeroWhatsApp(whatsapp)) {
      setErro('Confira o WhatsApp: digite o DDD e o número.');
      return;
    }
    setErro('');
    setSalvando(true);
    const { data, error } = await supabase.rpc('criar_orcamento', {
      p_unidade: loja ?? unidade,
      p_cliente_nome: nome.trim(),
      p_cliente_whatsapp: whatsapp.trim() || null,
      p_equipamento: equipamento,
      p_itens: itens.map((i) => ({
        peca_id: i.peca.id,
        quantidade: i.quantidade,
        numero_desenho: i.numero || null,
      })),
    });
    if (error || !data) {
      setSalvando(false);
      setErro('Não foi possível salvar. Confira a internet e tente de novo.');
      return;
    }
    if (!loja) localStorage.setItem(CHAVE_UNIDADE, unidade);
    router.push(`/orcamento?id=${data}`);
  }

  const campo =
    'mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';

  return (
    <form onSubmit={salvar} className="space-y-2">
      <label className="block text-xs font-medium text-slate-700">
        Nome do cliente
        <input required value={nome} onChange={(e) => setNome(e.target.value)} className={campo} />
      </label>
      <div className={loja ? undefined : 'grid grid-cols-2 gap-2'}>
        <label className="block text-xs font-medium text-slate-700">
          WhatsApp do cliente
          <input
            type="tel"
            value={whatsapp}
            onChange={(e) => {
              setWhatsapp(e.target.value);
              setErro('');
            }}
            placeholder="61 99999-9999"
            className={campo}
          />
        </label>
        {!loja && (
          <label className="block text-xs font-medium text-slate-700">
            Loja
            <select
              required
              value={unidade}
              onChange={(e) => setUnidade(e.target.value)}
              className={campo}
            >
              <option value="">Escolha...</option>
              {UNIDADES.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
      <button
        type="submit"
        disabled={salvando}
        className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold py-3 rounded-xl text-sm transition"
      >
        <ClipboardCheck className="w-4 h-4" />
        {salvando
          ? 'Salvando...'
          : soPedirPreco
            ? 'Salvar e solicitar preço'
            : 'Salvar e conferir estoque'}
      </button>
    </form>
  );
}
