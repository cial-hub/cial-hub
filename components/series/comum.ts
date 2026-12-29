import { MaquinaNaNota, NotaLida } from '@/lib/nfe';
import { supabase } from '@/lib/supabase';

export type Operacao =
  | 'Saldo inicial'
  | 'Entrada'
  | 'Transferência'
  | 'Saída'
  | 'Entrada de parceiro'
  | 'Devolução ao parceiro';
export type Status = 'APROVADO' | 'DIVERGÊNCIA' | 'PENDENTE DE DADOS';

// As de parceiro têm aba própria
export const DE_PARCEIRO: Operacao[] = ['Entrada de parceiro', 'Devolução ao parceiro'];

export const OPERACOES: { valor: Operacao; ajuda: string }[] = [
  { valor: 'Entrada', ajuda: 'Compra ou devolução' },
  { valor: 'Saída', ajuda: 'Venda, entrega ou garantia' },
  { valor: 'Transferência', ajuda: 'Entre filiais' },
  { valor: 'Saldo inicial', ajuda: 'Máquina que já estava na loja' },
];

export const FONTES = [
  { valor: 'nota_fiscal', texto: 'Nota fiscal' },
  { valor: 'etiqueta_caixa', texto: 'Etiqueta da caixa' },
  { valor: 'consulta_stihl', texto: 'Consulta na STIHL' },
  { valor: 'planilha', texto: 'Planilha' },
  { valor: 'foto', texto: 'Foto' },
  { valor: 'manual', texto: 'Conferência manual' },
];

export const nomeDaFonte = (valor: string | null) =>
  FONTES.find((f) => f.valor === valor)?.texto ?? 'Não informada';

export interface Maquina {
  id: string;
  modelo: string;
  serie: string;
  situacao: 'aguardando' | 'em_estoque' | 'saiu';
  unidade: string | null;
  modelo_confirmado: boolean;
}

export interface Movimentacao {
  id: string;
  operacao: Operacao;
  unidade_origem: string | null;
  unidade_destino: string | null;
  nf_numero: string | null;
  nf_chave: string | null;
  data_movimento: string;
  status: Status;
  observacao: string | null;
  modelo_lido: string | null;
  serie_fonte: string | null;
  modelo_fonte: string | null;
  origem_dado: string | null;
  quem: string | null;
  vendedor: string | null;
  troca: boolean;
  descartado_em: string | null;
  serie_maquinas: { serie: string; modelo: string } | null;
}

export const COLUNAS_MAQUINA = 'id, modelo, serie, situacao, unidade, modelo_confirmado';
export const COLUNAS_MOVIMENTACAO =
  'id, operacao, unidade_origem, unidade_destino, nf_numero, nf_chave, data_movimento, status, observacao, ' +
  'modelo_lido, serie_fonte, modelo_fonte, origem_dado, quem, vendedor, troca, descartado_em, serie_maquinas(serie, modelo)';

export function descreverSituacao(m: Pick<Maquina, 'situacao' | 'unidade'>) {
  if (m.situacao === 'em_estoque') return `Em estoque em ${m.unidade}`;
  return m.situacao === 'saiu' ? 'Já saiu do estoque' : 'Ainda sem movimentação aprovada';
}

export const CORES: Record<Status, string> = {
  APROVADO: 'bg-emerald-50 border-emerald-600 text-emerald-900',
  DIVERGÊNCIA: 'bg-red-50 border-red-600 text-red-900',
  'PENDENTE DE DADOS': 'bg-amber-50 border-amber-500 text-amber-900',
};

export const descreverUnidade = (m: { unidade_origem: string | null; unidade_destino: string | null }) =>
  [m.unidade_origem, m.unidade_destino].filter(Boolean).join(' para ');

// Formato combinado para copiar para o Infopoint ou o WhatsApp
export function textoPadrao(r: {
  status: string;
  operacao: string;
  unidade: string;
  nf: string | null;
  modelo: string;
  serie: string;
  observacao: string | null;
}) {
  return [
    `Status: ${r.status}`,
    `Operação: ${r.operacao}`,
    `Unidade: ${r.unidade}`,
    `NF: ${r.nf || 'Não informada'}`,
    `Marca / Modelo: STIHL ${r.modelo}`,
    `Série / Chassi: ${r.serie}`,
    `Observação: ${r.observacao ?? ''}`,
  ].join('\n');
}

// A função do banco explica em português o que falta (código P0001)
export const mensagemDeErro = (erro: { code?: string; message: string }) =>
  erro.code === 'P0001'
    ? erro.message
    : erro.code === '23505' && erro.message.includes('pendente_unica')
      ? 'Esta série já está em Pendências para esta operação. Corrija por lá.'
      : 'Não foi possível salvar. Confira a internet e tente de novo.';

