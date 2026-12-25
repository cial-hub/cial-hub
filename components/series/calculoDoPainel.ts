import { diaDeHoje } from '@/components/oficina/comum';
import { supabase } from '@/lib/supabase';
import type { Maquina, Movimentacao } from './comum';

// Máquina em estoque há mais dias que isto é considerada parada
export const DIAS_PARADA = 90;

export const PERIODOS = [
  { dias: 7, texto: 'Últimos 7 dias' },
  { dias: 30, texto: 'Últimos 30 dias' },
  { dias: 90, texto: 'Últimos 90 dias' },
  { dias: 365, texto: 'Últimos 12 meses' },
];

export type Movimento = Pick<
  Movimentacao,
  | 'id'
  | 'operacao'
  | 'unidade_origem'
  | 'unidade_destino'
  | 'nf_numero'
  | 'data_movimento'
  | 'status'
  | 'modelo_lido'
  | 'quem'
  | 'troca'
  | 'descartado_em'
> & { maquina_id: string; parceiro: string | null; quita: string | null };

export interface Dados {
  maquinas: Maquina[];
  movimentos: Movimento[]; // na ordem em que foram registrados
}

// O Supabase devolve no máximo 1000 linhas por vez
const LOTE = 1000;

async function buscarTudo<T>(tabela: string, colunas: string): Promise<T[]> {
  const todas: T[] = [];
  for (let inicio = 0; ; inicio += LOTE) {
    const { data, error } = await supabase!
      .from(tabela)
      .select(colunas)
      .order('criado_em')
      .order('id')
      .range(inicio, inicio + LOTE - 1)
      .returns<T[]>();
    if (error) throw error;
    const linhas = (data ?? []) as T[];
    todas.push(...linhas);
    if (linhas.length < LOTE) return todas;
  }
}

export async function buscarDados(): Promise<Dados> {
  const [maquinas, movimentos] = await Promise.all([
    buscarTudo<Maquina>('serie_maquinas', 'id, modelo, serie, situacao, unidade, modelo_confirmado'),
    buscarTudo<Movimento>(
      'serie_movimentacoes',
      'id, maquina_id, operacao, unidade_origem, unidade_destino, nf_numero, data_movimento, status, ' +
        'modelo_lido, quem, troca, descartado_em, parceiro, quita'
    ),
  ]);
  return { maquinas, movimentos };
}

const DIA = 86400000;
const somarDias = (data: string, dias: number) =>
  new Date(Date.parse(data) + dias * DIA).toISOString().slice(0, 10);
export const diasEntre = (de: string, ate: string) =>
  Math.max(0, Math.round((Date.parse(ate) - Date.parse(de)) / DIA));

const entra = (m: Movimento) => m.operacao === 'Entrada' || m.operacao === 'Entrada de parceiro';
const sai = (m: Movimento) => m.operacao === 'Saída' || m.operacao === 'Devolução ao parceiro';

export interface EmEstoque extends Maquina {
  desde: string | null;
  dias: number;
  nf: string | null;
  parceiro: string | null;
}

