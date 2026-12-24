'use client';

import { useState } from 'react';
import { Check, Download } from 'lucide-react';
import { ItemPedido, linhasDaFabrica, textoDaFabrica } from '@/lib/pedidosInternos';

const FABRICAS = [
  { nome: 'STIHL', arquivo: 'pedido-stihl', stihl: true },
  { nome: 'Outras marcas', arquivo: 'pedido-outras-marcas', stihl: false },
];

// O pedido para a fábrica em .txt, com o código original, para não digitar de novo
export default function ArquivoDaFabrica({
  itens,
  ocupado,
  aoPedir,
}: {
  itens: ItemPedido[];
  ocupado: boolean;
  aoPedir: (alvos: { id: string; quantidade: number }[]) => void;
}) {
  const [comConferir, setComConferir] = useState(false);
  // O que foi no último arquivo de cada fábrica: só isso pode ser marcado como pedido
  const [baixados, setBaixados] = useState<Record<string, string>>({});
  const linhas = linhasDaFabrica(itens, comConferir);
  const tudo = textoDaFabrica(linhasDaFabrica(itens, true));
  const temAConferir = tudo !== textoDaFabrica(linhasDaFabrica(itens, false));

  if (tudo === '') return null;

  function baixar(arquivo: string, texto: string) {
    const endereco = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = endereco;
    link.download = `${arquivo}-${new Date().toLocaleDateString('sv-SE')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(endereco), 1000);
    setBaixados({ ...baixados, [arquivo]: texto });
  }

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold">Pedido para a fábrica em .txt</h2>
      <p className="text-sm text-slate-600">
        Código original e quantidade, somando os pedidos de todas as lojas.
      </p>
      {temAConferir && (
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={comConferir}
            onChange={(e) => setComConferir(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-orange-600"
          />
          Incluir também o que está em Contar ou conferir antes
        </label>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FABRICAS.map((f) => {
          const daFabrica = linhas.filter((l) => l.stihl === f.stihl);
          if (daFabrica.length === 0) return null;
          const texto = textoDaFabrica(daFabrica);
          return (
            <div key={f.arquivo} className="rounded-lg border border-slate-200 p-3">
              <h3 className="text-sm font-semibold">
                {f.nome}{' '}
                <span className="font-normal text-slate-600">
                  • {daFabrica.length} código(s), {daFabrica.reduce((s, l) => s + l.quantidade, 0)}{' '}
                  un.
                </span>
              </h3>
              <pre className="my-2 max-h-40 overflow-auto rounded bg-slate-100 p-2 font-mono text-xs">
                {texto}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => baixar(f.arquivo, texto)}
                  aria-label={`Baixar .txt ${f.nome}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-700"
                >
                  <Download className="h-4 w-4" />
                  Baixar .txt
                </button>
                {baixados[f.arquivo] === texto && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => aoPedir(daFabrica.flatMap((l) => l.alvos))}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    Já enviei, marcar tudo como pedido
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
