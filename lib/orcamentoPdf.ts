import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ExibicaoDePreco,
  Orcamento,
  formatarData,
  formatarMoeda,
  quantidadeAtendida,
  semPreco,
  totalDoOrcamento,
} from '@/lib/orcamento';

const LARANJA: [number, number, number] = [234, 88, 12];
const MARGEM = 14;

export function nomeDoPdf(o: Orcamento) {
  return `orcamento-cial-${o.numero}.pdf`;
}

export function gerarPdf(o: Orcamento, exibicao: ExibicaoDePreco) {
  const soTotal = exibicao === 'so_total';
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();

  doc.setFillColor(...LARANJA);
  doc.rect(0, 0, largura, 26, 'F');
  doc.setTextColor(255);
  doc.setFont('helvetica', 'bold').setFontSize(20);
  doc.text('CIAL', MARGEM, 13);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(`Unidade ${o.unidade}`, MARGEM, 20);
  doc.setFont('helvetica', 'bold').setFontSize(14);
  doc.text(`Orçamento nº ${o.numero}`, largura - MARGEM, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(formatarData(new Date().toISOString()), largura - MARGEM, 20, { align: 'right' });

  doc.setTextColor(30).setFontSize(11);
  let y = 36;
  const dados = [
    ['Cliente', o.cliente_nome],
    ['WhatsApp', o.cliente_whatsapp],
    ['Máquina', o.equipamento],
  ].filter((d): d is [string, string] => Boolean(d[1]));
  for (const [rotulo, valor] of dados) {
    doc.setFont('helvetica', 'bold').text(`${rotulo}:`, MARGEM, y);
    const linhas = doc.setFont('helvetica', 'normal').splitTextToSize(valor, largura - MARGEM * 2 - 24);
    doc.text(linhas, MARGEM + 24, y);
    y += 6 * linhas.length;
  }

  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [['Código', 'Descrição', 'Qtd.', ...(soTotal ? [] : ['Unitário', 'Subtotal'])]],
    body: o.orcamento_itens.map((i) => {
      // O cliente recebe só o código interno, nunca o do fabricante
      const interno = i.pecas?.sku_infopoint ?? '-';
      const qtd = quantidadeAtendida(i);
      const nome =
        qtd > 0 && qtd < i.quantidade
          ? `${i.nome}\n(pedido: ${i.quantidade}, disponível: ${qtd})`
          : i.nome;
      if (soTotal) {
        const nota =
          qtd === 0 ? '\nIndisponível no momento' : semPreco(i) ? '\nValor a confirmar' : '';
        return [interno, nome + nota, String(qtd)];
      }
      if (qtd === 0) return [interno, i.nome, '0', { content: 'Indisponível no momento', colSpan: 2 }];
      const preco = i.preco_unitario_cotado;
      return [
        interno,
        nome,
        String(qtd),
        preco ? formatarMoeda(preco) : 'A confirmar',
        preco ? formatarMoeda(preco * qtd) : 'A confirmar',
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

  // Total e observações vão juntos; se não couberem, passam para outra página
  const observacoes = o.observacoes
    ? doc.setFontSize(10).splitTextToSize(`Observações: ${o.observacoes}`, largura - MARGEM * 2)
    : [];
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  if (y + 14 + observacoes.length * 5 > altura - 18) {
    doc.addPage();
    y = 20;
  }
  doc.setTextColor(30).setFont('helvetica', 'bold').setFontSize(14);
  doc.text(`Total: ${formatarMoeda(totalDoOrcamento(o.orcamento_itens))}`, largura - MARGEM, y, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  if (o.orcamento_itens.some(semPreco)) {
    y += 6;
    doc.text('Não inclui os itens com valor a confirmar.', largura - MARGEM, y, { align: 'right' });
  }
  if (observacoes.length) doc.text(observacoes, MARGEM, y + 10);

  const paginas = doc.getNumberOfPages();
  doc.setFontSize(8.5).setTextColor(100);
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.text('CIAL: Taguatinga, Planaltina, Núcleo Bandeirante e Distribuidora', MARGEM, altura - 9);
    doc.text(`Página ${p} de ${paginas}`, largura - MARGEM, altura - 9, { align: 'right' });
  }
  return doc;
}
