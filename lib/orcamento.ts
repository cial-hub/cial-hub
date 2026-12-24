import { LOJAS } from '@/lib/lojas';

export type Conferencia = 'pendente' | 'tem' | 'parcial' | 'nao_tem';
// O que o cliente vê: o preço de cada peça ou só o total
export type ExibicaoDePreco = 'por_peca' | 'so_total';
// enviado = em negociação com o cliente; vendido = virou pedido; nao_vendido = não fechou
export type StatusOrcamento = 'pendente' | 'enviado' | 'vendido' | 'nao_vendido';

export interface ItemSalvo {
  id: string;
  peca_id: string;
  ordem: number;
  codigo: string;
  nome: string;
  numero_desenho: string | null;
  quantidade: number;
  preco_unitario_cotado: number | null;
  conferencia: Conferencia;
  quantidade_disponivel: number | null;
  pecas?: {
    sku_infopoint: string | null;
    estoque_cache: number | null;
    // Lugar da peça na prateleira da matriz; nulo quando a Infopoint não informa
    endereco_estoque: string | null;
    preco_referencia: number | null;
  } | null;
}

export interface Orcamento {
  id: string;
  numero: number;
  unidade: string;
  origem: 'equipe' | 'cliente';
  equipamento: string | null;
  cliente_nome: string | null;
  cliente_whatsapp: string | null;
  observacoes: string | null;
  // Recado escrito pelo cliente ao solicitar o orçamento
  peca_nao_encontrada: string | null;
  status: StatusOrcamento;
  created_at: string;
  // Quando ficou por enviar: na criação ou na última mudança depois de enviado
  a_enviar_desde: string;
  orcamento_itens: ItemSalvo[];
}

export const WHATSAPP_DA_LOJA = '5561996539692';
export const UNIDADES = LOJAS.map((l) => l.nome);

export function formatarMoeda(valor: number) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatarData(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR');
}

// Quanto a loja consegue entregar; antes da conferência vale a quantidade pedida
export function quantidadeAtendida(item: ItemSalvo) {
  if (item.conferencia === 'nao_tem') return 0;
  if (item.conferencia === 'parcial') return item.quantidade_disponivel ?? 0;
  return item.quantidade;
}

export function totalDoOrcamento(itens: ItemSalvo[]) {
  // Soma em centavos para não acumular erro de arredondamento
  const centavos = itens.reduce(
    (soma, i) => soma + Math.round((i.preco_unitario_cotado ?? 0) * 100) * quantidadeAtendida(i),
    0
  );
  return centavos / 100;
}

// Preço que vale para vender; nulo quando a peça é "Sob consulta".
// R$ 1,00 sem código da Infopoint é valor provisório do cadastro antigo: não conta como preço.
export function precoDoCadastro(
  peca: { sku_infopoint?: string | null; preco_referencia?: number | null } | null | undefined
) {
  const preco = peca?.preco_referencia || null;
  return preco === 1 && !peca?.sku_infopoint ? null : preco;
}

// Preço da Infopoint: o vendedor pode cobrar mais, nunca menos (o banco também recusa)
export function precoMinimo(item: ItemSalvo) {
  return precoDoCadastro(item.pecas);
}

// Peça sob consulta: fica na solicitação de preço, fora da soma, até alguém informar o valor
export function semPreco(item: ItemSalvo) {
  return !item.preco_unitario_cotado && quantidadeAtendida(item) > 0;
}

// As peças que esperam preço não seguram o envio das outras
export function estoqueConferido(itens: ItemSalvo[]) {
  const comPreco = itens.filter((i) => !semPreco(i));
  return comPreco.length > 0 && comPreco.every((i) => i.conferencia !== 'pendente');
}

export const ETAPAS = ['Orçamento', 'Conferência de estoque', 'Negociação', 'Pedido'];

// Posição em ETAPAS da etapa em que o orçamento está
export function etapaDoOrcamento(o: Orcamento) {
  if (o.status === 'vendido') return 3;
  if (o.status === 'enviado') return 2;
  return 1;
}

export function situacaoDoOrcamento(o: Orcamento): { texto: string; cor: string } {
  if (o.status === 'vendido') return { texto: 'Pedido', cor: 'bg-emerald-100 text-emerald-800' };
  if (o.status === 'nao_vendido') return { texto: 'Não fechou', cor: 'bg-slate-200 text-slate-700' };
  if (o.status === 'enviado') return { texto: 'Em negociação', cor: 'bg-sky-100 text-sky-800' };
  if (o.orcamento_itens.length > 0 && o.orcamento_itens.every(semPreco))
    return { texto: 'Aguardando preço', cor: 'bg-amber-100 text-amber-900' };
  return estoqueConferido(o.orcamento_itens)
    ? { texto: 'Pronto para enviar', cor: 'bg-orange-100 text-orange-800' }
    : { texto: 'Conferir estoque', cor: 'bg-indigo-100 text-indigo-800' };
}

