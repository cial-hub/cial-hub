import { LOJAS } from './lojas';
import { modeloDoItem } from './nfe';

// Lê a planilha de controle da CIAL no próprio aparelho. Cada loja monta a sua de um jeito, então
// a forma de cada aba é descoberta pelo conteúdo, e a pessoa pode corrigir a escolha.
export type Celula = string | number | boolean | Date | null;

// Posição de cada coluna; -1 = a aba não tem. Sem coluna de série, a aba não é usada.
export interface Colunas {
  serie: number;
  modelo: number;
  unidade: number;
  nf: number;
  data: number;
  observacao: number;
  marca: number;
}

// colunas: o modelo no alto de cada coluna e as séries dele embaixo.
// linhas: o modelo no começo da linha e as séries dele ao lado.
// lista: uma máquina por linha, com colunas de título. fora: a aba não é usada.
export type Modo = 'colunas' | 'linhas' | 'lista' | 'fora';

export interface Aba {
  nome: string;
  linhas: Celula[][];
  // Linha dos títulos; -1 = a aba começa direto nos dados
  titulo: number;
  colunas: Colunas;
  modo: Modo;
  // Só na lista: o modelo está só na primeira linha e vale para as séries de baixo
  emBlocos: boolean;
}

export interface ItemDaPlanilha {
  serie: string;
  modelo: string;
  unidade: string;
  nf: string;
  data: string;
  observacao: string;
}

export interface Recusada {
  onde: string;
  texto: string;
  motivo: string;
}

const simples = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function textoDaCelula(c: Celula | undefined) {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).replace(/\s+/g, ' ').trim();
}

// "300000001", 300000001, "3 0000 0001" ou duas séries na mesma célula. A série da STIHL tem 9
// números: outro tamanho volta vazio, para a pessoa conferir na plaqueta.
export function seriesDaCelula(c: Celula | undefined): string[] {
  if (c instanceof Date) return [];
  const texto = textoDaCelula(c);
  const varias = texto.match(/(?<![\w.])\d{9}(?!\w|\.\d)/g);
  if (varias) return Array.from(new Set(varias));
  const junto = texto.replace(/[\s.-]/g, '');
  return /^\d{9}$/.test(junto) ? [junto] : [];
}

// "CIAL DISTRIBUIDORA - TAGUATINGA" é a Distribuidora, por isso ela vem primeiro
export function lojaDoTexto(texto: string) {
  const t = simples(texto);
  const nome = t.includes('distribuidora')
    ? 'Distribuidora'
    : t.includes('taguatinga')
      ? 'Taguatinga'
      : t.includes('planaltina')
        ? 'Planaltina'
        : t.includes('bandeirante')
          ? 'Núcleo Bandeirante'
          : '';
  return LOJAS.some((l) => l.nome === nome) ? nome : '';
}

function dataDoTexto(texto: string) {
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const br = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/);
  const [ano, mes, dia] = iso
    ? [iso[1], iso[2], iso[3]]
    : br
      ? [br[3].padStart(4, '20'), br[2].padStart(2, '0'), br[1].padStart(2, '0')]
      : ['', '', ''];
  const data = `${ano}-${mes}-${dia}`;
  const lida = new Date(`${data}T00:00:00Z`);
  return !Number.isNaN(lida.getTime()) && lida.toISOString().slice(0, 10) === data ? data : '';
}

// Do título mais certo para o menos certo
const TITULOS: Record<keyof Colunas, RegExp[]> = {
  serie: [/serie/, /chassi/, /\bs\/n\b|\bn\/s\b|serial/, /\blote\b/],
  modelo: [/modelo/, /descri/, /maquina|equipamento|produto/],
  unidade: [/destino/, /loja|filial|unidade|empresa/, /\blocal/],
  nf: [/^(n[ºo°.]*|numero)? ?(da |de )?(nf|nota)/, /\bnf\b/],
  data: [/^data|\bdata\b/],
  observacao: [/^obs/],
  marca: [/marca|fabricante/],
};

const SEM_COLUNAS: Colunas = {
  serie: -1,
  modelo: -1,
  unidade: -1,
  nf: -1,
  data: -1,
  observacao: -1,
  marca: -1,
};

// Só o que parece nome de máquina: "MS 162", "AK 30 S", "GR 40.0". Número de série, "CHEG 14/12" e
// outras anotações voltam vazio.
export function modeloEscrito(texto: string, modelos: string[]) {
  const t = texto.toUpperCase().trim();
  if (!/[A-Z]/.test(t)) return '';
  const nome = t.replace(/^STIHL\s+/, '');
  return (
    modeloDoItem(t, modelos) ??
    (/^[A-Z]{1,4}[\s-]?\d{1,4}([.,]\d)?(\s?[A-Z]{1,3}(-[A-Z]{1,3})?)?$/.test(nome) ? nome : '')
  );
}

