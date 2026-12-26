import { useState } from 'react';
import { BOTAO_CLARO } from '@/components/oficina/comum';
import { LOJAS } from '@/lib/lojas';
import { LINHAS_DE_PRODUTO, linhaDoModelo } from '@/lib/planilha';
import { type Comparacao, contarCores } from './EstoqueInicial';
import type { EmEstoque } from './calculoDoPainel';

const VISIVEIS = 16;
const [, , BATERIAS] = LINHAS_DE_PRODUTO;
const numero = (n: number) => n.toLocaleString('pt-BR');

interface Contada {
  modelo: string;
  loja: string | null;
  comNota: boolean;
  cor: string | null;
  emEstoque: boolean;
}

// O que está em estoque na plataforma mais o que só está na planilha, cada série uma vez. Em estoque,
// valem a loja e o modelo da plataforma. A que já saiu não conta, e a que trocou de chassi conta pelo
// número da plaqueta.
export function juntarMaquinas(estoque: EmEstoque[], { linhas }: Comparacao): Contada[] {
  const corDa = new Map(linhas.map((l) => [l.serie, l.cor]));
  const emEstoque = new Set(estoque.map((m) => m.serie.toUpperCase()));
  return [
    ...estoque.map((m) => ({
      modelo: m.modelo,
      loja: m.unidade,
      comNota: Boolean(m.nf),
      cor: corDa.get(m.serie.toUpperCase()) ?? null,
      emEstoque: true,
    })),
    ...linhas
      .filter((l) => !emEstoque.has(l.serie) && l.situacao !== 'saiu' && !l.plaqueta)
      .map((l) => ({
        modelo: l.modelo ?? 'Sem modelo',
        loja: l.unidade,
        comNota: Boolean(l.nf_entrada),
        cor: l.cor,
        emEstoque: false,
      })),
  ];
}

export default function TotalDeMaquinas({
  empresa,
  estoque,
  comparacao,
}: {
  empresa: string;
  // De todas as empresas: a mesma série pode estar em lojas diferentes na planilha e na plataforma
  estoque: EmEstoque[];
  comparacao: Comparacao;
}) {
  const [todos, setTodos] = useState(false);
  const todas = juntarMaquinas(estoque, comparacao).filter((m) => !empresa || m.loja === empresa);
  // A que tem cor no Excel (vendida, sumida, transferida...) não conta, mas segue gravada na planilha.
  // Se está em estoque na plataforma, vale o estoque: conta, com aviso.
  const daEmpresa = todas.filter((m) => !m.cor || m.emEstoque);
  const comCor = todas.filter((m) => m.cor && !m.emEstoque);
  const conferir = todas.filter((m) => m.cor && m.emEstoque);
  const maquinas = daEmpresa.filter((m) => linhaDoModelo(m.modelo) !== BATERIAS);
  const comNota = maquinas.filter((m) => m.comNota).length;
  const porLoja = [...LOJAS.map((l) => l.nome), null]
    .map((loja) => ({ loja: loja ?? 'Outras (Asa Sul)', total: maquinas.filter((m) => m.loja === loja).length }))
    .filter((l) => l.total);
  const grupos = LINHAS_DE_PRODUTO.map((linha) => {
    const modelos = new Map<string, { modelo: string; total: number; comNota: number }>();
    for (const m of daEmpresa.filter((x) => linhaDoModelo(x.modelo) === linha)) {
      const atual = modelos.get(m.modelo) ?? { modelo: m.modelo, total: 0, comNota: 0 };
      modelos.set(m.modelo, { ...atual, total: atual.total + 1, comNota: atual.comNota + Number(m.comNota) });
    }
    const lista = Array.from(modelos.values()).sort(
      (a, b) => b.total - a.total || a.modelo.localeCompare(b.modelo, 'pt-BR', { numeric: true })
    );
    return { linha, lista, total: lista.reduce((t, m) => t + m.total, 0) };
  }).filter((g) => g.total);
  const cores = contarCores(comCor);
  const quantos = grupos.reduce((t, g) => t + g.lista.length, 0);

  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h2 className="text-base font-bold">Total de máquinas</h2>
          <p className="text-4xl font-bold tabular-nums">{numero(maquinas.length)}</p>
          <p className="text-sm text-slate-600">
            Estoque da plataforma mais a planilha importada, cada série uma vez, sem as marcadas com cor no Excel.
          </p>
        </div>
        <dl className="flex gap-8">
          <div>
            <dt className="text-sm text-slate-600">Com nota de entrada</dt>
            <dd className="text-2xl font-bold tabular-nums">{numero(comNota)}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-600">Ainda sem nota</dt>
            <dd className="text-2xl font-bold tabular-nums">{numero(maquinas.length - comNota)}</dd>
          </div>
        </dl>
      </div>
      {!empresa && porLoja.length > 1 && (
        <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {porLoja.map((l) => (
            <li key={l.loja}>
              {l.loja}: <strong className="tabular-nums">{numero(l.total)}</strong>
            </li>
          ))}
        </ul>
      )}
      {comCor.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <h3 className="font-bold">Fora da conta por ter cor no Excel: {numero(comCor.length)}</h3>
          <p>A mesma série pode ter mais de uma cor.</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-1 mt-2">
            {cores.map((c) => (
              <li key={c.cor}>
                {c.cor}: <strong className="tabular-nums">{numero(c.total)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {conferir.length > 0 && (
        <p className="text-sm text-amber-900">
          <strong>Conferir: {numero(conferir.length)} com cor no Excel e em estoque na plataforma.</strong> Seguem na
          conta: {contarCores(conferir).map((c) => `${c.cor} ${c.total}`).join(', ')}.
        </p>
      )}
      {grupos.map((g) => (
        <div key={g.linha}>
          <h3 className="text-sm font-bold">
            {g.linha}: {numero(g.total)}
            {g.linha === BATERIAS && <span className="font-normal text-slate-600"> (fora do total de máquinas)</span>}
          </h3>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 text-sm">
            {(todos ? g.lista : g.lista.slice(0, VISIVEIS)).map((m) => (
              <li key={m.modelo} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-1.5">
                <span className="min-w-0">
                  <strong>{m.modelo}</strong>
                  {m.comNota > 0 && <span className="block text-xs text-slate-600">{numero(m.comNota)} com nota</span>}
                </span>
                <span className="font-semibold tabular-nums">{numero(m.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {grupos.some((g) => g.lista.length > VISIVEIS) && (
        <button type="button" onClick={() => setTodos(!todos)} className={BOTAO_CLARO}>
          {todos ? 'Mostrar menos' : `Mostrar todos os ${quantos} modelos`}
        </button>
      )}
    </section>
  );
}