// Dias para enviar o orçamento ao cliente, sem contar o domingo
const PRAZO_DE_ENVIO = 1;

function ultimoDiaParaEnviar(desde: string) {
  const dia = new Date(desde);
  dia.setHours(0, 0, 0, 0);
  for (let restam = PRAZO_DE_ENVIO; restam > 0; ) {
    dia.setDate(dia.getDate() + 1);
    if (dia.getDay() !== 0) restam--;
  }
  return dia;
}

export interface AvisoDeEnvio {
  nivel: 'vencendo' | 'vencido';
  texto: string;
  cor: string;
}

// Só avisa enquanto o orçamento espera ser enviado: amarelo no último dia, vermelho depois
export function avisoDeEnvio(o: Orcamento, agora: Date): AvisoDeEnvio | null {
  if (o.status !== 'pendente') return null;
  const ultimoDia = ultimoDiaParaEnviar(o.a_enviar_desde);
  const hoje = new Date(agora);
  hoje.setHours(0, 0, 0, 0);
  if (hoje < ultimoDia) return null;
  const data = ultimoDia.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (hoje > ultimoDia)
    return { nivel: 'vencido', texto: `Envio vencido em ${data}`, cor: 'bg-red-600 text-white' };
  return {
    nivel: 'vencendo',
    texto: `Quase vencendo: enviar até ${data}`,
    cor: 'bg-yellow-300 text-slate-900',
  };
}

// Aceita "61 99999-9999" ou "+55 61 99999-9999". Devolve null se não parecer um telefone.
export function numeroWhatsApp(texto: string | null) {
  const digitos = (texto ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) return digitos;
  return null;
}

// Aceita "1.234,56", "1234,56" e "12.5". Devolve undefined se não for um valor válido.
export function lerPreco(texto: string): number | null | undefined {
  let limpo = texto.replace(/[R$\s]/g, '');
  if (!limpo) return null;
  if (limpo.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return undefined;
  return Number(limpo) || null;
}

export function textoDoOrcamento(o: Orcamento, exibicao: ExibicaoDePreco) {
  // O cliente recebe só o código interno, nunca o do fabricante
  const descrever = (i: ItemSalvo) =>
    `${i.pecas?.sku_infopoint ? `Cód. ${i.pecas.sku_infopoint} - ` : ''}${i.nome}`;
  const sobConsulta = o.orcamento_itens.filter(semPreco);
  const linhas = o.orcamento_itens.filter((i) => !semPreco(i)).map((i, idx) => {
    const qtd = quantidadeAtendida(i);
    const inicio = `${idx + 1}. ${descrever(i)}`;
    if (qtd === 0) return `${inicio}\n   Indisponível no momento`;
    const quantos = qtd < i.quantidade ? `${qtd} de ${i.quantidade} un. disponíveis` : `${qtd} un.`;
    if (exibicao === 'so_total') return `${inicio}\n   ${quantos}`;
    const preco = i.preco_unitario_cotado ?? 0;
    return `${inicio}\n   ${quantos} x ${formatarMoeda(preco)} = ${formatarMoeda(preco * qtd)}`;
  });
  const total = totalDoOrcamento(o.orcamento_itens);
  return [
    `Olá${o.cliente_nome ? `, ${o.cliente_nome}` : ''}! Segue o orçamento nº ${o.numero} da CIAL ${o.unidade}${
      o.equipamento ? ` para ${o.equipamento}` : ''
    }:`,
    linhas.join('\n'),
    `*Total: ${formatarMoeda(total)}*`,
    ...(sobConsulta.length > 0
      ? [
          [
            'Sob consulta (fora do total, vamos confirmar o preço):',
            ...sobConsulta.map((i) => `- ${descrever(i)}: ${quantidadeAtendida(i)} un.`),
          ].join('\n'),
        ]
      : []),
    ...(o.observacoes ? [o.observacoes] : []),
  ].join('\n\n');
}

// Lista para pedir preço a quem vende a peça. Uso interno: traz o código do fabricante.
export function textoDaSolicitacaoDePreco(itens: ItemSalvo[]) {
  const porPeca = new Map<string, { nome: string; codigo: string; quantidade: number }>();
  for (const i of itens) {
    const atual = porPeca.get(i.peca_id);
    if (atual) atual.quantidade += quantidadeAtendida(i);
    else porPeca.set(i.peca_id, { nome: i.nome, codigo: i.codigo, quantidade: quantidadeAtendida(i) });
  }
  return [
    'Solicitação de preço - CIAL',
    ...Array.from(porPeca.values(), (p) => `${p.codigo} - ${p.nome}: ${p.quantidade} un.`),
  ].join('\n');
}