// Boa parte das séries sem modelo na própria linha: a planilha é escrita em blocos
function pareceEmBlocos(linhas: Celula[][], titulo: number, colunas: Colunas, modelos: string[]) {
  if (colunas.serie < 0 || colunas.modelo < 0) return false;
  const comSerie = linhas.slice(titulo + 1).filter((l) => seriesDaCelula(l[colunas.serie]).length);
  const comModelo = comSerie.filter((l) => modeloEscrito(textoDaCelula(l[colunas.modelo]), modelos));
  return comModelo.length > 0 && comModelo.length <= comSerie.length * 0.75;
}

export function abrirAba(nome: string, linhas: Celula[][], modelos: string[]): Aba {
  const aba = acharColunas(nome, linhas, modelos);
  const lista: Aba = {
    ...aba,
    modo: 'lista',
    emBlocos: pareceEmBlocos(linhas, aba.titulo, aba.colunas, modelos),
  };
  // Fica a forma que dá modelo a mais séries; no empate, a primeira
  const pontos = (['lista', 'colunas', 'linhas'] as const).map((modo) => {
    const lidas = lerAba({ ...lista, modo, emBlocos: false }, modelos).achadas;
    return { modo, comModelo: new Set(lidas.filter((a) => a.modelo).map((a) => a.serie)).size };
  });
  const melhor = pontos.reduce((a, b) => (b.comModelo > a.comModelo ? b : a));
  const temSerie = linhas.some((l) => l.some((c) => seriesDaCelula(c).length));
  return { ...lista, modo: temSerie ? melhor.modo : 'fora' };
}

function acharColunas(nome: string, linhas: Celula[][], modelos: string[]): Omit<Aba, 'emBlocos' | 'modo'> {
  const largura = Math.max(0, ...linhas.map((l) => l.length));
  const posicoes = Array.from({ length: largura }, (_, n) => n);
  const abaixo = (linha: number, coluna: number) => linhas.slice(linha + 1).map((l) => l[coluna]);

  for (let n = 0; n < Math.min(linhas.length, 20); n++) {
    const titulos = posicoes.map((c) => {
      const texto = simples(textoDaCelula(linhas[n][c]));
      // Frase comprida é explicação, não título
      return texto.length <= 40 ? texto : '';
    });
    const usadas = new Set<number>();
    const achar = (campo: keyof Colunas) => {
      for (const padrao of TITULOS[campo]) {
        const c = titulos.findIndex(
          (t, i) =>
            t &&
            !usadas.has(i) &&
            !t.includes('chave') &&
            padrao.test(t) &&
            // "Série da NF" costuma ser só "1": a coluna certa tem números de máquina
            (campo !== 'serie' || abaixo(n, i).some((c) => seriesDaCelula(c).length))
        );
        if (c >= 0) {
          usadas.add(c);
          return c;
        }
      }
      return -1;
    };
    const serie = achar('serie');
    if (serie < 0) continue;
    return {
      nome,
      linhas,
      titulo: n,
      colunas: {
        serie,
        modelo: achar('modelo'),
        unidade: achar('unidade'),
        nf: achar('nf'),
        data: achar('data'),
        observacao: achar('observacao'),
        marca: achar('marca'),
      },
    };
  }

  // Sem título: a coluna com mais séries e a coluna com mais nomes de máquina
  const melhor = (conta: (c: Celula | undefined) => boolean) => {
    const totais = posicoes.map((c) => linhas.filter((l) => conta(l[c])).length);
    const maior = Math.max(0, ...totais);
    return maior ? totais.indexOf(maior) : -1;
  };
  const serie = melhor((c) => seriesDaCelula(c).length > 0);
  return {
    nome,
    linhas,
    titulo: -1,
    colunas:
      serie < 0
        ? SEM_COLUNAS
        : {
            ...SEM_COLUNAS,
            serie,
            modelo: melhor((c) => Boolean(modeloDoItem(textoDaCelula(c), modelos))),
            unidade: melhor((c) => Boolean(lojaDoTexto(textoDaCelula(c)))),
          },
  };
}

// 0 = A, 26 = AA
const letraDaColuna = (c: number): string =>
  (c >= 26 ? letraDaColuna(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));

// Nome da coluna para a pessoa escolher: o título ou, sem ele, a letra do Excel e um exemplo
export function nomesDasColunas(aba: Aba) {
  const largura = Math.max(0, ...aba.linhas.map((l) => l.length));
  return Array.from({ length: largura }, (_, c) => {
    const letra = letraDaColuna(c);
    const titulo = aba.titulo >= 0 ? textoDaCelula(aba.linhas[aba.titulo][c]) : '';
    const exemplo = textoDaCelula(aba.linhas.slice(aba.titulo + 1).find((l) => textoDaCelula(l[c]))?.[c]);
    return `${letra}: ${titulo || (exemplo ? `ex. ${exemplo.slice(0, 25)}` : 'vazia')}`;
  });
}