export function calcular({ maquinas, movimentos }: Dados, dias: number, empresa: string, hoje = diaDeHoje()) {
  const daEmpresa = (nome: string | null) => !empresa || nome === empresa;
  const aprovados = movimentos.filter((m) => m.status === 'APROVADO');
  const inicio = somarDias(hoje, 1 - dias);
  const inicioAnterior = somarDias(inicio, -dias);
  const noPeriodo = (m: Movimento) => m.data_movimento >= inicio && m.data_movimento <= hoje;
  const noAnterior = (m: Movimento) => m.data_movimento >= inicioAnterior && m.data_movimento < inicio;

  // Refaz o caminho de cada máquina: última entrada e com qual empresa ela estava ao sair
  const chegada = new Map<string, Movimento>();
  const local = new Map<string, string | null>();
  const porOutraEmpresa: Movimento[] = [];
  for (const m of aprovados) {
    if (sai(m)) {
      const estava = local.get(m.maquina_id);
      if (m.operacao === 'Saída' && estava && estava !== m.unidade_origem) porOutraEmpresa.push(m);
      continue;
    }
    if (m.operacao !== 'Transferência') chegada.set(m.maquina_id, m);
    local.set(m.maquina_id, m.unidade_destino);
  }

  // O estoque vale pela situação da máquina, não por entradas menos saídas
  const estoqueGeral: EmEstoque[] = maquinas
    .filter((m) => m.situacao === 'em_estoque')
    .map((m) => {
      const c = chegada.get(m.id);
      return {
        ...m,
        desde: c?.data_movimento ?? null,
        dias: c ? diasEntre(c.data_movimento, hoje) : 0,
        nf: c?.nf_numero ?? null,
        parceiro: c?.parceiro ?? null,
      };
    });
  const estoque = estoqueGeral.filter((m) => daEmpresa(m.unidade));

  const entradasDe = (e: string) => (m: Movimento) => entra(m) && (!e || m.unidade_destino === e);
  const saidasDe = (e: string) => (m: Movimento) => sai(m) && (!e || m.unidade_origem === e);
  const doPeriodo = aprovados.filter(noPeriodo);
  const entradas = doPeriodo.filter(entradasDe(empresa));
  const saidas = doPeriodo.filter(saidasDe(empresa));
  const anteriores = aprovados.filter(noAnterior);

  // Sem origem, a pendência é da empresa de destino, como na aba Pendências
  const donoDe = (m: Movimento) => m.unidade_origem ?? m.unidade_destino;
  const abertas = movimentos.filter((m) => m.status !== 'APROVADO' && !m.descartado_em);
  const pendencias = abertas.filter((m) => daEmpresa(donoDe(m)));

  const quitadas = new Set(aprovados.map((m) => m.quita).filter(Boolean));
  const aDevolverGeral = aprovados.filter(
    (m) => m.operacao === 'Entrada de parceiro' && !quitadas.has(m.id)
  );
  const aDevolver = aDevolverGeral.filter((m) => daEmpresa(m.unidade_destino));

  const maquinaDe = new Map(maquinas.map((m) => [m.id, m]));
  const modeloDe = (m: Movimento) => maquinaDe.get(m.maquina_id)?.modelo ?? m.modelo_lido ?? '';

  const modelos = new Map<string, { modelo: string; total: number; saidas: number; maisAntiga: number }>();
  const linhaDo = (modelo: string) => {
    const linha = modelos.get(modelo) ?? { modelo, total: 0, saidas: 0, maisAntiga: 0 };
    modelos.set(modelo, linha);
    return linha;
  };
  for (const m of estoque) {
    const linha = linhaDo(m.modelo);
    linha.total += 1;
    linha.maisAntiga = Math.max(linha.maisAntiga, m.dias);
  }
  for (const m of saidas) linhaDo(modeloDe(m)).saidas += 1;

  const contar = <T,>(lista: T[], quais: (item: T) => boolean) => lista.filter(quais).length;
  const pessoas = new Map<string, { nome: string; registros: number; pendencias: number }>();
  for (const m of movimentos) {
    if (m.descartado_em || !noPeriodo(m)) continue;
    if (empresa && m.unidade_origem !== empresa && m.unidade_destino !== empresa) continue;
    const nome = m.quem?.trim() || 'Não informado';
    const p = pessoas.get(nome.toUpperCase()) ?? { nome, registros: 0, pendencias: 0 };
    p.registros += 1;
    if (m.status !== 'APROVADO') p.pendencias += 1;
    pessoas.set(nome.toUpperCase(), p);
  }

  return {
    inicio,
    hoje,
    estoque,
    entradas,
    saidas,
    entradasAntes: contar(anteriores, entradasDe(empresa)),
    saidasAntes: contar(anteriores, saidasDe(empresa)),
    transferencias: doPeriodo.filter(
      (m) =>
        m.operacao === 'Transferência' && (daEmpresa(m.unidade_origem) || daEmpresa(m.unidade_destino))
    ),
    divergencias: pendencias.filter((m) => m.status === 'DIVERGÊNCIA'),
    semDados: pendencias.filter((m) => m.status === 'PENDENTE DE DADOS'),
    aDevolver,
    paradas: estoque.filter((m) => m.dias > DIAS_PARADA),
    semModelo: estoque.filter((m) => !m.modelo_confirmado),
    trocas: doPeriodo.filter(
      (m) => m.troca && (daEmpresa(m.unidade_origem) || daEmpresa(m.unidade_destino))
    ),
    porOutraEmpresa: porOutraEmpresa.filter((m) => noPeriodo(m) && daEmpresa(m.unidade_origem)),
    modelos: Array.from(modelos.values()).sort(
      (a, b) => b.total - a.total || b.saidas - a.saidas || a.modelo.localeCompare(b.modelo)
    ),
    porEmpresa: (nome: string) => ({
      estoque: contar(estoqueGeral, (m) => m.unidade === nome),
      entradas: contar(doPeriodo, entradasDe(nome)),
      saidas: contar(doPeriodo, saidasDe(nome)),
      pendencias: contar(abertas, (m) => donoDe(m) === nome),
      aDevolver: contar(aDevolverGeral, (m) => m.unidade_destino === nome),
    }),
    idades: [
      { texto: 'Até 30 dias', total: contar(estoque, (m) => m.dias <= 30) },
      { texto: '31 a 60 dias', total: contar(estoque, (m) => m.dias > 30 && m.dias <= 60) },
      { texto: `61 a ${DIAS_PARADA} dias`, total: contar(estoque, (m) => m.dias > 60 && m.dias <= DIAS_PARADA) },
      { texto: `Mais de ${DIAS_PARADA} dias`, total: contar(estoque, (m) => m.dias > DIAS_PARADA) },
    ],
    pessoas: Array.from(pessoas.values()).sort((a, b) => b.registros - a.registros),
    ultimas: aprovados
      .filter((m) => !empresa || m.unidade_origem === empresa || m.unidade_destino === empresa)
      .slice(-8)
      .reverse()
      .map((m) => ({ ...m, modelo: modeloDe(m), serie: maquinaDe.get(m.maquina_id)?.serie ?? '' })),
    ritmo: agrupar(inicio, dias, entradas, saidas),
  };
}

export type Painel = ReturnType<typeof calcular>;

export interface Coluna {
  de: string;
  ate: string;
  entradas: number;
  saidas: number;
}

// Por dia até 30 dias, por semana até 90 e por mês no ano
function agrupar(inicio: string, dias: number, entradas: Movimento[], saidas: Movimento[]) {
  const colunas: Coluna[] = [];
  const colunaDoDia = new Map<string, Coluna>();
  let anterior = '';
  for (let i = 0; i < dias; i += 1) {
    const dia = somarDias(inicio, i);
    const grupo = dias <= 30 ? dia : dias <= 90 ? String(Math.floor(i / 7)) : dia.slice(0, 7);
    if (grupo !== anterior) colunas.push({ de: dia, ate: dia, entradas: 0, saidas: 0 });
    anterior = grupo;
    const coluna = colunas[colunas.length - 1];
    coluna.ate = dia;
    colunaDoDia.set(dia, coluna);
  }
  for (const m of entradas) colunaDoDia.get(m.data_movimento)!.entradas += 1;
  for (const m of saidas) colunaDoDia.get(m.data_movimento)!.saidas += 1;
  return colunas;
}
