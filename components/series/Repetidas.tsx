import { AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Registro } from './comum';

// Muitas séries num endereço só passam do limite do servidor
const LOTE = 150;
const MOSTRAR = 200;

export interface Repetida {
  serie: string;
  modelo: string | null;
  onde: string;
}

// null = não deu para consultar; quem importa não pode seguir como se não houvesse repetida
export async function consultarRegistros(series: string[]): Promise<Record<string, Registro> | null> {
  if (!supabase) return null;
  const lotes = Array.from({ length: Math.ceil(series.length / LOTE) }, (_, n) =>
    series.slice(n * LOTE, (n + 1) * LOTE)
  );
  const achados: Record<string, Registro> = {};
  for (const lote of lotes) {
    const { data, error } = await supabase
      .from('serie_maquinas')
      .select('serie, situacao, unidade, serie_movimentacoes(id, operacao, status, descartado_em)')
      .in('serie', lote)
      .returns<Registro[]>();
    if (error) return null;
    data.forEach((r) => (achados[r.serie] = r));
  }
  return achados;
}

// Onde a série já está, para uma compra que está entrando. Vazio = é nova.
export function ondeJaEsta(r: Registro | undefined) {
  if (!r) return '';
  if (r.situacao === 'em_estoque') return `Já está em estoque em ${r.unidade}`;
  if (r.situacao === 'saiu') return 'Já entrou e já saiu do estoque';
  return r.serie_movimentacoes.some(
    (m) => m.operacao === 'Entrada' && m.status !== 'APROVADO' && !m.descartado_em
  )
    ? 'Já está em Pendências'
    : '';
}

export function CaixaDeRepetidas({ titulo, lista }: { titulo: string; lista: Repetida[] }) {
  if (!lista.length) return null;
  return (
    <details
      open={lista.length <= 10}
      className="text-sm text-red-900 bg-red-50 border border-l-8 border-red-600 rounded-lg p-3"
    >
      <summary className="cursor-pointer font-bold">
        <AlertTriangle aria-hidden className="inline w-4 h-4 mr-1.5 -mt-0.5" />
        {titulo}
      </summary>
      <ul className="mt-2 space-y-1">
        {lista.slice(0, MOSTRAR).map((r) => (
          <li key={`${r.serie} ${r.onde}`}>
            <strong className="tracking-wider">{r.serie}</strong> {r.modelo || 'sem modelo'} • {r.onde}
          </li>
        ))}
        {lista.length > MOSTRAR && <li>e mais {lista.length - MOSTRAR}</li>}
      </ul>
    </details>
  );
}
