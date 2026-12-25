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
  // Séries citadas no final da nota sem dizer o modelo
  avulsas: string[];
  repetidas: string[];
}

const semRepetir = (series: string[]) => Array.from(new Set(series));

// Embaixo da descrição da máquina: "Lote: 300000001, Qtde: 1,000", "Nº de série 300000001" ou só o
// número. A série da STIHL tem 9 números; chave, CNPJ e telefone com DDD têm outro tamanho.
const seriesDoItem = (detalhe: string) =>
  Array.from(detalhe.matchAll(/(?<![\w.,/-])\d{9}(?![\w/-]|[.,]\d)/g)).map((a) => a[0]);

// No final da nota há pedidos, telefones e outros números: só vale o que vem depois de "série",
// "chassi" ou "lote"
function seriesDoComplemento(complemento: string) {
  const listas = complemento.matchAll(
    /(?:s[ée]ries?|chassis?|lotes?|\bs\/n|\bn\/s)(?:\s+n[ºo°.]*)?[\s:.=#-]*(\d{9}(?:(?:\s*[,;/|]\s*|\s+e\s+|\s+)\d{9})*)(?!\d)/gi
  );
  return Array.from(listas).flatMap((l) => l[1].match(/\d{9}/g) ?? []);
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
  const itens = Array.from(inf.getElementsByTagName('det')).map((d) => {
    const descricao = texto(d, 'xProd');
    const detalhe = [
      texto(d, 'infAdProd'),
      ...Array.from(d.getElementsByTagName('nLote')).map((n) => n.textContent ?? ''),
    ].join(' ');
    // O mesmo número no texto e no lote do item é a mesma máquina
    return {
      numero: d.getAttribute('nItem') ?? '',
      descricao,
      texto: `${descricao} ${detalhe}`,
      series: semRepetir(seriesDoItem(detalhe)),
    };
  });
  const numeradas = lerNumeradas(complemento);
  // Repetida de verdade: em dois itens, ou duas vezes na lista da STIHL
  const repetidas = [itens.flatMap((i) => i.series), numeradas.map((m) => m.serie)].flatMap(
    (lista) => lista.filter((serie, n) => lista.indexOf(serie) !== n)
  );
  return {
    emitente: cnpj('emit'),
    destinatario: cnpj('dest'),
    numeradas,
    numero: texto(inf, 'nNF'),
    chave: (inf.getAttribute('Id') ?? '').replace(/\D/g, ''),
    data: (texto(inf, 'dhEmi') || texto(inf, 'dEmi')).slice(0, 10),
    itens,
    avulsas: semRepetir(seriesDoComplemento(complemento)),
    repetidas: semRepetir(repetidas),
    complemento,
  };
}

// "MOTOSSERRA MS170 35CM" encontra "MS 170". O maior nome vem primeiro: RM 253T antes de RM 253.
function acharModelo(texto: string, modelos: string[]) {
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

// Todas as máquinas com série escrita na nota, cada série uma vez só. O modelo fica vazio quando a
// série está no final da nota e não dá para saber de qual máquina ela é.
export function maquinasDaNota(nota: NotaLida, modelos: string[]): MaquinaNaNota[] {
  const itens = nota.itens.flatMap((i) => {
    const modelo = modeloDoItem(i.descricao, modelos);
    return modelo ? [{ modelo, series: i.series }] : [];
  });
  const semSerie = semRepetir(itens.filter((i) => !i.series.length).map((i) => i.modelo));
  const todas = new Map<string, MaquinaNaNota>();
  const juntar = (serie: string, modelo: string) => {
    if (!todas.get(serie)?.modelo) todas.set(serie, { serie, modelo });
  };
  nota.numeradas.forEach((m) => juntar(m.serie, m.modelo));
  itens.forEach((i) => i.series.forEach((serie) => juntar(serie, i.modelo)));
  if (itens.length) {
    nota.avulsas.forEach((serie) => juntar(serie, semSerie.length === 1 ? semSerie[0] : ''));
  }
  // A mesma série em itens de modelos diferentes: a nota está errada, quem decide é a plaqueta
  itens.forEach((i) =>
    i.series.forEach((serie) => {
      if (itens.some((o) => o.modelo !== i.modelo && o.series.includes(serie))) {
        todas.set(serie, { serie, modelo: '' });
      }
    })
  );
  return Array.from(todas.values());
}
