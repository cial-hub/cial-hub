'use client';

import { useEffect, useRef, useState } from 'react';
import CampoQuantidade from '@/components/CampoQuantidade';
import { DadosDaPeca, Escolha } from '@/components/pedidos/PecasDaMaquina';
import RecorteDoDesenho from '@/components/pedidos/RecorteDoDesenho';

// Abre ao tocar em Incluir ou no número do desenho, para confirmar a peça e a quantidade
export default function ConferirPeca({
  peca,
  noPedido,
  aoConfirmar,
  aoFechar,
}: {
  peca: Omit<Escolha, 'quantidade'>;
  noPedido: number;
  aoConfirmar: (quantidade: number) => void;
  aoFechar: () => void;
}) {
  const janela = useRef<HTMLDialogElement>(null);
  const [quantidade, setQuantidade] = useState(Math.max(1, noPedido));

  useEffect(() => {
    // Em desenvolvimento o React monta duas vezes; abrir de novo daria erro
    if (!janela.current?.open) janela.current?.showModal();
  }, []);

  return (
    <dialog
      ref={janela}
      aria-labelledby="conferir-peca"
      onClose={aoFechar}
      // Toque fora da janela fecha
      onClick={(e) => e.target === e.currentTarget && janela.current?.close()}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50"
    >
      <div className="p-5">
        <div className="flex items-start gap-4">
          <RecorteDoDesenho
            url={peca.desenho?.url ?? null}
            x={peca.desenho?.x ?? null}
            y={peca.desenho?.y ?? null}
          />
          <div className="min-w-0 space-y-0.5">
            <h3 id="conferir-peca" className="font-bold leading-snug">
              {peca.nome}
            </h3>
            <p className="text-xs text-slate-500">
              {peca.maquina}
              {peca.numero && ` • nº ${peca.numero}`}
            </p>
            <DadosDaPeca peca={peca} />
          </div>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-slate-700">Quantidade a pedir</span>
          <CampoQuantidade
            nome={peca.nome}
            quantidade={quantidade}
            aoMudar={(nova) => setQuantidade(Math.max(1, nova))}
          />
        </div>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => janela.current?.close()}
            className="flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              aoConfirmar(quantidade);
              janela.current?.close();
            }}
            className="flex-1 rounded-lg bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-700"
          >
            {noPedido > 0 ? 'Mudar no pedido' : 'Incluir no pedido'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
