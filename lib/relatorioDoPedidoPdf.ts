import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { cabecalho, LARANJA, MARGEM, rodape } from '@/lib/orcamentoPdf';
import { Formalizado, linhasDoRelatorio } from '@/lib/pedidosInternos';

// Todas as peças do pedido em um arquivo só. Uso interno: traz o código do fabricante.
export function gerarRelatorio(f: Formalizado) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const linhas = linhasDoRelatorio(f.itens);
  const y = cabecalho(doc, { unidade: 'Taguatinga' }, `Pedido formalizado nº ${f.numero}`, [
    ['Data', new Date(f.criado_em).toLocaleDateString('pt-BR')],
    ['Feito por', f.quem],
    ['Total', `${linhas.length} código(s), ${linhas.reduce((s, l) => s + l.total, 0)} un.`],
  ]);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [['Fabricante', 'Interno', 'Peça', 'Qtd.', 'Quem pediu']],
    body: linhas.map(({ peca, total, pedidos }) => [
      peca.codigo,
      peca.codigo_infopoint ?? '-',
      peca.nome,
      String(total),
      pedidos.join('\n'),
    ]),
    rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, textColor: 30 },
    headStyles: { fillColor: LARANJA, textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 28, fontStyle: 'bold' },
      1: { cellWidth: 16 },
      3: { cellWidth: 13, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 68 },
    },
  });
  rodape(doc, 'Uso interno. Não enviar ao cliente.');
  return doc;
}
