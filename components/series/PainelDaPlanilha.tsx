import { useEffect, useState } from 'react';
import { BOTAO_CLARO } from '@/components/oficina/comum';
import { LINHAS_DE_PRODUTO, linhaDoModelo } from '@/lib/planilha';
import { supabase } from '@/lib/supabase';
import { Comparacao, Gravacao, Linha, quando, semModeloValido } from './EstoqueInicial';

const VISIVEIS = 12;
const th = 'py-2 px-1 sm:px-2 font-medium text-slate-600 text-right';
const td = 'py-2 px-1 sm:px-2 text-right tabular-nums';

// A série está numa nota de entrada ou registro que diz o modelo, e a planilha diz o mesmo. A que só
// está numa nota de venda da CIAL conta em "Sem nota de entrada", para não aparecer nos dois.
const modeloConfere = (l: Linha) =>
  !semModeloValido(l) &&
  Boolean(l.modelo_fonte) &&
  l.resultado !== 'MODELO DIFERENTE' &&
  l.resultado !== 'SEM NOTA DE ENTRADA';

// Conferência da planilha do Estoque inicial. Fica à parte porque não soma no estoque.
export default function PainelDaPlanilha({
  empresa,
  atualizacao,
  aoAbrir,
}: {
  empresa: string;
  // Muda a cada leitura do Painel, para ler junto
  atualizacao: unknown;
  aoAbrir: () => void;
}) {
  const [dados, setDados] = useState<{ comparacao: Comparacao; gravacoes: Gravacao[] } | null>(null);
  const [erro, setErro] = useState(false);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let cancelado = false;
    Promise.all([supabase.rpc('serie_planilha_comparar'), supabase.rpc('serie_planilha_gravacoes')]).then(
      ([c, g]) => {
        if (cancelado) return;
        setErro(Boolean(c.error || g.error));
        if (!c.error && !g.error) setDados({ comparacao: c.data, gravacoes: g.data });
      }
    );
    return () => {
      cancelado = true;
    };
  }, [atualizacao]);

  if (erro) {
    return (
      <p role="alert" className="text-red-700">
        Não foi possível carregar a planilha importada. Clique em Atualizar.
      </p>
    );
  }
  if (!dados?.comparacao.linhas.length) return null;

  const linhas = dados.comparacao.linhas.filter((l) => !empresa || l.unidade === empresa);
  const conta = (teste: (l: Linha) => boolean, lista = linhas) => lista.filter(teste).length;
  const ultima = dados.gravacoes[0];
  const quadros = [
    { titulo: 'Gravadas', valor: linhas.length },
    { titulo: 'Modelo confere com a nota', valor: conta(modeloConfere) },
    { titulo: 'Modelo diferente da nota', valor: conta((l) => l.resultado === 'MODELO DIFERENTE'), alerta: true },
    { titulo: 'Sem modelo', valor: conta(semModeloValido), alerta: true },
    { titulo: 'Sem nota de entrada', valor: conta((l) => l.resultado === 'SEM NOTA DE ENTRADA') },
  ];
  const nomeDe = (l: Linha) => (semModeloValido(l) ? 'Sem modelo' : l.modelo!);
  const modelos = Array.from(new Set(linhas.map(nomeDe)))
    .map((modelo) => {
      const lista = linhas.filter((l) => nomeDe(l) === modelo);
      return {
        modelo,
        total: lista.length,
        confere: conta(modeloConfere, lista),
        semNota: conta((l) => l.resultado === 'SEM NOTA DE ENTRADA', lista),
      };
    })
    .sort((a, b) => b.total - a.total || a.modelo.localeCompare(b.modelo));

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
      <dl className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        {quadros.map((q) => (
          <div key={q.titulo}>
            <dt className="text-sm text-slate-600">{q.titulo}</dt>
            <dd className={`text-2xl font-bold ${q.alerta && q.valor ? 'text-red-700' : ''}`}>
              {q.valor.toLocaleString('pt-BR')}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-slate-700 mb-3">
        {LINHAS_DE_PRODUTO.map(
          (linha) => `${linha}: ${conta((l) => !semModeloValido(l) && linhaDoModelo(l.modelo!) === linha)}`
        ).join(' • ')}
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200">
            <th className={`${th} !text-left !pl-0`}>Modelo</th>
            <th className={th}>Séries</th>
            <th className={th}>Confere com a nota</th>
            <th className={th}>Sem nota</th>
          </tr>
        </thead>
        <tbody>
          {(todos ? modelos : modelos.slice(0, VISIVEIS)).map((m) => (
            <tr key={m.modelo} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="py-2 pr-2 text-left font-bold">
                {m.modelo}
              </th>
              <td className={`${td} font-semibold`}>{m.total}</td>
              <td className={td}>{m.confere}</td>
              <td className={td}>{m.semNota}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {modelos.length > VISIVEIS && (
        <button type="button" onClick={() => setTodos(!todos)} className={`${BOTAO_CLARO} mt-3`}>
          {todos ? 'Mostrar menos' : `Mostrar todos os ${modelos.length} modelos`}
        </button>
      )}
    </section>
  );
}
