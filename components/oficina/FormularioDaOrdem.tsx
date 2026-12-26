'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { principalPrimeiro } from '@/lib/catalogo';
import { supabase } from '@/lib/supabase';
import { BOTAO, BOTAO_CLARO, CAMPO, DadosDaOrdem, mesmoTexto } from './comum';

interface Maquina {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
  foto_capa_url: string | null;
}

// Só o número é obrigatório. A máquina entra com um clique; o que não está no
// catálogo é digitado no mesmo campo.
export default function FormularioDaOrdem({
  inicial,
  rotuloSalvar,
  salvando,
  aoSalvar,
  aoCancelar,
  children,
}: {
  inicial?: DadosDaOrdem;
  rotuloSalvar: string;
  salvando: boolean;
  aoSalvar: (dados: DadosDaOrdem) => void;
  aoCancelar: () => void;
  children?: ReactNode;
}) {
  const [numero, setNumero] = useState(inicial?.numero ?? '');
  const [maquina, setMaquina] = useState(inicial?.modelo ?? inicial?.maquina ?? '');
  const [cliente, setCliente] = useState(inicial?.cliente_nome ?? '');
  const [data, setData] = useState(
    // sv-SE escreve a data de hoje como o campo espera: AAAA-MM-DD
    inicial?.data_etiqueta ?? new Date().toLocaleDateString('sv-SE')
  );
  const [observacoes, setObservacoes] = useState(inicial?.observacoes ?? '');
  const [catalogo, setCatalogo] = useState<Maquina[]>([]);

  useEffect(() => {
    async function carregarCatalogo() {
      if (!supabase) return;
      const { data: lista } = await supabase
        .from('equipamentos')
        .select('id, marca, categoria, modelo, foto_capa_url')
        .eq('ativo', true)
        .returns<Maquina[]>();
      if (lista) setCatalogo(principalPrimeiro(lista));
    }
    carregarCatalogo();
  }, []);

  const digitado = maquina.trim();
  const escolhida = digitado ? catalogo.find((m) => mesmoTexto(m.modelo, digitado)) : undefined;
  const visiveis =
    !digitado || escolhida
      ? catalogo
      : catalogo.filter((m) =>
          `${m.marca} ${m.categoria} ${m.modelo}`.toUpperCase().includes(digitado.toUpperCase())
        );

  function enviar(e: FormEvent) {
    e.preventDefault();
    const semMudanca = inicial && mesmoTexto(digitado, inicial.modelo ?? inicial.maquina);
    aoSalvar({
      numero,
      data_etiqueta: data,
      ...(escolhida
        ? { maquina: escolhida.categoria.trim(), modelo: escolhida.modelo.trim() }
        : semMudanca
          ? { maquina: inicial.maquina, modelo: inicial.modelo }
          : { maquina: digitado.toUpperCase() || null, modelo: null }),
      cliente_nome: cliente.trim() || null,
      observacoes: observacoes.trim() || null,
    });
  }

  const rotulo = 'block text-sm font-medium text-slate-700';
  return (
    <form onSubmit={enviar} className="space-y-5">
      <label className={`${rotulo} max-w-xs`}>
        Número da etiqueta
        <input
          required
          autoFocus
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          value={numero}
          onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
          className={`${CAMPO} !text-2xl !font-bold tracking-wide`}
        />
      </label>

      <div>
        <label className={rotulo}>
          Máquina: clique no modelo ou digite
          <input
            autoComplete="off"
            value={maquina}
            onChange={(e) => setMaquina(e.target.value)}
            placeholder="Ex.: MS 250 ou LAVADORA"
            className={CAMPO}
          />
        </label>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto p-0.5">
          {visiveis.map((m) => {
            const ativa = m.id === escolhida?.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={ativa}
                onClick={() => setMaquina(ativa ? '' : m.modelo)}
                className={`text-left rounded-lg border-2 p-3 transition ${
                  ativa
                    ? 'border-emerald-600 bg-emerald-50'
                    : 'border-slate-200 bg-white hover:border-orange-400'
                }`}
              >
                {m.foto_capa_url && (
                  <img src={m.foto_capa_url} alt="" className="w-full h-24 object-contain mb-2" />
                )}
                <span className="flex items-center justify-between gap-2 font-bold">
                  {m.modelo}
                  {ativa && <Check className="w-4 h-4 text-emerald-700" />}
                </span>
                <span className="block text-xs text-slate-600">{m.categoria}</span>
              </button>
            );
          })}
        </div>
        {digitado && !escolhida && visiveis.length === 0 && (
          <p className="text-sm text-slate-600 mt-1">
            Fora do catálogo. A máquina fica anotada como {digitado.toUpperCase()}.
          </p>
        )}
      </div>

      <label className={rotulo}>
        Nome do cliente
        <input
          autoComplete="off"
          value={cliente}
          onChange={(e) => setCliente(e.target.value)}
          className={CAMPO}
        />
      </label>

      <details
        open={Boolean(inicial)}
        className="rounded-lg border border-slate-200 px-4 py-3"
      >
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">
          Mais dados
        </summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
          <label className={rotulo}>
            Data da etiqueta
            <input
              required
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className={CAMPO}
            />
          </label>
          <label className={`${rotulo} sm:col-span-2`}>
            Defeito ou observação
            <textarea
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className={CAMPO}
            />
          </label>
        </div>
      </details>

      {children}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={salvando} className={BOTAO}>
          {salvando ? 'Salvando...' : rotuloSalvar}
        </button>
        <button type="button" onClick={aoCancelar} className={BOTAO_CLARO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
