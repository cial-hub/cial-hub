// Pedidos de peças das lojas para a Matriz, separados de orçamentos e OS. A separação entre Matriz e compra é feita no banco
// (supabase/13 e 14); aqui só se mostra o resultado.

export type Destino = 'matriz' | 'dividir' | 'comprar' | 'contar' | 'conferir' | 'resolvido';

export type Finalidade = 'estoque' | 'encomenda';
export const FINALIDADES: Record<Finalidade, string> = {
  estoque: 'Repor estoque',
  encomenda: 'Encomenda',
};

export interface ItemPedido {
  item_id: string;
  numero: number;
  loja: string;
  canal: 'catalogo' | 'whatsapp' | 'link';
  quem_pediu: string;
  observacao: string | null;
  criado_em: string;
  codigo: string;
  codigo_infopoint: string | null;
  nome: string | null;
  endereco: string | null;
  quantidade: number;
  separada: number;
  comprada: number;
  cancelado: boolean;
  da_matriz: number;
  comprar: number;
  destino: Destino;
  disponivel: number | null;
  saldo_lido_em: string | null;
  repetido: boolean;
  finalidade: Finalidade;
  maquina: string | null;
  numero_desenho: string | null;
  // Onde a peça está no desenho, em % da imagem
  desenho_url: string | null;
  desenho_x: number | null;
  desenho_y: number | null;
}

export interface Compra {
  codigo: string;
  nome: string | null;
  codigo_infopoint: string | null;
  total: number;
  itens: ItemPedido[];
}

// Uma linha por peça, somando as filiais: é o que vai para o fornecedor
export function listaDeCompra(itens: ItemPedido[]): Compra[] {
  const compras = new Map<string, Compra>();
  for (const i of itens) {
    if (i.comprar === 0) continue;
    const { codigo, nome, codigo_infopoint } = i;
    const compra = compras.get(codigo) ?? { codigo, nome, codigo_infopoint, total: 0, itens: [] };
    compra.total += i.comprar;
    compra.itens.push(i);
    compras.set(codigo, compra);
  }
  return Array.from(compras.values()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR'));
}

// Todo código da STIHL no catálogo é assim: 1148 030 2010, Z000 001 K106. Nenhum da Branco é.
const CODIGO_STIHL = /^[A-Z0-9]{4} \d{3} [A-Z0-9]{4}$/;

export interface LinhaDaFabrica {
  codigo: string;
  stihl: boolean;
  quantidade: number;
  alvos: { id: string; quantidade: number }[];
}

// Uma linha por código original. O que não bateu com o cadastro (sem nome) nunca vai para a fábrica.
export function linhasDaFabrica(itens: ItemPedido[], comConferir: boolean): LinhaDaFabrica[] {
  const linhas = new Map<string, LinhaDaFabrica>();
  for (const i of itens) {
    const aConferir = i.destino === 'contar' || i.destino === 'conferir';
    const quantidade =
      aConferir && comConferir && i.nome ? i.quantidade - i.separada - i.comprada : i.comprar;
    if (quantidade === 0) continue;
    const { codigo } = i;
    const stihl = CODIGO_STIHL.test(codigo);
    const linha = linhas.get(codigo) ?? { codigo, stihl, quantidade: 0, alvos: [] };
    linha.quantidade += quantidade;
    linha.alvos.push({ id: i.item_id, quantidade });
    linhas.set(codigo, linha);
  }
  return Array.from(linhas.values()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR'));
}

// Formato provisório: falta um arquivo de exemplo aceito pela STIHL. Para ajustar, mude só aqui.
export function textoDaFabrica(linhas: LinhaDaFabrica[]) {
  return linhas.map((l) => `${l.codigo};${l.quantidade}\r\n`).join('');
}

export function situacaoParaFilial(i: ItemPedido) {
  const partes = [];
  if (i.separada > 0) partes.push(`${i.separada} separada(s) na Matriz`);
  if (i.comprada > 0) partes.push(`${i.comprada} pedida(s) ao fornecedor`);
  if (i.cancelado) partes.push('cancelado');
  if (i.da_matriz > 0) partes.push(`${i.da_matriz} a separar na Matriz`);
  if (i.comprar > 0) partes.push(`${i.comprar} a comprar`);
  if (i.destino === 'contar') partes.push('Matriz vai contar o estoque');
  if (i.destino === 'conferir') partes.push('Matriz vai conferir o código');
  return partes.join(' • ');
}

// Uma peça por linha: "1129 121 4800 = 5". O igual evita confundir o código com a quantidade.
export function lerLinhasDoWhatsApp(texto: string) {
  const itens: { codigo: string; quantidade: number }[] = [];
  const erros: string[] = [];
  for (const linha of texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const partes = /^(.+?)\s*=\s*(\d{1,3})$/.exec(linha);
    if (partes && Number(partes[2]) > 0)
      itens.push({ codigo: partes[1], quantidade: Number(partes[2]) });
    else erros.push(linha);
  }
  return { itens, erros };
}
