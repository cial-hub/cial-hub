import { type Cores, nomeDaCor } from './coresDaPlanilha';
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
  // Loja de todas as máquinas da aba; vazio = vale a loja geral escolhida no formulário
  loja: string;
  // O que a cor da célula quer dizer, pela legenda da própria planilha. Chave: "linha:coluna"
  sinais: Record<string, string>;
}

// A pasta é de uma loja que não está na lista (Asa Sul): não pode cair na loja geral
export const LOJA_INDEFINIDA = '?';

export interface ItemDaPlanilha {
  serie: string;
  modelo: string;
  unidade: string;
  nf: string;
  data: string;
  observacao: string;
  // "VENDEU", "TRF PLAN • Letra vermelha, sem legenda"
  cor: string;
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
  const junto = (texto.match(COM_TEXTO)?.[1] ?? texto).replace(/[\s.-]/g, '');
  return /^\d{9}$/.test(junto) ? [junto] : [];
}

// "300 000 001 127V": a série e uma anotação na mesma célula
const COM_TEXTO = /^(\d{3}[\s.-]?\d{3}[\s.-]?\d{3})[\s(/-]+(\S*[a-z].{0,40})$/i;

const juntar = (...partes: (string | false | undefined)[]) =>
  Array.from(new Set(partes.filter(Boolean).flatMap((p) => (p as string).split('. ')))).join('. ');

// O que está escrito junto da série
const anotar = (c: Celula | undefined) => textoDaCelula(c).match(COM_TEXTO)?.[2] ?? '';

// Legenda das cores da planilha: "TRF PLAN", "DEV N.B", "USANDO LOJA"
const LEGENDA = /^(trf|dev|sumiu|vend|falta|usando|passando)/;

const SEPARADOR = ' • ';
export const separarCores = (cor: string | null) => (cor ? cor.split(SEPARADOR) : []);
const juntarCores = (...cores: string[]) => Array.from(new Set(cores.flatMap(separarCores))).join(SEPARADOR);

// A legenda vale para a própria aba. Pasta de modelos sem legenda usa a das outras pastas de modelos;
// pasta de loja não, porque lá a mesma cor pode querer dizer outra coisa. Cor fora da legenda aparece
// só com o nome dela, sem adivinhar.
export function lerSinais(abas: Aba[], cores: Record<string, Cores>): Aba[] {
  const legendas = abas.map((aba) => {
    const legenda = new Map<string, string>();
    aba.linhas.forEach((linha, n) =>
      linha.forEach((c, i) => {
        const texto = textoDaCelula(c);
        const cor = cores[aba.nome]?.[`${n}:${i}`]?.fundo;
        if (cor && nomeDaCor(cor) && LEGENDA.test(simples(texto)) && !legenda.has(cor)) {
          legenda.set(cor, texto.toUpperCase());
        }
      })
    );
    return legenda;
  });
  const geral = new Map(abas.flatMap((a, n) => (a.modo === 'colunas' ? Array.from(legendas[n]) : [])).reverse());
  return abas.map((aba, n) => {
    const sinais: Record<string, string> = {};
    for (const [onde, { fundo, letraVermelha }] of Object.entries(cores[aba.nome] ?? {})) {
      const nome = fundo && nomeDaCor(fundo);
      const texto =
        legendas[n].get(fundo) ??
        (aba.modo === 'colunas' ? geral.get(fundo) : undefined) ??
        (nome ? `${nome}, sem legenda` : '');
      const sinal = juntarCores(texto, letraVermelha ? 'Letra vermelha, sem legenda' : '');
      if (sinal) sinais[onde] = sinal;
    }
    return { ...aba, sinais };
  });
}

// A pasta geral, onde a máquina continua escrita depois de ir para a pasta de uma loja
const ehMatriz = (aba: Aba) => /matriz/.test(simples(aba.nome));

function lojaDaAba(nome: string) {
  if (/matriz/.test(simples(nome))) return 'Distribuidora';
  if (/\bn\.? ?b\b/.test(simples(nome))) return 'Núcleo Bandeirante';
  return lojaDoTexto(nome) || (/\basa\b/.test(simples(nome)) ? LOJA_INDEFINIDA : '');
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
  if (!/[A-Z]/.test(t) || /^(CHEG|AJUS|TRF|DEV|NF)/.test(t)) return '';
  const nome = t
    .replace(/^STIHL\s+/, '')
    .match(/^([A-Z]{1,4})[\s-]?(\d{1,4}(?:[.,]\d)?)\s?([A-Z]{1,4}(?:[-/][A-Z]{1,3})?)?$/);
  if (!nome) return modeloDoItem(t, modelos) ?? '';
  // A célula é só o modelo: fica como está nela, sem perder o final ("RE 90 PL" não é "RE 90")
  const escrito = nome.slice(1).filter(Boolean).join(' ');
  const semEspaco = (m: string) => m.toUpperCase().replace(/[\s-]/g, '');
  return modelos.find((m) => semEspaco(m) === semEspaco(escrito)) ?? escrito;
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
    loja: lojaDaAba(nome),
    sinais: {},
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

function acharColunas(nome: string, linhas: Celula[][], modelos: string[]): Omit<Aba, 'emBlocos' | 'modo' | 'loja' | 'sinais'> {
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

const itemVazio = { nf: '', data: '', observacao: '', cor: '' };
const corDa = (aba: Aba, linha: number, coluna: number) => aba.sinais[`${linha}:${coluna}`] ?? '';

// "SUMIU" no lugar de um número, ou "VENDIDO" embaixo dele. A legenda das cores fica solta na aba.
const ALERTA = /^(sumiu|vendid|falta)/;
const ANOTACAO = /^(ajus|cheg|n\.b)/;

// Linha só de modelos: vale para todas as colunas dali para baixo, também para as que ela deixa vazias
function linhaDeModelos(linha: Celula[], modelos: string[]) {
  const textos = linha.map(textoDaCelula).filter(Boolean);
  if (linha.some((c) => seriesDaCelula(c).length)) return false;
  const nomes = textos.filter((t) => modeloEscrito(t, modelos)).length;
  return nomes >= 2 && nomes * 2 >= textos.length;
}

function lerColunas(aba: Aba, modelos: string[]): Leitura {
  const achadas: Achada[] = [];
  const recusadas: Recusada[] = [];
  const largura = Math.max(0, ...aba.linhas.map((l) => l.length));
  const cabecalhos = new Set(aba.linhas.flatMap((l, n) => (linhaDeModelos(l, modelos) ? [n] : [])));
  for (let c = 0; c < largura; c++) {
    let modelo = '';
    let unidade = '';
    let temSerie = false;
    aba.linhas.forEach((linha, n) => {
      const texto = textoDaCelula(linha[c]);
      if (cabecalhos.has(n)) {
        modelo = modeloEscrito(texto, modelos) || (ehNome(texto) ? texto.toUpperCase() : '');
        temSerie = false;
        return;
      }
      if (!texto) return;
      const onde = `${aba.nome}, célula ${letraDaColuna(c)}${n + 1}`;
      const series = seriesDaCelula(linha[c]);
      if (series.length) {
        temSerie = true;
        const observacao = anotar(linha[c]);
        const cor = corDa(aba, n, c);
        series.forEach((serie) => achadas.push({ ...itemVazio, serie, modelo, unidade, observacao, cor, onde }));
        return;
      }
      if (quaseSerie(linha[c])) {
        recusadas.push({ onde, texto: [modelo, texto].filter(Boolean).join(' • '), motivo: CURTA });
        return;
      }
      const nome = modeloEscrito(texto, modelos);
      if (nome) {
        modelo = nome;
        temSerie = false;
        return;
      }
      if (temSerie) {
        const acima = n > 0 ? aba.linhas[n - 1][c] : null;
        if (
          ALERTA.test(simples(texto)) &&
          (seriesDaCelula(acima).length || ANOTACAO.test(simples(textoDaCelula(acima))))
        ) {
          recusadas.push({
            onde,
            texto: [modelo, texto].filter(Boolean).join(' • '),
            motivo: 'está escrito sem número de série; confira de qual máquina é',
          });
        }
        return;
      }
      // Antes da primeira série: a loja, ou um nome fora do padrão da STIHL
      if (lojaDoTexto(texto)) unidade = lojaDoTexto(texto);
      else if (!modelo && ehNome(texto)) modelo = texto.toUpperCase();
    });
  }
  return { achadas, recusadas, outrasMarcas: 0, foraDaColuna: [] };
}

// Título de máquina que não segue "MS 162"; "CHEG 14/12", "SÉRIE", legenda e frases não servem
const ehNome = (texto: string) =>
  /[a-z]{2}/i.test(texto) &&
  texto.length <= 30 &&
  !LEGENDA.test(simples(texto)) &&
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
      const observacao = anotar(celula);
      const unidade = lojaDaLinha || lojaDaColuna[c] || '';
      const cor = corDa(aba, n, c);
      series.forEach((serie) => achadas.push({ ...itemVazio, serie, modelo, unidade, observacao, cor, onde }));
      if (series.length) return;
      if (quaseSerie(celula)) {
        recusadas.push({ onde, texto: [modelo, texto].filter(Boolean).join(' • '), motivo: CURTA });
        return;
      }
      modelo =
        modeloEscrito(texto, modelos) ||
        modelo ||
        (temSerie && !lojaDoTexto(texto) && ehNome(texto) ? texto.toUpperCase() : '');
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
        cor: corDa(aba, aba.titulo + n + 1, colunas.serie),
        onde,
      })
    );
  });
  return { achadas, recusadas, outrasMarcas, foraDaColuna };
}

