// Lê o XML da NF-e no próprio aparelho; o arquivo não é enviado a lugar nenhum.
export interface ItemDaNota {
  numero: string;
  descricao: string;
  texto: string;
  series: string[];
}

export interface NotaLida {
  numero: string;
  chave: string;
  data: string;
  itens: ItemDaNota[];
  complemento: string;
}

// O Infopoint escreve a série como lote: "Lote: 300000001, Qtde: 1,000"
function seriesDoItem(detalhe: string) {
  const achadas = Array.from(detalhe.matchAll(/\blote:\s*([a-z0-9]+)/gi)).map((a) => a[1]);
  return Array.from(new Set(achadas));
}

export function lerNota(xml: string): NotaLida | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const inf = doc.getElementsByTagName('infNFe')[0];
  if (!inf) return null;
  const texto = (pai: Element, nome: string) =>
    pai.getElementsByTagName(nome)[0]?.textContent?.trim() ?? '';
  return {
    numero: texto(inf, 'nNF'),
    chave: (inf.getAttribute('Id') ?? '').replace(/\D/g, ''),
    data: (texto(inf, 'dhEmi') || texto(inf, 'dEmi')).slice(0, 10),
    itens: Array.from(inf.getElementsByTagName('det')).map((d) => {
      const descricao = texto(d, 'xProd');
      const detalhe = [
        texto(d, 'infAdProd'),
        ...Array.from(d.getElementsByTagName('nLote')).map((n) => `Lote: ${n.textContent ?? ''}`),
      ].join(' ');
      return {
        numero: d.getAttribute('nItem') ?? '',
        descricao,
        texto: `${descricao} ${detalhe}`,
        series: seriesDoItem(detalhe),
      };
    }),
    complemento: texto(inf, 'infCpl'),
  };
}

// "MOTOSSERRA MS170 35CM" encontra "MS 170". O maior nome vem primeiro: RM 253T antes de RM 253.
export function acharModelo(texto: string, modelos: string[]) {
  return [...modelos]
    .sort((a, b) => b.length - a.length)
    .find((modelo) => {
      const partes = modelo.toUpperCase().match(/[A-Z]+|[\d.]+/g) ?? [];
      const padrao = partes.map((p) => p.replace(/\./g, '\\.')).join('[\\s-]*');
      return new RegExp(`(^|[^A-Z0-9])${padrao}(?![A-Z0-9])`).test(texto.toUpperCase());
    });
}

// A série precisa aparecer inteira: "123456789" não vale dentro de "91234567890"
export function temSerie(texto: string, serie: string) {
  const limpa = serie.replace(/\s/g, '').toUpperCase();
  if (limpa.length < 5) return false;
  const padrao = limpa
    .split('')
    .map((c) => c.replace(/[^A-Z0-9]/g, '\\$&'))
    .join('\\s?');
  return new RegExp(`(^|[^A-Z0-9])${padrao}(?![A-Z0-9])`).test(texto.toUpperCase());
}
