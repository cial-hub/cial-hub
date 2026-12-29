import { empresaDaNota } from './lojas';
import { lerNota, maquinasDaNota } from './nfe';
import { chaveCancelada, costumaVoltar } from './notasEmLote';

// O que a função notas-por-email guarda de cada XML. Sem motivo, a máquina é registrada
// sozinha: a operação sai da própria nota.
export type DoEmail =
  | { tipo: 'cancelamento'; chave: string }
  | { tipo: 'item'; arquivo: string; motivo: string }
  | {
      tipo: 'item';
      chave: string;
      nf: string;
      data: string;
      emissao: string;
      operacao: 'Entrada' | 'Transferência' | 'Saída';
      empresa: string;
      destino?: string;
      natureza: string;
      vendedor: string;
      serie?: string;
      modelo?: string;
      motivo?: string;
    };

// No começo da descrição: "CORRENTE PARA MOTOSSERRA" é peça
const MAQUINA = /^\s*(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)\b/i;

export function lerDoEmail(nome: string, xml: string, modelos: string[]): DoEmail[] {
  const cancelada = chaveCancelada(xml);
  // Outros eventos, como carta de correção, não mudam o estoque
  if (cancelada !== null) return cancelada.length === 44 ? [{ tipo: 'cancelamento', chave: cancelada }] : [];
  const nota = lerNota(xml);
  // XML de boleto, frete ou serviço também chega por e-mail: não é dúvida de máquina
  if (!nota) return /<(\w+:)?infNFe\b/.test(xml) ? [{ tipo: 'item', arquivo: nome, motivo: 'XML COM DEFEITO' }] : [];
  if (nota.chave.length !== 44 || !/^\d+$/.test(nota.numero) || !/^\d{4}-\d{2}-\d{2}$/.test(nota.data)) {
    return [{ tipo: 'item', arquivo: nome, motivo: 'XML COM DEFEITO' }];
  }
  if (nota.semValor) return /teste/i.test(nota.semValor) ? [] : [{ tipo: 'cancelamento', chave: nota.chave }];
  const daNota = empresaDaNota(nota);
  if (!daNota) return [];
  const base = {
    tipo: 'item' as const,
    chave: nota.chave,
    nf: nota.numero,
    data: nota.data,
    emissao: nota.emissao,
    operacao: daNota.operacao,
    empresa: daNota.empresa,
    ...(daNota.destino && { destino: daNota.destino }),
    natureza: nota.natureza,
    vendedor: nota.vendedor,
  };
  const maquinas = maquinasDaNota(nota, modelos);
  if (!maquinas.length) {
    return nota.itens.some((i) => MAQUINA.test(i.descricao)) ? [{ ...base, motivo: 'SEM SÉRIE NA NOTA' }] : [];
  }
  const motivo = !/<(\w+:)?infProt\b/.test(xml)
    ? 'SEM AUTORIZAÇÃO DA SEFAZ'
    : daNota.operacao !== 'Transferência' && costumaVoltar(nota.natureza)
      ? 'COSTUMA VOLTAR'
      : undefined;
  return maquinas.map(({ serie, modelo }) => ({ ...base, serie, modelo, ...(motivo && { motivo }) }));
}