interface Achada extends ItemDaPlanilha {
  onde: string;
}

interface Leitura {
  achadas: Achada[];
  recusadas: Recusada[];
  outrasMarcas: number;
  foraDaColuna: { serie: string; onde: string }[];
}

function lerAba(aba: Aba, modelos: string[]): Leitura {
  if (aba.modo === 'colunas') return lerColunas(aba, modelos);
  if (aba.modo === 'linhas') return lerLinhas(aba, modelos);
  if (aba.modo === 'lista') return lerLista(aba, modelos);
  return { achadas: [], recusadas: [], outrasMarcas: 0, foraDaColuna: [] };
}

const CURTA = 'a série não tem 9 números; confira na plaqueta';
// Número comprido demais para ser quantidade e que não é série: provável erro de digitação
const quaseSerie = (c: Celula | undefined) =>
  !(c instanceof Date) && /^\d{7,11}$/.test(textoDaCelula(c).replace(/[\s.-]/g, ''));

const itemVazio = { nf: '', data: '', observacao: '' };

function lerColunas(aba: Aba, modelos: string[]): Leitura {
  const achadas: Achada[] = [];
  const recusadas: Recusada[] = [];
  const largura = Math.max(0, ...aba.linhas.map((l) => l.length));
  for (let c = 0; c < largura; c++) {
    let modelo = '';
    let titulo = '';
    let unidade = '';
    aba.linhas.forEach((linha, n) => {
      const texto = textoDaCelula(linha[c]);
      if (!texto) return;
      const onde = `${aba.nome}, célula ${letraDaColuna(c)}${n + 1}`;
      const series = seriesDaCelula(linha[c]);
      if (series.length) {
        series.forEach((serie) =>
          achadas.push({ ...itemVazio, serie, modelo: modelo || titulo, unidade, onde })
        );
        return;
      }
      if (quaseSerie(linha[c])) {
        recusadas.push({ onde, texto: [modelo || titulo, texto].filter(Boolean).join(' • '), motivo: CURTA });
        return;
      }
      const nome = modeloEscrito(texto, modelos);
      if (nome) modelo = nome;
      else if (lojaDoTexto(texto)) unidade = lojaDoTexto(texto);
      // Nome fora do padrão da STIHL: vale o que está escrito no alto, antes da primeira série
      else if (!modelo && !achadas.some((a) => a.onde.includes(`célula ${letraDaColuna(c)}`)) && ehNome(texto)) {
        titulo = texto.toUpperCase();
      }
    });
  }
  return { achadas, recusadas, outrasMarcas: 0, foraDaColuna: [] };
}

// Título de máquina que não segue "MS 162"; "CHEG 14/12", "SÉRIE" e frases não servem
const ehNome = (texto: string) =>
  /[a-z]{2}/i.test(texto) &&
  texto.length <= 30 &&
  !/\d\/\d|serie|chassi|modelo|total|quant|estoque|^obs|^data|^nf\b|^nota/.test(simples(texto));

function lerLinhas(aba: Aba, modelos: string[]): Leitura {
  const achadas: Achada[] = [];
  const recusadas: Recusada[] = [];
  const lojaDaColuna: string[] = [];
  aba.linhas.forEach((linha, n) => {
    let modelo = '';
    const temSerie = linha.some((c) => seriesDaCelula(c).length);
    const lojaDaLinha = temSerie ? linha.map((c) => lojaDoTexto(textoDaCelula(c))).find(Boolean) : '';
    linha.forEach((celula, c) => {
      const texto = textoDaCelula(celula);
      if (!texto) return;
      if (!temSerie && lojaDoTexto(texto)) lojaDaColuna[c] = lojaDoTexto(texto);
      const onde = `${aba.nome}, célula ${letraDaColuna(c)}${n + 1}`;
      const series = seriesDaCelula(celula);
      series.forEach((serie) =>
        achadas.push({ ...itemVazio, serie, modelo, unidade: lojaDaLinha || lojaDaColuna[c] || '', onde })
      );
      if (series.length) return;
      if (quaseSerie(celula)) {
        recusadas.push({ onde, texto: [modelo, texto].filter(Boolean).join(' • '), motivo: CURTA });
      } else modelo = modeloEscrito(texto, modelos) || modelo;
    });
  });
  return { achadas, recusadas, outrasMarcas: 0, foraDaColuna: [] };
}