// "BG 86" e "BG 86 C", "RM 248" e "RM 248.3", "GR IR 40" e "IR 40": cada pasta escreve de um jeito
const familia = (modelo: string) => {
  const junto = modelo.toUpperCase().replace(/[\s-]/g, '').replace(/^GRIR/, 'IR');
  return junto.match(/^[A-Z]+\d+/)?.[0] ?? junto;
};

export const LINHAS_DE_PRODUTO = ['A combustão e outras', 'Linha a bateria', 'Baterias e carregadores'];

export function linhaDoModelo(modelo: string) {
  if (/^(AP|AK|AS|AL|AR)\s?\d/i.test(modelo)) return LINHAS_DE_PRODUTO[2];
  return /^(MSA|FSA|HSA|HTA|HLA|BGA|RMA|ASA|SHA|GTA|SGA|SEA|KMA|REA|BRA|TSA|RCA)\s?\d/i.test(modelo)
    ? LINHAS_DE_PRODUTO[1]
    : LINHAS_DE_PRODUTO[0];
}

export interface ItemLido extends Achada {
  // A loja vem da planilha ou foi escolhida para a aba, e não da loja geral do formulário
  lojaCerta: boolean;
  // Está na pasta de uma loja que a plataforma não tem
  semLoja: boolean;
}

