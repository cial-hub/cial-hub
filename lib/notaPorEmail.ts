import { empresaDaNota } from './lojas';
import { lerNota, maquinasDaNota } from './nfe';
import { chaveCancelada, costumaVoltar } from './notasEmLote';

// O que a função notas-por-email guarda de cada XML. Sem motivo, a máquina entra na baixa automática.
export type DoEmail =
  | { tipo: 'cancelamento'; chave: string }
  | { tipo: 'item'; arquivo: string; motivo: string }
  | {
      tipo: 'item';
      chave: string;
      nf: string;
      data: string;
      empresa: string;
      natureza: string;
      vendedor: string;
      serie?: string;
      modelo?: string;
      motivo?: string;
    };

const MAQUINA = /\b(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)/i;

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
    empresa: daNota.empresa,
    natureza: nota.natureza,
    vendedor: nota.vendedor,
  };
  const maquinas = maquinasDaNota(nota, modelos);
  if (!maquinas.length) {
    const semSerie = daNota.operacao === 'Saída' && nota.itens.some((i) => MAQUINA.test(i.descricao));
    return semSerie ? [{ ...base, motivo: 'SEM SÉRIE NA NOTA' }] : [];
  }
  // A baixa automática é só de saída. Entrada e transferência viram um aviso por nota.
  if (daNota.operacao !== 'Saída') {
    return [{ ...base, motivo: daNota.operacao === 'Entrada' ? 'NOTA DE ENTRADA' : 'TRANSFERÊNCIA' }];
  }
  const motivo = !/<(\w+:)?infProt\b/.test(xml)
    ? 'SEM AUTORIZAÇÃO DA SEFAZ'
    : costumaVoltar(nota.natureza)
      ? 'COSTUMA VOLTAR'
      : undefined;
  return maquinas.map(({ serie, modelo }) => ({ ...base, serie, modelo, ...(motivo && { motivo }) }));
}
