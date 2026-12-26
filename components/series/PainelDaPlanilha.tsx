import { useEffect, useState } from 'react';
import { BOTAO_CLARO } from '@/components/oficina/comum';
import { supabase } from '@/lib/supabase';
import { Comparacao, Gravacao, Linha, quando, semModeloValido } from './EstoqueInicial';

// A série está numa nota de entrada ou registro que diz o modelo, e a planilha diz o mesmo. A que só
// está numa nota de venda da CIAL conta em "Sem nota de entrada", para não aparecer nos dois.
const modeloConfere = (l: Linha) =>
  !semModeloValido(l) &&
  Boolean(l.modelo_fonte) &&
  l.resultado !== 'MODELO DIFERENTE' &&
  l.resultado !== 'SEM NOTA DE ENTRADA';

export interface Planilha {
  comparacao: Comparacao;
  gravacoes: Gravacao[];
}

// Muda a cada leitura do Painel, para ler junto. 'erro' = não deu para ler.
export function usePlanilha(atualizacao: unknown) {
  const [dados, setDados] = useState<Planilha | 'erro' | null>(null);
  useEffect(() => {
    if (!supabase || !atualizacao) return;
    let cancelado = false;
    Promise.all([supabase.rpc('serie_planilha_comparar'), supabase.rpc('serie_planilha_gravacoes')]).then(
      ([c, g]) => {
        if (!cancelado) setDados(c.error || g.error ? 'erro' : { comparacao: c.data, gravacoes: g.data });
      }
    );
    return () => {
      cancelado = true;
    };
  }, [atualizacao]);
  return dados;
}

// Conferência da planilha do Estoque inicial. Fica à parte porque não soma no estoque.
export default function PainelDaPlanilha({
  empresa,
  dados,
  aoAbrir,
}: {
  empresa: string;
  dados: Planilha;
  aoAbrir: () => void;
}) {
  if (!dados.comparacao.linhas.length) return null;

  const linhas = dados.comparacao.linhas.filter((l) => !empresa || l.unidade === empresa);
  const conta = (teste: (l: Linha) => boolean) => linhas.filter(teste).length;
  const ultima = dados.gravacoes[0];
  const quadros = [
    { titulo: 'Gravadas', valor: linhas.length },
    { titulo: 'Modelo confere com a nota', valor: conta(modeloConfere) },
    { titulo: 'Modelo diferente da nota', valor: conta((l) => l.resultado === 'MODELO DIFERENTE'), alerta: true },
    { titulo: 'Sem modelo', valor: conta(semModeloValido), alerta: true },
    { titulo: 'Sem nota de entrada', valor: conta((l) => l.resultado === 'SEM NOTA DE ENTRADA') },
  ];
  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold">Planilha importada</h2>
          <p className="text-sm text-slate-600 break-words">
            {ultima && `Última gravação em ${quando(ultima.em)} por ${ultima.quem}: ${ultima.arquivo}. `}
            Não soma no estoque.
          </p>
        </div>
        <button type="button" onClick={aoAbrir} className={BOTAO_CLARO}>
          Ver série por série
        </button>
      </div>
      <dl className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {quadros.map((q) => (
          <div key={q.titulo}>
            <dt className="text-sm text-slate-600">{q.titulo}</dt>
            <dd className={`text-2xl font-bold ${q.alerta && q.valor ? 'text-red-700' : ''}`}>
              {q.valor.toLocaleString('pt-BR')}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
