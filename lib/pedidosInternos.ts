// Pedidos de peças das lojas para a Matriz, separados de orçamentos e OS. A separação entre Matriz e compra é feita no banco
// (supabase/13 e 14); aqui só se mostra o resultado.

export type Destino =
  'matriz' | 'dividir' | 'comprar' | 'contar' | 'conferir' | 'na_compra' | 'resolvido';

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

// Uma mudança feita depois de o pedido ser enviado: 0 antes é peça incluída, 0 depois é tirada
export interface Alteracao {
  nome: string;
  antes: number;
  depois: number;
  quem: string | null;
  criado_em: string;
}

export interface Cabecalho {
  id: string;
  numero: number;
  alteracoes: Alteracao[];
}

export interface PedidoDaLoja {
  numero: number;
  // Todos os itens têm a mesma loja, data e pessoa: a primeira linha serve de cabeçalho
  itens: ItemPedido[];
  aberto: boolean;
}

// O painel vem com uma linha por peça; aqui volta a ser um grupo por pedido, na mesma ordem
export function agruparPorPedido(itens: ItemPedido[]): PedidoDaLoja[] {
  const pedidos = new Map<number, ItemPedido[]>();
  for (const i of itens) pedidos.set(i.numero, [...(pedidos.get(i.numero) ?? []), i]);
  return Array.from(pedidos, ([numero, doPedido]) => ({
    numero,
    itens: doPedido,
    aberto: doPedido.some((i) => i.destino !== 'resolvido'),
  }));
}

// O que já foi todo para um pedido formalizado sai dos solicitados e fica só no relatório
export const jaFormalizada = (i: ItemPedido) =>
  i.destino === 'resolvido' && i.comprada > 0 && i.separada === 0;

export const podeAlterar = (i: { separada: number; comprada: number; cancelado: boolean }) =>
  i.separada + i.comprada === 0 && !i.cancelado;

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

// O que falta pedir, de pedido_da_fabrica(): só administrador e gerente recebem
export interface ItemDaFabrica {
  item_id: string;
  codigo: string;
  quantidade: number;
  a_conferir: boolean;
  finalidade: Finalidade;
}

export interface LinhaDaFabrica {
  codigo: string;
  stihl: boolean;
  quantidade: number;
  alvos: { id: string; quantidade: number }[];
}

// Uma linha por código original, somando as lojas
export function linhasDaFabrica(
  itens: Pick<ItemDaFabrica, 'item_id' | 'codigo' | 'quantidade'>[]
): LinhaDaFabrica[] {
  const linhas = new Map<string, LinhaDaFabrica>();
  for (const { item_id, codigo, quantidade } of itens) {
    const stihl = CODIGO_STIHL.test(codigo);
    const linha = linhas.get(codigo) ?? { codigo, stihl, quantidade: 0, alvos: [] };
    linha.quantidade += quantidade;
    linha.alvos.push({ id: item_id, quantidade });
    linhas.set(codigo, linha);
  }
  return Array.from(linhas.values()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR'));
}

// A STIHL só aceita os códigos dela: o .txt sai separado das outras marcas
export const FABRICAS = [
  { nome: 'STIHL', arquivo: 'stihl', stihl: true },
  { nome: 'Outras marcas', arquivo: 'outras-marcas', stihl: false },
];

// Formato provisório: falta um arquivo de exemplo aceito pela STIHL. Para ajustar, mude só aqui.
export function textoDaFabrica(linhas: LinhaDaFabrica[]) {
  return linhas.map((l) => `${l.codigo};${l.quantidade}\r\n`).join('');
}

// Peça de um orçamento que a loja não tem e ninguém pediu ainda, de pecas_do_orcamento()
export interface PecaDoOrcamento {
  id: string;
  orcamento_id: string;
  orcamento: number;
  cliente: string | null;
  equipamento: string | null;
  criado_em: string;
  codigo: string;
  codigo_infopoint: string | null;
  nome: string;
  numero_desenho: string | null;
  falta: number;
  // Falso quando a peça tem preço, mas não estava na prateleira
  sob_consulta: boolean;
  dispensada: boolean;
  // Pedido da mesma loja que já espera esta peça
  pedido_aberto: number | null;
  pode_somar: boolean;
}

export interface ItemFormalizado {
  item_id: string;
  codigo: string;
  codigo_infopoint: string | null;
  nome: string;
  quantidade: number;
  pedido: number;
  loja: string;
  quem_pediu: string;
  observacao: string | null;
}

export interface Formalizado {
  numero: number;
  quem: string;
  criado_em: string;
  itens: ItemFormalizado[];
}

// Uma linha por código, com o que cada loja pediu
export function linhasDoRelatorio(itens: ItemFormalizado[]) {
  const linhas = new Map<string, { peca: ItemFormalizado; total: number; pedidos: string[] }>();
  for (const i of itens) {
    const linha = linhas.get(i.codigo) ?? { peca: i, total: 0, pedidos: [] };
    linha.total += i.quantidade;
    linha.pedidos.push(
      [`${i.loja}: ${i.quantidade} un.`, `pedido nº ${i.pedido}`, i.quem_pediu, i.observacao]
        .filter(Boolean)
        .join(' • ')
    );
    linhas.set(i.codigo, linha);
  }
  return Array.from(linhas.values());
}

export function situacaoParaFilial(i: ItemPedido) {
  const partes = [];
  if (i.separada > 0) partes.push(`${i.separada} separada(s) na Matriz`);
  if (i.comprada > 0) partes.push(`${i.comprada} pedida(s) ao fornecedor`);
  if (i.cancelado) partes.push('cancelado');
  if (i.da_matriz > 0) partes.push(`${i.da_matriz} a separar na Matriz`);
  if (i.comprar > 0)
    partes.push(`${i.comprar} ${i.destino === 'na_compra' ? 'na lista de compra' : 'a comprar'}`);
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
