import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_PNG, LOGO_PROPORCAO } from '@/lib/logoPdf';
import {
  ExibicaoDePreco,
  Orcamento,
  formatarData,
  formatarMoeda,
  quantidadeAtendida,
  semPreco,
  totalDoOrcamento,
} from '@/lib/orcamento';

export const LARANJA: [number, number, number] = [234, 88, 12];
export const MARGEM = 14;

export function nomeDoPdf(o: Orcamento) {
  return `orcamento-cial-${o.numero}.pdf`;
}

export function cabecalho(
  doc: jsPDF,
  o: Pick<Orcamento, 'unidade'>,
  titulo: string,
  dados: [string, string | null][]
) {
  const largura = doc.internal.pageSize.getWidth();
  doc.setFillColor(...LARANJA);
  doc.rect(0, 0, largura, 26, 'F');
  // Placa branca: as letras pretas e verdes da logo somem no laranja
  const alturaLogo = 17;
  const larguraLogo = alturaLogo * LOGO_PROPORCAO;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(MARGEM, 3, larguraLogo + 5, 20, 1.5, 1.5, 'F');
  doc.addImage(LOGO_PNG, 'PNG', MARGEM + 2.5, 4.5, larguraLogo, alturaLogo, undefined, 'FAST');
  doc.setTextColor(255);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(`Unidade ${o.unidade}`, MARGEM + larguraLogo + 9, 20);
  doc.setFont('helvetica', 'bold').setFontSize(14);
  doc.text(titulo, largura - MARGEM, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(formatarData(new Date().toISOString()), largura - MARGEM, 20, { align: 'right' });

  doc.setTextColor(30).setFontSize(11);
  let y = 36;
  for (const [rotulo, valor] of dados) {
    if (!valor) continue;
    doc.setFont('helvetica', 'bold').text(`${rotulo}:`, MARGEM, y);
    const linhas = doc.setFont('helvetica', 'normal').splitTextToSize(valor, largura - MARGEM * 2 - 24);
    doc.text(linhas, MARGEM + 24, y);
    y += 6 * linhas.length;
  }
  return y;
}

export function rodape(doc: jsPDF, texto: string) {
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const paginas = doc.getNumberOfPages();
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100);
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.text(texto, MARGEM, altura - 9);
    doc.text(`Página ${p} de ${paginas}`, largura - MARGEM, altura - 9, { align: 'right' });
  }
}

