'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { BOTAO, BOTAO_CLARO, CAMPO, DadosDaOrdem } from './comum';

const MAQUINAS = [
  'LAVADORA',
  'MOTOSSERRA',
  'ROÇADEIRA',
  'SOPRADOR',
  'PULVERIZADOR',
  'MOTOBOMBA',
  'GERADOR',
  'CORTADOR DE GRAMA',
];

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
  const [data, setData] = useState(
    // sv-SE escreve a data de hoje como o campo espera: AAAA-MM-DD
    inicial?.data_etiqueta ?? new Date().toLocaleDateString('sv-SE')
  );
  const [maquina, setMaquina] = useState(inicial?.maquina ?? '');
  const [modelo, setModelo] = useState(inicial?.modelo ?? '');
  const [cliente, setCliente] = useState(inicial?.cliente_nome ?? '');
  const [observacoes, setObservacoes] = useState(inicial?.observacoes ?? '');
  const [modelos, setModelos] = useState<string[]>([]);

  useEffect(() => {
    async function carregarModelos() {
      if (!supabase) return;
      const { data: lista } = await supabase
        .from('equipamentos')
        .select('modelo')
        .eq('ativo', true)
        .order('modelo');
      if (lista) setModelos(lista.map((e) => e.modelo));
    }
    carregarModelos();
  }, []);

  function enviar(e: FormEvent) {
    e.preventDefault();
    aoSalvar({
      numero,
      data_etiqueta: data,
      maquina: maquina.trim().toUpperCase(),
      modelo: modelo.trim() || null,
      cliente_nome: cliente.trim() || null,
      observacoes: observacoes.trim() || null,
    });
  }

  const rotulo = 'block text-sm font-medium text-slate-700';
  return (
    <form onSubmit={enviar} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className={rotulo}>
          Número da etiqueta
          <input
            required
            autoFocus
            inputMode="numeric"
            maxLength={20}
            value={numero}
            onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
            className={`${CAMPO} text-xl font-bold tracking-wide`}
          />
        </label>
        <label className={rotulo}>
          Data da etiqueta
          <input
            required
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className={`${CAMPO} h-[50px]`}
          />
        </label>
        <label className={rotulo}>
          Máquina
          <input
            required
            pattern=".*\S.*"
            list="tipos-de-maquina"
            value={maquina}
            onChange={(e) => setMaquina(e.target.value)}
            placeholder="Ex.: LAVADORA"
            className={CAMPO}
          />
          <datalist id="tipos-de-maquina">
            {MAQUINAS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className={rotulo}>
          Modelo (se souber)
          <input
            list="modelos-do-catalogo"
            value={modelo}
            onChange={(e) => setModelo(e.target.value)}
            placeholder="Ex.: MS 250"
            className={CAMPO}
          />
          <datalist id="modelos-do-catalogo">
            {modelos.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className={`${rotulo} sm:col-span-2`}>
          Cliente
          <input
            autoComplete="off"
            value={cliente}
            onChange={(e) => setCliente(e.target.value)}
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
