'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import { LOJAS } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import { COLUNAS_MOVIMENTACAO, DE_PARCEIRO, Movimentacao, OPERACOES, baixarPlanilha, descreverUnidade } from './comum';
import { EtiquetaDeLiberada } from './LiberarRepetida';
import { EtiquetaDeTroca } from './TrocaDeChassi';

// O Supabase devolve no máximo 1000 linhas por vez
const LOTE = 1000;
const rotulo = 'block text-sm font-medium text-slate-700';

const serieDe = (m: Movimentacao) => m.serie_maquinas?.serie ?? '';
const modeloDe = (m: Movimentacao) => m.serie_maquinas?.modelo ?? m.modelo_lido ?? '';

// A observação sem a frase padrão e sem a troca, que já aparece na etiqueta
const extraDe = (m: Movimentacao) =>
  (m.observacao ?? '')
    .replace(/^TROCA DE CHASSI: [^.]*\. /, '')
    .replace(/^Tudo compatível para baixa\/registro(\. )?/, '');

function baixar(lista: Movimentacao[], nome: string) {
  baixarPlanilha(
    nome,
    'Data;Operação;Empresa;Destino;Modelo;Série;Série na nota (troca de chassi);NF;Chave da NF;Registrado por;Observação',
    lista.map((m) => [
      formatarData(m.data_movimento),
      m.operacao,
      m.unidade_origem ?? m.unidade_destino ?? '',
      m.operacao === 'Transferência' ? m.unidade_destino ?? '' : '',
      modeloDe(m),
      serieDe(m),
      m.troca ? m.serie_fonte ?? '' : '',
      m.nf_numero ?? '',
      m.nf_chave ?? '',
      m.quem ?? '',
      m.observacao ?? '',
    ])
  );
}

// Só o que foi aprovado: é o que mexeu no estoque
export default function RelatorioDeSeries() {
  const [operacao, setOperacao] = useState('Saída');
  const [empresa, setEmpresa] = useState('');
  const [de, setDe] = useState(`${diaDeHoje().slice(0, 7)}-01`);
  const [ate, setAte] = useState(diaDeHoje());
  const [lista, setLista] = useState<Movimentacao[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let cancelado = false;
    async function carregar() {
      if (!supabase || !de || !ate) return;
      setLista(null);
      const todas: Movimentacao[] = [];
      let falhou = false;
      for (let inicio = 0; !cancelado; inicio += LOTE) {
        let consulta = supabase
          .from('serie_movimentacoes')
          .select(COLUNAS_MOVIMENTACAO)
          .eq('status', 'APROVADO')
          .gte('data_movimento', de)
          .lte('data_movimento', ate);
        if (operacao) consulta = consulta.eq('operacao', operacao);
        if (empresa) {
          consulta = consulta.or(`unidade_origem.eq."${empresa}",unidade_destino.eq."${empresa}"`);
        }
        const { data, error } = await consulta
          .order('data_movimento', { ascending: false })
          .order('id')
          .range(inicio, inicio + LOTE - 1)
          .returns<Movimentacao[]>();
        falhou = Boolean(error);
        todas.push(...(data ?? []));
        if (falhou || (data ?? []).length < LOTE) break;
      }
      if (cancelado) return;
      setErro(falhou);
      setLista(falhou ? [] : todas);
    }
    carregar();
    return () => {
      cancelado = true;
    };
  }, [operacao, empresa, de, ate]);

  const porEmpresa = LOJAS.map(({ nome }) => ({
    nome,
    total: (lista ?? []).filter((m) => (m.unidade_origem ?? m.unidade_destino) === nome).length,
  })).filter((e) => e.total > 0);

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <label className={rotulo}>
          Operação
          <select value={operacao} onChange={(e) => setOperacao(e.target.value)} className={CAMPO}>
            <option value="">Todas</option>
            {OPERACOES.map((o) => (
              <option key={o.valor}>{o.valor}</option>
            ))}
            {DE_PARCEIRO.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <label className={rotulo}>
          Empresa
          <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className={CAMPO}>
            <option value="">Todas</option>
            {LOJAS.map((l) => (
              <option key={l.nome}>{l.nome}</option>
            ))}
          </select>
        </label>
        <label className={rotulo}>
          De
          <input type="date" value={de} max={ate} onChange={(e) => setDe(e.target.value)} className={CAMPO} />
        </label>
        <label className={rotulo}>
          Até
          <input type="date" value={ate} min={de} onChange={(e) => setAte(e.target.value)} className={CAMPO} />
        </label>
      </div>

      {erro ? (
        <p role="alert" className="text-red-700 text-center py-10">
          Não foi possível carregar. Confira a internet e tente de novo.
        </p>
      ) : !lista ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          Nenhuma movimentação aprovada neste período.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-slate-700">
              <strong>
                {lista.length} {lista.length === 1 ? 'máquina' : 'máquinas'}
              </strong>
              {porEmpresa.map((e) => ` • ${e.nome}: ${e.total}`).join('')}
            </p>
            <button
              type="button"
              onClick={() => baixar(lista, `series-stihl-${de}-a-${ate}.csv`)}
              className={BOTAO_CLARO}
            >
              <Download className="w-4 h-4" />
              Baixar planilha
            </button>
          </div>
          <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {lista.map((m) => (
              <li key={m.id} className="px-4 py-3 sm:flex sm:items-center sm:gap-4">
                <span className="block font-bold sm:w-24 shrink-0">{modeloDe(m)}</span>
                <span className="block font-semibold tracking-wider break-all sm:w-32 shrink-0">
                  {serieDe(m)}
                </span>
                <span className="block text-sm text-slate-600 min-w-0">
                  <strong className="text-slate-900">
                    {m.operacao} • {descreverUnidade(m)}
                  </strong>{' '}
                  • {formatarData(m.data_movimento)} • NF {m.nf_numero ?? 'não informada'}
                  {m.liberacao && (
                    <span className="block my-1">
                      <EtiquetaDeLiberada />
                    </span>
                  )}
                  {m.troca && (
                    <span className="block my-1">
                      <EtiquetaDeTroca nota={m.serie_fonte} plaqueta={serieDe(m)} />
                    </span>
                  )}
                  {extraDe(m) && <span className="block">{extraDe(m)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
