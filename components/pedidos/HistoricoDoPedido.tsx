import { Alteracao } from '@/lib/pedidosInternos';

const oQueMudou = ({ antes, depois }: Alteracao) => {
  if (antes === 0) return `incluída, ${depois} un.`;
  if (depois === 0) return 'tirada do pedido';
  return `de ${antes} para ${depois} un.`;
};

export default function HistoricoDoPedido({ alteracoes }: { alteracoes: Alteracao[] }) {
  if (alteracoes.length === 0) return null;
  return (
    <details className="text-sm text-slate-700">
      <summary className="cursor-pointer font-medium hover:text-orange-700">
        Alterações neste pedido ({alteracoes.length})
      </summary>
      <ul className="mt-1 space-y-1 text-xs text-slate-600">
        {alteracoes.map((a, posicao) => (
          <li key={posicao}>
            {new Date(a.criado_em).toLocaleString('pt-BR', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}{' '}
            • {a.quem} • {a.nome}: {oQueMudou(a)}
          </li>
        ))}
      </ul>
    </details>
  );
}