function lerLista(aba: Aba, modelos: string[]): Leitura {
  const { colunas } = aba;
  const achadas: Achada[] = [];
  const recusadas: Recusada[] = [];
  const foraDaColuna: Leitura['foraDaColuna'] = [];
  let outrasMarcas = 0;
  let bloco = '';
  if (colunas.serie < 0) return { achadas, recusadas, outrasMarcas, foraDaColuna };
  aba.linhas.slice(aba.titulo + 1).forEach((linha, n) => {
    const campo = (c: keyof Colunas) => (colunas[c] < 0 ? '' : textoDaCelula(linha[colunas[c]]));
    const escrito = campo('serie');
    const naColuna = campo('modelo');
    const onde = `${aba.nome}, linha ${aba.titulo + n + 2}`;
    const series = seriesDaCelula(linha[colunas.serie]);
    // Série em outra coluna não é lida, mas a pessoa precisa saber que ela existe
    linha.forEach((c, i) => {
      if (i === colunas.serie || i === colunas.nf) return;
      seriesDaCelula(c)
        .filter((s) => !series.includes(s))
        .forEach((serie) => foraDaColuna.push({ serie, onde }));
    });
    const proprio = modeloEscrito(naColuna, modelos);
    if (proprio) bloco = proprio;
    if (!escrito && (!naColuna || aba.emBlocos)) return;
    const marca = simples(campo('marca'));
    if (marca && !marca.includes('stihl')) {
      outrasMarcas++;
      return;
    }
    if (!series.length) {
      recusadas.push({
        onde,
        texto: [naColuna, escrito].filter(Boolean).join(' • '),
        motivo: escrito ? CURTA : 'sem número de série',
      });
      return;
    }
    const soNumero = !/[a-z]/i.test(naColuna);
    // "CHEG 14/12" na coluna do modelo é anotação
    const anotacao = aba.emBlocos && !proprio && !soNumero ? naColuna : '';
    series.forEach((serie) =>
      achadas.push({
        serie,
        modelo: proprio || (aba.emBlocos ? bloco : soNumero ? '' : naColuna.toUpperCase()),
        unidade: lojaDoTexto(campo('unidade')),
        nf: campo('nf'),
        data: dataDoTexto(campo('data')),
        observacao: [campo('observacao'), anotacao].filter(Boolean).join('. '),
        onde,
      })
    );
  });
  return { achadas, recusadas, outrasMarcas, foraDaColuna };
}

export function lerAbas(abas: Aba[], modelos: string[], lojaPadrao: string) {
  const itens = new Map<string, Achada>();
  const comConflito = new Set<string>();
  const leituras = abas.map((aba) => {
    const lida = lerAba(aba, modelos);
    const achadas = lida.achadas.map((a) => ({
      ...a,
      unidade: a.unidade || lojaDoTexto(aba.nome) || lojaPadrao,
    }));
    return { ...lida, achadas };
  });
  const recusadas = leituras.flatMap((l) => l.recusadas);
  for (const item of leituras.flatMap((l) => l.achadas)) {
    const { serie, modelo, onde } = item;
    // Nenhuma série é gravada sem o modelo da máquina
    if (!modelo) {
      recusadas.push({ onde, texto: serie, motivo: 'sem modelo de máquina' });
      continue;
    }
    const antes = itens.get(serie);
    if (!antes) {
      itens.set(serie, item);
      continue;
    }
    if (antes.modelo !== modelo) comConflito.add(serie);
    recusadas.push({
      onde,
      texto: `${modelo} • ${serie}`,
      motivo:
        antes.modelo !== modelo
          ? `a mesma série está como ${antes.modelo} em ${antes.onde}; confira a plaqueta`
          : `série repetida na planilha; vale a primeira, em ${antes.onde}`,
    });
  }
  // Com dois modelos para a mesma série, nenhum dos dois é gravado
  comConflito.forEach((serie) => itens.delete(serie));
  const lidos = Array.from(itens.values());
  const porModelo = new Map<string, number>();
  lidos.forEach((i) => porModelo.set(i.modelo, (porModelo.get(i.modelo) ?? 0) + 1));
  const outrasColunas = new Map(leituras.flatMap((l) => l.foraDaColuna).map((f) => [f.serie, f]));
  return {
    itens: lidos,
    recusadas,
    outrasMarcas: leituras.reduce((t, l) => t + l.outrasMarcas, 0),
    semModelo: recusadas.filter((r) => r.motivo === 'sem modelo de máquina').length,
    comConflito: comConflito.size,
    modelos: Array.from(porModelo, ([modelo, total]) => ({ modelo, total })).sort((a, b) =>
      a.modelo.localeCompare(b.modelo, 'pt-BR', { numeric: true })
    ),
    outrasColunas: Array.from(outrasColunas.values()).filter((o) => !itens.has(o.serie)),
  };
}
