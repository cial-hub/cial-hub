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

// Série no final da nota, com o texto que vem antes e depois dela
export interface SerieAvulsa {
  serie: string;
  antes: string;
  depois: string;
}

export interface NotaLida {
  emitente: string;
  destinatario: string;
  // Nota de entrada emitida pela própria empresa, como na devolução de um cliente
  deEntrada: boolean;
  // "VENDA DE MERCADORIA", "REMESSA PARA CONSERTO"...
  natureza: string;
  // Nota de teste, cancelada ou denegada. Vazio = vale.
  semValor: string;
  // O Infopoint escreve no final da nota "Vendedor: FULANO - Local Cob.: ..."
  vendedor: string;
  // Notas da STIHL: séries por modelo nas informações complementares
  numeradas: MaquinaNaNota[];
  numero: string;
  chave: string;
  data: string;
  // Data com a hora, para saber o que veio antes no mesmo dia
  emissao: string;
  itens: ItemDaNota[];
  complemento: string;
  // Séries citadas no final da nota sem dizer o modelo
  avulsas: SerieAvulsa[];
  repetidas: string[];
}

const semRepetir = (series: string[]) => Array.from(new Set(series));

// Embaixo da descrição da máquina: "Lote: 300000001, Qtde: 1,000", "Nº de série 300000001" ou só o
// número. A série da STIHL tem 9 números; chave, CNPJ e telefone com DDD têm outro tamanho.
const seriesDoItem = (detalhe: string) =>
  Array.from(detalhe.matchAll(/(?<![\w.,/-])\d{9}(?![\w/-]|[.,]\d)/g)).map((a) => a[0]);

// No final da nota há pedidos, telefones e outros números: só vale o que vem depois de "série",
// "chassi" ou "lote"
function seriesDoComplemento(complemento: string): SerieAvulsa[] {
  const listas = Array.from(complemento.matchAll(
    /(?:s[ée]ries?|chassis?|lotes?|\bs\/n|\bn\/s)(?:\s+n[ºo°.]*)?[\s:.=#-]*(\d{9}(?:(?:\s*[,;/|]\s*|\s+e\s+|\s+)\d{9})*)(?!\d)/gi
  ));
  const fim = (n: number) => (listas[n].index ?? 0) + listas[n][0].length;
  return listas.flatMap((l, n) => {
    const antes = complemento.slice(n ? fim(n - 1) : 0, l.index);
    const depois = complemento.slice(fim(n), listas[n + 1]?.index);
    return semRepetir(l[1].match(/\d{9}/g) ?? []).map((serie) => ({ serie, antes, depois }));
  });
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
  // O protocolo da Sefaz fica fora do infNFe: 100 e 150 são nota autorizada
  const protocolo = doc.getElementsByTagName('infProt')[0];
  const retorno = protocolo ? texto(protocolo, 'cStat') : '';
  const semValor =
    texto(inf, 'tpAmb') === '2'
      ? 'Nota de teste, sem valor fiscal'
      : retorno && !['100', '150'].includes(retorno)
        ? 'Nota cancelada ou não autorizada pela Sefaz'
        : '';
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
    deEntrada: texto(inf, 'tpNF') === '0',
    natureza: texto(inf, 'natOp'),
    semValor,
    vendedor: (complemento.match(/\bvendedor(?:\(?a\)?)?\s*:\s*(.*?)\s*(?:\s-\s|[;|\r\n]|$)/i)?.[1] ?? '').slice(0, 80),
    numeradas,
    numero: texto(inf, 'nNF'),
    chave: (inf.getAttribute('Id') ?? '').replace(/\D/g, ''),
    data: (texto(inf, 'dhEmi') || texto(inf, 'dEmi')).slice(0, 10),
    emissao: texto(inf, 'dhEmi') || texto(inf, 'dEmi'),
    itens,
    avulsas: seriesDoComplemento(complemento),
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
      /(?:^|[^A-Z0-9])(MSA|MSE|MS|FSA|FSE|FS|FR|KMA|KM|KA|HTA|HT|HSA|HSE|HS|HLA|HL|BGA|BGE|BG|BRA|BR|BT|SR|SGA|SG|RMA|RM|REA|RE|TS|SHE|SHA|SH|ASA|GTA)[\s-]*(\d{2,3})(?:\s*(C|D|R|L|T))?(?![A-Z0-9])/
    );
  if (achado) return [achado[1], achado[2], achado[3]].filter(Boolean).join(' ');
  // "BATERIA AP 300 S", "CARREGADOR AL 101": as letras sozinhas podem ser de uma peça
  const bateria = texto.toUpperCase().match(/\b(?:BATERIA|CARREGADOR).*?\b(AP|AK|AS|AL|AR)[\s-]*(\d{1,4})(?:\s*(S|L))?(?![A-Z0-9])/);
  return bateria ? [bateria[1], bateria[2], bateria[3]].filter(Boolean).join(' ') : undefined;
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
    // "MS 170 Série: 300000001" ou "Série: 300000001 MS 170". Só vale um modelo que esteja nos
    // itens, e só quando a nota inteira escreve do mesmo jeito: na dúvida, fica vazio.
    const daNota = semRepetir(itens.map((i) => i.modelo));
    const citado = (texto: string) => {
      const achados = daNota.filter((m) => acharModelo(texto, [m]));
      return achados.length === 1 ? achados[0] : '';
    };
    const todosAntes = nota.avulsas.every((a) => citado(a.antes));
    const todosDepois = nota.avulsas.every((a) => citado(a.depois));
    nota.avulsas.forEach((a) =>
      juntar(
        a.serie,
        todosAntes !== todosDepois
          ? citado(todosAntes ? a.antes : a.depois)
          : semSerie.length === 1
            ? semSerie[0]
            : ''
      )
    );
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
