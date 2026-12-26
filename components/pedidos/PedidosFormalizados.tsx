'use client';

import { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { Peca } from '@/components/pedidos/PecaDoPedido';
import {
  FABRICAS,
  Formalizado,
  linhasDaFabrica,
  linhasDoRelatorio,
  textoDaFabrica,
} from '@/lib/pedidosInternos';

const BOTAO = 'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold';

function baixar(arquivo: string, texto: string) {
  const endereco = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = endereco;
  link.download = arquivo;
  link.click();
  setTimeout(() => URL.revokeObjectURL(endereco), 1000);
}

// O relatório dos pedidos já formalizados, separado dos solicitados. A filial recebe do banco
// só as próprias peças.
export default function PedidosFormalizados({
  formalizados,
  liberado,
  recebe,
}: {
  formalizados: Formalizado[];
  // O .txt para a fábrica é só de administrador e gerente
  liberado: boolean;
  recebe: boolean;
}) {
  const [erro, setErro] = useState('');

  async function baixarRelatorio(f: Formalizado) {
    setErro('');
    try {
      const { gerarRelatorio } = await import('@/lib/relatorioDoPedidoPdf');
      gerarRelatorio(f).save(`pedido-formalizado-${f.numero}.pdf`);
    } catch {
      setErro('Não foi possível gerar o PDF. Confira a internet e tente de novo.');
    }
  }

  if (formalizados.length === 0)
    return <p className="text-sm text-slate-600">Nenhum pedido formalizado ainda.</p>;

  return (
    <>
      {recebe && !liberado && (
        <p className="mb-3 text-sm text-slate-600">
          Para baixar o .txt da fábrica, o gerente libera em Lista de compra.
        </p>
      )}
      {erro && (
        <p role="alert" className="mb-3 text-sm text-red-700">
          {erro}
        </p>
      )}
      <ul className="space-y-4">
        {formalizados.map((f, posicao) => {
          const linhas = linhasDoRelatorio(f.itens);
          const daFabrica = linhasDaFabrica(f.itens);
          return (
            <li key={f.numero} className="rounded-xl border border-slate-300 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-xl border-b border-slate-200 bg-slate-100 px-4 py-3">
                <div>
                  <h3 className="font-bold">Pedido formalizado nº {f.numero}</h3>
                  <p className="text-sm text-slate-700">
                    {new Date(f.criado_em).toLocaleDateString('pt-BR')} • {f.quem} • {linhas.length}{' '}
                    código(s), {linhas.reduce((s, l) => s + l.total, 0)} un.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => baixarRelatorio(f)}
                    className={`${BOTAO} bg-orange-600 text-white hover:bg-orange-700`}
                  >
                    <FileText className="h-4 w-4" />
                    Baixar relatório
                  </button>
                  {liberado &&
                    FABRICAS.map(({ nome, arquivo, stihl }) => {
                      const texto = textoDaFabrica(daFabrica.filter((l) => l.stihl === stihl));
                      return (
                        texto && (
                          <button
                            key={nome}
                            type="button"
                            onClick={() => baixar(`pedido-${f.numero}-${arquivo}.txt`, texto)}
                            className={`${BOTAO} border border-slate-300 bg-white hover:border-orange-400`}
                          >
                            <Download className="h-4 w-4" />
                            .txt {nome}
                          </button>
                        )
                      );
                    })}
                </div>
              </div>
              <details open={posicao === 0} className="px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold">Ver peças</summary>
                <ul className="divide-y divide-slate-200">
                  {linhas.map(({ peca, total, pedidos }) => (
                    <li key={peca.codigo} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <Peca i={peca} />
                        {pedidos.map((p, i) => (
                          <div key={i} className="text-xs text-slate-600">
                            {p}
                          </div>
                        ))}
                      </div>
                      <strong className="whitespace-nowrap">{total} un.</strong>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
