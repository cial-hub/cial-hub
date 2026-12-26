import { strFromU8, unzipSync } from 'fflate';

// O leitor de Excel só traz os textos. Aqui sai a cor de cada célula, porque a planilha da CIAL marca
// venda, transferência e sumiço pela cor. Chave: "linha:coluna", a partir de 0. Cor: "RRGGBB".
export type Cores = Record<string, { fundo: string; letraVermelha: boolean }>;

const numeroDaColuna = (letras: string) =>
  Array.from(letras).reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;

const canais = (cor: string) => [0, 2, 4].map((i) => parseInt(cor.slice(i, i + 2), 16));

function tomDaCor(cor: string) {
  const [r, g, b] = canais(cor).map((c) => c / 255);
  const maior = Math.max(r, g, b);
  const menor = Math.min(r, g, b);
  const luz = (maior + menor) / 2;
  const faixa = maior - menor;
  const saturacao = faixa ? faixa / (1 - Math.abs(2 * luz - 1)) : 0;
  const giro = !faixa
    ? 0
    : maior === r
      ? ((g - b) / faixa + 6) % 6
      : maior === g
        ? (b - r) / faixa + 2
        : (r - g) / faixa + 4;
  return { matiz: giro * 60, luz, saturacao };
}

// Nome para a cor que não está na legenda. Branco, cinza e tons quase brancos são só enfeite: vazio.
export function nomeDaCor(cor: string) {
  const { matiz, luz, saturacao } = tomDaCor(cor);
  if (luz < 0.08) return 'Preto';
  if (saturacao < 0.2 || luz > 0.92) return '';
  const [, nome] = (
    [
      [15, 'Vermelho'],
      [45, 'Laranja'],
      [70, 'Amarelo'],
      [165, 'Verde'],
      [255, 'Azul'],
      [290, 'Roxo'],
      [345, 'Rosa'],
      [361, 'Vermelho'],
    ] as const
  ).find(([ate]) => matiz < ate)!;
  return nome + (luz < 0.4 ? '-escuro' : luz > 0.65 ? '-claro' : '');
}

export function coresDaPlanilha(arquivo: ArrayBuffer): Record<string, Cores> {
  const partes = unzipSync(new Uint8Array(arquivo), {
    filter: (f) =>
      /^xl\/(styles\.xml|workbook\.xml|theme\/theme1\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(
        f.name
      ),
  });
  const ler = (nome: string) => (partes[nome] ? strFromU8(partes[nome]) : '');
  const xml = (nome: string) => new DOMParser().parseFromString(ler(nome), 'application/xml');
  const filhos = (pai: Document | Element | undefined, nome: string) =>
    Array.from(pai?.getElementsByTagNameNS('*', nome) ?? []);

  // No tema, o Excel conta claro, escuro, claro 2, escuro 2 e depois os destaques
  const [escuro, claro, escuro2, claro2, ...destaques] = Array.from(
    filhos(xml('xl/theme/theme1.xml'), 'clrScheme')[0]?.children ?? []
  ).map((c) => c.children[0]?.getAttribute('lastClr') ?? c.children[0]?.getAttribute('val') ?? '');
  const tema = [claro, escuro, claro2, escuro2, ...destaques];
  const corDe = (e: Element | undefined) => {
    const base = e?.getAttribute('rgb')?.slice(-6) ?? tema[Number(e?.getAttribute('theme') ?? -1)] ?? '';
    if (!/^[0-9a-f]{6}$/i.test(base)) return '';
    const tinta = Number(e?.getAttribute('tint') ?? 0);
    return canais(base)
      .map((c) => Math.round(tinta < 0 ? c * (1 + tinta) : c + (255 - c) * tinta))
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  };

  const estilos = xml('xl/styles.xml');
  const fundos = filhos(filhos(estilos, 'fills')[0], 'fill').map((f) => {
    const padrao = filhos(f, 'patternFill')[0];
    return padrao?.getAttribute('patternType') === 'solid' ? corDe(filhos(padrao, 'fgColor')[0]) : '';
  });
  const letras = filhos(filhos(estilos, 'fonts')[0], 'font').map(
    (f) => nomeDaCor(corDe(filhos(f, 'color')[0]) || '000000') === 'Vermelho'
  );
  const doEstilo = filhos(filhos(estilos, 'cellXfs')[0], 'xf').map((x) => ({
    fundo: fundos[Number(x.getAttribute('fillId'))] ?? '',
    letraVermelha: letras[Number(x.getAttribute('fontId'))] ?? false,
  }));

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
      for (const [, atributos] of Array.from(
        ler(destinos.get(id) ?? '').matchAll(/<(?:\w+:)?c\s([^>]*)>/g)
      )) {
        const onde = atributos.match(/\br="([A-Z]+)(\d+)"/);
        const estilo = doEstilo[Number(atributos.match(/\bs="(\d+)"/)?.[1] ?? -1)];
        if (onde && estilo && (estilo.fundo || estilo.letraVermelha)) {
          cores[`${Number(onde[2]) - 1}:${numeroDaColuna(onde[1])}`] = estilo;
        }
      }
      return [s.getAttribute('name') ?? '', cores];
    })
  );
}
