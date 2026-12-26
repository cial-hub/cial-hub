'use client';

import { FormEvent, useState } from 'react';
import { UNIDADES } from '@/lib/orcamento';
import { lerLinhasDoWhatsApp } from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

// O que chegou pelo WhatsApp entra na mesma fila do catálogo. Uma pessoa confere e digita.
export default function LancarDoWhatsApp({ aoLancar }: { aoLancar: (aviso: string) => void }) {
  const [loja, setLoja] = useState('');
  const [quem, setQuem] = useState('');
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function lancar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    const { itens, erros } = lerLinhasDoWhatsApp(texto);
    if (erros.length > 0) return setErro(`Falta "= quantidade" em: ${erros.join('; ')}`);
    if (itens.length === 0) return setErro('Digite pelo menos uma peça.');
    setErro('');
    setEnviando(true);
    const { data, error } = await supabase.rpc('pedido_interno_criar', {
      p_canal: 'whatsapp',
      p_loja: loja,
      p_quem: quem.trim(),
      p_observacao: null,
      p_itens: itens,
    });
    setEnviando(false);
    if (error)
      return setErro(
        error.code === '23505'
          ? error.message
          : 'Não foi possível lançar. Confira a internet e tente de novo.'
      );
    setTexto('');
    setQuem('');
    aoLancar(`Pedido nº ${data} lançado para ${loja}.`);
  }

  const campo =
    'mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';

  return (
    <details className="bg-white border border-slate-200 rounded-xl p-4 mb-5">
      <summary className="cursor-pointer font-semibold text-sm">
        Lançar pedido que chegou pelo WhatsApp
      </summary>
      <form onSubmit={lancar} className="grid sm:grid-cols-2 gap-3 mt-3">
        <label className="block text-xs font-medium text-slate-700">
          Filial
          <select required value={loja} onChange={(e) => setLoja(e.target.value)} className={campo}>
            <option value="">Escolha...</option>
            {UNIDADES.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Quem pediu
          <input
            required
            pattern=".*\S.*"
            maxLength={80}
            value={quem}
            onChange={(e) => setQuem(e.target.value)}
            className={campo}
          />
        </label>
        <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
          Uma peça por linha: código = quantidade
          <textarea
            required
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={'1129 121 4800 = 5\n90222570 = 2'}
            className={`${campo} font-mono`}
          />
        </label>
        {erro && (
          <p role="alert" className="text-sm text-red-700 sm:col-span-2">
            {erro}
          </p>
        )}
        <button
          type="submit"
          disabled={enviando}
          className="sm:col-span-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition"
        >
          {enviando ? 'Lançando...' : 'Lançar na fila'}
        </button>
      </form>
    </details>
  );
}
