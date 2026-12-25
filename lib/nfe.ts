// Lê o XML da NF-e no próprio aparelho; o arquivo não é enviado a lugar nenhum.
export interface ItemDaNota {
  numero: string;
  descricao: string;
  texto: string;
  series: string[];
}

export interface MaquinaNaNota {
  serie: string;
  modelo: string;
}

export interface NotaLida {
  emitente: string;
  destinatario: string;
  // Notas da STIHL: séries por modelo nas informações complementares
  numeradas: MaquinaNaNota[];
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

// A STIHL escreve "4147 012 2307*FS 161*300000001 300000002 4147 012 2309*FS 221*..."
// O código seguinte começa com 4 números, então não se mistura com as séries de 9.
function lerNumeradas(complemento: string): MaquinaNaNota[] {
  const grupos = complemento.matchAll(/\*\s*([^*]{2,40}?)\s*\*\s*(\d{9}(?:\s+\d{9})*)(?!\d)/g);
  return Array.from(grupos).flatMap(([, modelo, series]) =>
    series.split(/\s+/).map((serie) => ({ serie, modelo: modelo.replace(/\s+/g, ' ') }))
  );
}

export function lerNota(xml: string): NotaLida | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const inf = doc.getElementsByTagName('infNFe')[0];
  if (!inf) return null;
  const texto = (pai: Element, nome: string) =>
    pai.getElementsByTagName(nome)[0]?.textContent?.trim() ?? '';
  const cnpj = (nome: string) => {
    const parte = inf.getElementsByTagName(nome)[0];
    return parte ? texto(parte, 'CNPJ') : '';
  };
  const complemento = texto(inf, 'infCpl');
  return {
    emitente: cnpj('emit'),
    destinatario: cnpj('dest'),
    numeradas: lerNumeradas(complemento),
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
    complemento,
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

// Modelo fora do catálogo: reconhece as famílias da STIHL, como "FS 55 R" ou "FS 38"
function modeloStihl(texto: string) {
  const achado = texto
    .toUpperCase()
    .match(
      /(?:^|[^A-Z0-9])(MSA|MS|FSA|FS|FR|KMA|KM|KA|HTA|HT|HSA|HS|HLA|HL|BGA|BG|BRA|BR|BT|SR|SG|RMA|RM|REA|RE|TS|SHE|SHA|SH)[\s-]*(\d{2,3})(?:\s*(C|D|R|L|T))?(?![A-Z0-9])/
    );
  return achado ? [achado[1], achado[2], achado[3]].filter(Boolean).join(' ') : undefined;
}

export const modeloDoItem = (texto: string, modelos: string[]) =>
  acharModelo(texto, modelos) ?? modeloStihl(texto);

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

// Todas as máquinas com série escrita na nota, da STIHL ou do Infopoint
export function maquinasDaNota(nota: NotaLida, modelos: string[]): MaquinaNaNota[] {
  const dosItens = nota.itens.flatMap((i) => {
    const modelo = modeloDoItem(i.descricao, modelos);
    return modelo ? i.series.map((serie) => ({ serie, modelo })) : [];
  });
  const todas = new Map([...dosItens, ...nota.numeradas].map((m) => [m.serie, m]));
  return Array.from(todas.values());
}
