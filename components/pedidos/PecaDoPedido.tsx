import RecorteDoDesenho from '@/components/pedidos/RecorteDoDesenho';
import { Finalidade, FINALIDADES, ItemPedido } from '@/lib/pedidosInternos';

// Pedaços de tela iguais no quadro do pedido e na Lista de compra

export function Peca({ i }: { i: Pick<ItemPedido, 'codigo' | 'codigo_infopoint' | 'nome'> }) {
  return (
    <div>
      <span className="font-mono text-xs font-semibold text-orange-700">{i.codigo}</span>
      {i.codigo_infopoint && (
        <span className="text-xs text-slate-500"> • Infopoint {i.codigo_infopoint}</span>
      )}
      <div className="text-sm font-medium">{i.nome ?? 'Peça não encontrada no cadastro'}</div>
    </div>
  );
}

export function Foto({ i }: { i: ItemPedido }) {
  return <RecorteDoDesenho url={i.desenho_url} x={i.desenho_x} y={i.desenho_y} />;
}

// Cor diferente para a encomenda, porque tem alguém esperando
export function Etiqueta({ finalidade }: { finalidade: Finalidade }) {
  return (
    <span
      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
        finalidade === 'encomenda' ? 'bg-sky-100 text-sky-900' : 'bg-slate-200 text-slate-700'
      }`}
    >
      {FINALIDADES[finalidade]}
    </span>
  );
}

export function NoDesenho({ i }: { i: ItemPedido }) {
  if (!i.maquina) return null;
  return (
    <span className="block text-xs text-slate-600">
      {i.maquina}
      {i.numero_desenho && `, nº ${i.numero_desenho} no desenho`}
    </span>
  );
}

export function Repetido() {
  return (
    <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-300 text-slate-900">
      Repetido? Esta filial já pediu a mesma peça
    </span>
  );
}
