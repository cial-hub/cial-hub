export interface Ordem {
  id: string;
  numero: string;
  data_etiqueta: string;
  maquina: string | null;
  modelo: string | null;
  cliente_nome: string | null;
  observacoes: string | null;
  situacao: 'aberta' | 'lancada';
}

export interface Item {
  id: string;
  codigo: string | null;
  // Código na Infopoint quando o item é um serviço (revisão, mão de obra)
  servico_codigo: string | null;
  descricao: string;
  quantidade: number;
  preco_unitario: number | null;
  pecas: {
    marca: string;
    sku_infopoint: string | null;
    estoque_cache: number | null;
    endereco_estoque: string | null;
  } | null;
}

export type DadosDaOrdem = Omit<Ordem, 'id' | 'situacao'>;

export const COLUNAS_ORDEM =
  'id, numero, data_etiqueta, maquina, modelo, cliente_nome, observacoes, situacao';

// Código do Postgres para número de OS que já existe
export const NUMERO_REPETIDO = '23505';

export const CAMPO =
  'mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-base font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';

export const BOTAO =
  'inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold px-4 py-2.5 rounded-lg text-sm transition';

export const BOTAO_CLARO =
  'inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-300 font-semibold px-4 py-2.5 rounded-lg text-sm transition';

// Compara modelos sem ligar para maiúsculas, espaços e hífens: "ms-250" = "MS 250"
export function mesmoTexto(a: string | null, b: string | null) {
  const simples = (t: string | null) => (t ?? '').toUpperCase().replace(/[\s-]/g, '');
  return simples(a) === simples(b);
}

export function descreverMaquina(o: { maquina: string | null; modelo: string | null }) {
  return [o.maquina, o.modelo].filter(Boolean).join(' • ') || 'Máquina não informada';
}

// Único código que o cliente pode ver; o da STIHL fica só para a equipe
export function codigoInterno(item: Item) {
  return item.servico_codigo ?? item.pecas?.sku_infopoint ?? null;
}

// Serviço da Infopoint ou item digitado à mão com esse nome
export function ehMaoDeObra(item: Item) {
  return Boolean(item.servico_codigo) || /m[aã]o de obra|revis[aã]o/i.test(item.descricao);
}

export function valorDoItem(item: Item) {
  // Em centavos, para a soma bater com o que aparece em cada linha
  return Math.round((item.preco_unitario ?? 0) * item.quantidade * 100) / 100;
}

export function totalDosItens(itens: Item[]) {
  return itens.reduce((soma, i) => soma + Math.round(valorDoItem(i) * 100), 0) / 100;
}

export function formatarMoeda(valor: number) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// A data vem como "2026-12-21". Não usar new Date(): o fuso pode mostrar o dia anterior.
export function formatarData(data: string) {
  return data.split('-').reverse().join('/');
}

// Dia no formato do banco (AAAA-MM-DD), que é também como o sv-SE escreve datas
export function diaDeHoje(diasAtras = 0) {
  const dia = new Date();
  dia.setDate(dia.getDate() - diasAtras);
  return dia.toLocaleDateString('sv-SE');
}

// Aceita "1.234,56", "12,5" e "12.5". Devolve null se não for um número.
export function lerNumero(texto: string): number | null {
  const limpo = texto.trim();
  if (!limpo) return null;
  const valor = Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo);
  return Number.isFinite(valor) ? valor : null;
}

// Dentro de aspas no filtro .or() só a aspa e a barra atrapalham; % e _ são curingas
export function limparBusca(texto: string) {
  return texto.replace(/["\\%_]/g, ' ').trim();
}

// Código STIHL digitado sem espaços: "11211605000" vira "1121 160 5000"
export function formatarCodigo(texto: string) {
  const digitos = texto.replace(/[\s.-]/g, '');
  if (!/^\d{5,11}$/.test(digitos)) return texto;
  return [digitos.slice(0, 4), digitos.slice(4, 7), digitos.slice(7)].filter(Boolean).join(' ');
}