export interface Conferencia {
  resultado:
    | 'COMPATÍVEL'
    | 'NÃO COMPATÍVEL'
    | 'CONFERIR VERSÃO'
    | 'FONTES DIFERENTES'
    | 'IDENTIFICADA'
    | 'NÃO ENCONTRADA';
  serie: string;
  fontes: {
    ordem: number;
    fonte: string;
    modelo: string;
    nf_numero: string | null;
    nf_data: string | null;
  }[];
  situacao: Maquina['situacao'] | null;
  unidade: string | null;
}

// Excel aberto numa tela que lê nota: o lugar dele é o Estoque inicial
export const ehExcel = (arquivo: File) => /\.xls[xmb]?$/i.test(arquivo.name);

export const ehZip = (arquivo: File) => /\.zip$/i.test(arquivo.name);

export async function buscarModelos(): Promise<string[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('equipamentos')
    .select('modelo')
    .ilike('marca', 'stihl%')
    .eq('ativo', true)
    .order('modelo');
  return (data ?? []).map((m) => m.modelo.trim());
}

// Guarda só a série e o modelo de cada máquina; o resto da nota não sai do aparelho
export async function guardarNota(
  nota: Pick<NotaLida, 'numero' | 'chave' | 'data'>,
  maquinas: MaquinaNaNota[]
) {
  if (!supabase) return { novas: 0, erro: 'Sem conexão' };
  const { data, error } = await supabase.rpc('serie_guardar_nota', {
    p_nf: nota.numero,
    p_chave: nota.chave,
    p_data: nota.data || null,
    p_itens: maquinas,
  });
  return { novas: (data as number) ?? 0, erro: error ? mensagemDeErro(error) : '' };
}

export interface Registro {
  serie: string;
  situacao: Maquina['situacao'];
  unidade: string | null;
  serie_movimentacoes: {
    id: string;
    operacao: Operacao;
    status: Status;
    descartado_em: string | null;
  }[];
}

export async function buscarRegistros(series: string[]): Promise<Record<string, Registro>> {
  if (!supabase || !series.length) return {};
  const { data } = await supabase
    .from('serie_maquinas')
    .select('serie, situacao, unidade, serie_movimentacoes(id, operacao, status, descartado_em)')
    .in('serie', series)
    .returns<Registro[]>();
  return Object.fromEntries((data ?? []).map((r) => [r.serie, r]));
}

// Por que esta série não pode ser registrada de novo. Vazio = pode.
export function motivoDeRepetida(r: Registro | undefined, operacao: Operacao, corrigindo?: string) {
  if (!r) return '';
  const entra = operacao === 'Entrada' || operacao === 'Saldo inicial';
  if (entra && r.situacao === 'em_estoque') return `já está em estoque em ${r.unidade}`;
  if (!entra && r.situacao === 'saiu') return 'já saiu do estoque';
  const pendente = r.serie_movimentacoes.some(
    (m) =>
      m.id !== corrigindo &&
      m.operacao === operacao &&
      m.status !== 'APROVADO' &&
      !m.descartado_em
  );
  return pendente ? 'já está em Pendências; corrija por lá' : '';
}

// Máquinas em que a nota traz um número e a plaqueta outro, pelo número da nota
export type Trocas = Record<string, { plaqueta: string; chave: string | null; entrada: boolean }>;

export async function buscarTrocas(series: string[]): Promise<Trocas> {
  if (!supabase || !series.length) return {};
  const { data } = await supabase
    .from('serie_movimentacoes')
    .select('serie_fonte, nf_chave, operacao, serie_maquinas(serie)')
    .eq('troca', true)
    .eq('status', 'APROVADO')
    .in('serie_fonte', series)
    .order('criado_em')
    .returns<
      {
        serie_fonte: string;
        nf_chave: string | null;
        operacao: Operacao;
        serie_maquinas: { serie: string };
      }[]
    >();
  return Object.fromEntries(
    (data ?? []).map((t) => [
      t.serie_fonte,
      { plaqueta: t.serie_maquinas.serie, chave: t.nf_chave, entrada: t.operacao === 'Entrada' },
    ])
  );
}

export const avisoDeRepetidas = (nota: NotaLida) =>
  nota.repetidas.length
    ? `Atenção: a nota repete ${nota.repetidas.length === 1 ? 'a série' : 'as séries'} ${nota.repetidas.join(', ')}. Cada uma entra uma vez só.`
    : '';

export function baixarPlanilha(nome: string, titulo: string, linhas: string[][]) {
  const campo = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const celula = (v: string) => {
    // ="..." faz o Excel mostrar série e chave inteiras, sem arredondar nem tirar zeros
    if (/^\d{5,}$/.test(v)) return campo(`="${v}"`);
    // Texto digitado que começa com = + - @ seria executado como fórmula
    return campo(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  };
  const texto = '\uFEFF' + [titulo, ...linhas.map((l) => l.map(celula).join(';'))].join('\r\n');
  const endereco = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = endereco;
  link.download = nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(endereco), 1000);
}
