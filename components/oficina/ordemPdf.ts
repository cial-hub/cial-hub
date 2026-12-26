import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LARANJA, MARGEM, cabecalho, fimDaTabela, rodape } from '@/lib/orcamentoPdf';
import type { ExibicaoDePreco } from '@/lib/orcamento';
import {
  Item,
  Ordem,
  codigoInterno,
  descreverMaquina,
  formatarData,
  formatarMoeda,
  totalDosItens,
  valorDoItem,
} from './comum';

export const nomeDoPdf = (ordem: Ordem) => `os-cial-${ordem.numero}.pdf`;

// Folha para imprimir ou mandar ao cliente. Leva só o código interno, nunca o da STIHL.
export function gerarPdfDaOrdem(
  ordem: Ordem,
  itens: Item[],
  unidade: string,
  exibicao: ExibicaoDePreco
) {
  const soTotal = exibicao === 'so_total';
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  let y = cabecalho(doc, { unidade }, `Ordem de serviço nº ${ordem.numero}`, [
    ['Cliente', ordem.cliente_nome],
    ['Máquina', descreverMaquina(ordem)],
    ['Entrada', formatarData(ordem.data_etiqueta)],
    ['Defeito', ordem.observacoes],
  ]);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [['Código', 'Peça ou serviço', 'Qtd.', ...(soTotal ? [] : ['Unitário', 'Subtotal'])]],
    body: itens.map((i) => {
      const semPreco = i.preco_unitario === null;
      const quantidade = i.quantidade.toLocaleString('pt-BR');
      const inicio = [codigoInterno(i) ?? '-', i.descricao, quantidade];
      if (soTotal) {
        if (semPreco) inicio[1] += '\nValor a confirmar';
        return inicio;
      }
      return [
        ...inicio,
        semPreco ? 'A confirmar' : formatarMoeda(i.preco_unitario ?? 0),
        semPreco ? 'A confirmar' : formatarMoeda(valorDoItem(i)),
      ];
    }),
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2.4, textColor: 30 },
    headStyles: { fillColor: LARANJA, textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 22 },
      2: { cellWidth: 14, halign: 'right' },
      3: { cellWidth: 28, halign: 'right' },
      4: { cellWidth: 30, halign: 'right' },
    },
    didParseCell: ({ section, column, cell }) => {
      if (section === 'head' && column.index >= 2) cell.styles.halign = 'right';
    },
  });

  y = fimDaTabela(doc) + 10;
  if (y + 8 > altura - 18) {
    doc.addPage();
    y = 20;
  }
  doc.setTextColor(30).setFont('helvetica', 'bold').setFontSize(14);
  doc.text(`Total: ${formatarMoeda(totalDosItens(itens))}`, largura - MARGEM, y, { align: 'right' });
  if (itens.some((i) => i.preco_unitario === null)) {
    doc.setFont('helvetica', 'normal').setFontSize(10);
    doc.text('Não inclui os itens com valor a confirmar.', largura - MARGEM, y + 6, {
      align: 'right',
    });
  }

  rodape(doc, 'CIAL: Taguatinga, Planaltina, Núcleo Bandeirante e Distribuidora');
  return doc;
}

export function textoDaOrdem(
  ordem: Ordem,
  itens: Item[],
  unidade: string,
  exibicao: ExibicaoDePreco
) {
  const linhas = itens.map((i, indice) => {
    const interno = codigoInterno(i);
    const inicio = `${indice + 1}. ${interno ? `Cód. ${interno} - ` : ''}${i.descricao}`;
    const quantos = `${i.quantidade.toLocaleString('pt-BR')} un.`;
    if (i.preco_unitario === null) return `${inicio}\n   ${quantos} (valor a confirmar)`;
    if (exibicao === 'so_total') return `${inicio}\n   ${quantos}`;
    return `${inicio}\n   ${quantos} x ${formatarMoeda(i.preco_unitario)} = ${formatarMoeda(valorDoItem(i))}`;
  });
  const maquina = ordem.maquina || ordem.modelo ? ` (${descreverMaquina(ordem)})` : '';
  const falta = itens.some((i) => i.preco_unitario === null);
  return [
    `Olá${ordem.cliente_nome ? `, ${ordem.cliente_nome}` : ''}! Segue o orçamento da ordem de serviço nº ${ordem.numero}${maquina}, da CIAL ${unidade}:`,
    linhas.join('\n'),
    `*Total: ${formatarMoeda(totalDosItens(itens))}*${falta ? ' (sem os itens com valor a confirmar)' : ''}`,
  ].join('\n\n');
}
