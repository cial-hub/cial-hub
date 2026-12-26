import { strFromU8, unzipSync } from 'fflate';

// O leitor de Excel só traz os textos. Aqui sai a cor de fundo de cada célula, porque a planilha da
// CIAL marca transferência, devolução e sumiço pela cor. Chave: "linha:coluna", a partir de 0.
export type Cores = Record<string, string>;

const numeroDaColuna = (letras: string) =>
  Array.from(letras).reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;

// Branco, cinza do tema e tons quase brancos são só enfeite, não querem dizer nada
const quaseBranco = (cor: Element) =>
  cor.getAttribute('theme') === '0' || /^..(?:[EF].){3}$/i.test(cor.getAttribute('rgb') ?? '');

export function coresDaPlanilha(arquivo: ArrayBuffer): Record<string, Cores> {
  const partes = unzipSync(new Uint8Array(arquivo), {
    filter: (f) => /^xl\/(styles\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(f.name),
  });
  const ler = (nome: string) => (partes[nome] ? strFromU8(partes[nome]) : '');
  const xml = (nome: string) => new DOMParser().parseFromString(ler(nome), 'application/xml');
  const filhos = (pai: Document | Element | undefined, nome: string) =>
    Array.from(pai?.getElementsByTagNameNS('*', nome) ?? []);

  const estilos = xml('xl/styles.xml');
  const fundos = filhos(estilos, 'fill').map((f) => {
    const padrao = filhos(f, 'patternFill')[0];
    const cor = filhos(padrao, 'fgColor')[0];
    if (!cor || padrao.getAttribute('patternType') !== 'solid' || quaseBranco(cor)) return '';
    return ['rgb', 'theme', 'indexed', 'tint']
      .map((a) => cor.getAttribute(a) && `${a}=${cor.getAttribute(a)!.toUpperCase()}`)
      .filter(Boolean)
      .join(' ');
  });
  const doEstilo = filhos(filhos(estilos, 'cellXfs')[0], 'xf').map((x) => fundos[Number(x.getAttribute('fillId'))] ?? '');

  const destinos = new Map(
    filhos(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [
      r.getAttribute('Id'),
      (r.getAttribute('Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/'),
    ])
  );
  return Object.fromEntries(
    filhos(xml('xl/workbook.xml'), 'sheet').map((s) => {
      const id = Array.from(s.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? null;
      const cores: Cores = {};
      const celulas = Array.from(ler(destinos.get(id) ?? '').matchAll(/<(?:\w+:)?c\s([^>]*)>/g));
      for (const [, atributos] of celulas) {
        const onde = atributos.match(/\br="([A-Z]+)(\d+)"/);
        const cor = doEstilo[Number(atributos.match(/\bs="(\d+)"/)?.[1] ?? -1)];
        if (onde && cor) cores[`${Number(onde[2]) - 1}:${numeroDaColuna(onde[1])}`] = cor;
      }
      return [s.getAttribute('name') ?? '', cores];
    })
  );
}
