'use client';

import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

const MAXIMO = 999;

// Botões de menos e mais com o número no meio, que também pode ser digitado
export default function CampoQuantidade({
  nome,
  quantidade,
  aoMudar,
}: {
  nome: string;
  quantidade: number;
  // Recebe 0 quando a pessoa tira a última unidade
  aoMudar: (quantidade: number) => void;
}) {
  const [texto, setTexto] = useState(String(quantidade));

  useEffect(() => setTexto(String(quantidade)), [quantidade]);

  function digitar(valor: string) {
    const digitos = valor.replace(/\D/g, '').slice(0, 3);
    setTexto(digitos);
    // Campo vazio ou zero no meio da digitação não remove a peça
    if (Number(digitos) > 0) aoMudar(Number(digitos));
  }

  return (
    <span className="inline-flex items-center border border-slate-300 rounded-lg bg-white">
      <button
        type="button"
        onClick={() => aoMudar(quantidade - 1)}
        aria-label={`Tirar uma unidade de ${nome}`}
        className="p-2.5 rounded-l-lg text-slate-700 hover:bg-slate-100"
      >
        <Minus className="w-4 h-4" />
      </button>
      <input
        inputMode="numeric"
        value={texto}
        onChange={(e) => digitar(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => setTexto(String(quantidade))}
        // Dentro do formulário do cliente, Enter não pode enviar tudo
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        aria-label={`Quantidade de ${nome}`}
        className="w-14 py-1.5 text-center text-base font-semibold text-slate-900 border-x border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
      />
      <button
        type="button"
        onClick={() => aoMudar(Math.min(MAXIMO, quantidade + 1))}
        aria-label={`Mais uma unidade de ${nome}`}
        className="p-2.5 rounded-r-lg text-slate-700 hover:bg-slate-100"
      >
        <Plus className="w-4 h-4" />
      </button>
    </span>
  );
}