export function fimDaTabela(doc: jsPDF) {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

export function gerarPdf(o: Orcamento, exibicao: ExibicaoDePreco) {
  const soTotal = exibicao === 'so_total';
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  let y = cabecalho(doc, o, `Orçamento nº ${o.numero}`, [
    ['Cliente', o.cliente_nome],
    ['WhatsApp', o.cliente_whatsapp],
    ['Máquina', o.equipamento],
  ]);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [['Código', 'Descrição', 'Qtd.', ...(soTotal ? [] : ['Unitário', 'Subtotal'])]],
    body: o.orcamento_itens.filter((i) => !semPreco(i)).map((i) => {
      // O cliente recebe só o código interno, nunca o do fabricante
      const interno = i.pecas?.sku_infopoint ?? '-';
      const qtd = quantidadeAtendida(i);
      const nome =
        qtd > 0 && qtd < i.quantidade
          ? `${i.nome}\n(solicitado: ${i.quantidade}, disponível: ${qtd})`
          : i.nome;
      if (soTotal) {
        const nota = qtd === 0 ? '\nIndisponível no momento' : '';
        return [interno, nome + nota, String(qtd)];
      }
      if (qtd === 0) return [interno, i.nome, '0', { content: 'Indisponível no momento', colSpan: 2 }];
      const preco = i.preco_unitario_cotado ?? 0;
      return [
        interno,
        nome,
        String(qtd),
        formatarMoeda(preco),
        formatarMoeda(preco * qtd),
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
  y = fimDaTabela(doc) + 10;
  if (y + 14 + observacoes.length * 5 > altura - 18) {
    doc.addPage();
    y = 20;
  }
  doc.setTextColor(30).setFont('helvetica', 'bold').setFontSize(14);
  doc.text(`Total: ${formatarMoeda(totalDoOrcamento(o.orcamento_itens))}`, largura - MARGEM, y, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  if (observacoes.length) {
    doc.text(observacoes, MARGEM, y + 10);
    y += 10 + (observacoes.length - 1) * 5;
  }

  const sobConsulta = o.orcamento_itens.filter(semPreco);
  if (sobConsulta.length > 0) {
    // Título, cabeçalho e a primeira peça ficam na mesma página
    if (y + 40 > altura - 18) {
      doc.addPage();
      y = 8;
    }
    doc.setFont('helvetica', 'bold').setFontSize(11);
    doc.text('Peças sob consulta (fora do total, vamos confirmar o preço)', MARGEM, y + 12);
    autoTable(doc, {
      startY: y + 15,
      margin: { left: MARGEM, right: MARGEM, bottom: 18 },
      head: [['Código', 'Descrição', 'Qtd.']],
      body: sobConsulta.map((i) => [
        i.pecas?.sku_infopoint ?? '-',
        i.nome,
        String(quantidadeAtendida(i)),
      ]),
      styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2.4, textColor: 30 },
      headStyles: { fillColor: [71, 85, 105], textColor: 255 },
      columnStyles: { 0: { cellWidth: 22 }, 2: { cellWidth: 14, halign: 'right' } },
      didParseCell: ({ section, column, cell }) => {
        if (section === 'head' && column.index === 2) cell.styles.halign = 'right';
      },
    });
  }

  rodape(doc, 'CIAL: Taguatinga, Planaltina, Núcleo Bandeirante e Distribuidora');
  return doc;
}

// Folha interna para levar à prateleira antes da proposta. Traz o código do fabricante e o
// estoque do sistema, por isso não deve ir para o cliente. Não mostra preço.
export function gerarFolhaDeConferencia(o: Orcamento) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  let y = cabecalho(doc, o, `Conferência física - nº ${o.numero}`, [
    ['Cliente', o.cliente_nome],
    ['Máquina', o.equipamento],
    ['Recado', o.peca_nao_encontrada],
  ]);

  // Na ordem das prateleiras, para a pessoa não ir e voltar; sem endereço, no fim
  const itens = [...o.orcamento_itens].sort((a, b) => {
    const x = a.pecas?.endereco_estoque;
    const z = b.pecas?.endereco_estoque;
    if (!x || !z) return x ? -1 : z ? 1 : 0;
    return x.localeCompare(z, 'pt-BR', { numeric: true });
  });

  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [['Endereço*', 'Interno', 'Fabricante', 'Peça', 'Nº des.', 'Sistema*', 'Qtd.', 'Tem', 'Observação']],
    body: itens.map((i) => [
      i.pecas?.endereco_estoque ?? '-',
      i.pecas?.sku_infopoint ?? '-',
      i.codigo,
      i.nome,
      i.numero_desenho ?? '-',
      i.pecas?.sku_infopoint ? String(i.pecas.estoque_cache ?? 0) : '-',
      String(i.quantidade),
      '',
      '',
    ]),
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, textColor: 30, minCellHeight: 11, valign: 'middle', lineColor: 150 },
    headStyles: { fillColor: LARANJA, textColor: 255 },
    columnStyles: {
      0: { cellWidth: 26, fontStyle: 'bold' },
      1: { cellWidth: 15 },
      2: { cellWidth: 27 },
      4: { cellWidth: 14, halign: 'center' },
      5: { cellWidth: 17, halign: 'center' },
      6: { cellWidth: 15, halign: 'center', fontStyle: 'bold', fontSize: 11 },
      7: { cellWidth: 13 },
      8: { cellWidth: 23 },
    },
  });

  y = fimDaTabela(doc) + 6;
  if (y + 24 > altura - 18) {
    doc.addPage();
    y = 20;
  }
  doc.setTextColor(80).setFont('helvetica', 'normal').setFontSize(9);
  doc.text('* Endereço e estoque da matriz na Infopoint, só como referência. Escreva em "Tem" o que está na prateleira.', MARGEM, y);
  doc.setTextColor(30).setFontSize(11);
  doc.text('Conferido por: ______________________________', MARGEM, y + 16);
  doc.text('Data: ____/____/______', largura - MARGEM, y + 16, { align: 'right' });

  rodape(doc, 'Uso interno. Não enviar ao cliente.');
  return doc;
}