export function lerAbas(abas: Aba[], modelos: string[], lojaPadrao: string) {
  const itens = new Map<string, ItemLido & { aba: Aba }>();
  const comConflito = new Set<string>();
  const repetidas: { serie: string; modelo: string; onde: string }[] = [];
  const leituras = abas.map((aba) => {
    const lida = lerAba(aba, modelos);
    const achadas = lida.achadas.map((a) => {
      const daAba = a.unidade || (aba.loja === LOJA_INDEFINIDA ? '' : aba.loja);
      return {
        ...a,
        aba,
        unidade: daAba || (aba.loja === LOJA_INDEFINIDA ? '' : lojaPadrao),
        lojaCerta: Boolean(daAba),
        semLoja: !daAba && aba.loja === LOJA_INDEFINIDA,
      };
    });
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
    if (familia(antes.modelo) !== familia(modelo)) {
      comConflito.add(serie);
      recusadas.push({
        onde,
        texto: `${modelo} • ${serie}`,
        motivo: `a mesma série está como ${antes.modelo} em ${antes.onde}; confira a plaqueta`,
      });
      continue;
    }
    if (antes.aba === item.aba) {
      antes.cor = juntarCores(antes.cor, item.cor);
      repetidas.push({ serie, modelo, onde: `${antes.onde} e ${onde}` });
      continue;
    }
    // Na MATRIZ e na pasta de uma loja: fica na loja
    const [fica, outra] = ehMatriz(antes.aba) && !ehMatriz(item.aba) ? [item, antes] : [antes, item];
    itens.set(serie, {
      ...fica,
      cor: juntarCores(fica.cor, outra.cor),
      observacao: juntar(fica.observacao, outra.observacao, `Também na pasta ${outra.aba.nome.trim()}`),
    });
    repetidas.push({ serie, modelo: fica.modelo, onde: `${antes.onde} e ${onde}` });
  }
  // Com dois modelos para a mesma série, nenhum dos dois é gravado
  comConflito.forEach((serie) => itens.delete(serie));
  const lidos: ItemLido[] = Array.from(itens.values(), ({ aba, ...item }) => ({
    ...item,
    observacao: juntar(
      item.observacao,
      // Sem loja, a pasta é o que diz onde a máquina está
      item.semLoja && `Pasta ${aba.nome.trim()}`
    )
      .slice(0, 300)
      .trim(),
  }));
  const porModelo = new Map<string, number>();
  lidos.forEach((i) => porModelo.set(i.modelo, (porModelo.get(i.modelo) ?? 0) + 1));
  const outrasColunas = new Map(leituras.flatMap((l) => l.foraDaColuna).map((f) => [f.serie, f]));
  return {
    itens: lidos,
    recusadas,
    repetidas: repetidas.filter((r) => itens.has(r.serie)),
    outrasMarcas: leituras.reduce((t, l) => t + l.outrasMarcas, 0),
    semModelo: recusadas.filter((r) => r.motivo === 'sem modelo de máquina').length,
    comConflito: comConflito.size,
    modelos: Array.from(porModelo, ([modelo, total]) => ({ modelo, total })).sort((a, b) =>
      a.modelo.localeCompare(b.modelo, 'pt-BR', { numeric: true })
    ),
    outrasColunas: Array.from(outrasColunas.values()).filter((o) => !itens.has(o.serie)),
  };
}
