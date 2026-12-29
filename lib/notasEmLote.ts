import { strFromU8, unzipSync } from 'fflate';
import { empresaDaNota } from './lojas';
import { MaquinaNaNota, NotaLida, lerNota, maquinasDaNota } from './nfe';

// Lê várias NF-e de uma vez, soltas ou em ZIP, e separa as que movimentam máquina da CIAL.
// Tudo no próprio aparelho: o ZIP não é enviado a lugar nenhum.

const MB = 1024 * 1024;
const MAIOR_XML = 5 * MB;
// Dois anos de notas passam de centenas de MB abertas: abre um pedaço de cada vez
const POR_VEZ = 20 * MB;
const PROFUNDIDADE = 4;

// Só o que a tela usa: guardar milhares de notas inteiras pesaria no aparelho
export type Nota = Pick<
  NotaLida,
  'numero' | 'chave' | 'data' | 'emissao' | 'natureza' | 'vendedor' | 'semValor'
>;

// Uma máquina de uma nota. A operação vem do XML: quem emite, quem recebe e se é nota de entrada.
export interface ItemDoLote {
  operacao: 'Entrada' | 'Transferência' | 'Saída';
  serie: string;
  modelo: string;
  origem: string | null;
  destino: string | null;
  nota: Nota;
  // Compra na STIHL, que diz de forma segura o modelo de cada série
  daStihl: boolean;
}

export interface NotaFora {
  nome: string;
  motivo: string;
}

export interface Lote {
  // Da nota mais antiga para a mais nova
  itens: ItemDoLote[];
  fora: NotaFora[];
  // Chaves das notas canceladas: se alguma já foi registrada, dá para desfazer
  canceladas: string[];
  // Notas sem o protocolo de autorização da Sefaz no XML
  semProtocolo: string[];
  // Notas com máquina e sem o número de série escrito
  semSerie: string[];
  // CNPJ da CIAL que o site ainda não conhece, com quantas notas emitiu
  empresasNovas: { cnpj: string; notas: number }[];
  notas: number;
  de: string;
  ate: string;
}

// Deixa a tela respirar entre um pedaço e outro
const respirar = () => new Promise((ok) => setTimeout(ok));

// Chama aoLer para cada XML, em qualquer subpasta ou ZIP de dentro. O que não é XML (PDF do DANFE,
// imagens) é ignorado. Devolve os arquivos que não deu para ler.
export async function lerZip(
  dados: Uint8Array,
  aoLer: (nome: string, texto: string, feito: number) => void,
  nivel = 1,
  parte: [number, number] = [0, 1]
): Promise<NotaFora[]> {
  const fora: NotaFora[] = [];
  // Primeiro só a lista do que há dentro, sem abrir nada
  const pedacos: { inicio: number; fim: number; tamanho: number }[] = [];
  const querido = (f: { name: string; originalSize: number }) =>
    !/(^|\/)(__MACOSX\/|\._)/.test(f.name) &&
    (/\.zip$/i.test(f.name) || (/\.xml$/i.test(f.name) && f.originalSize <= MAIOR_XML));
  let n = 0;
  unzipSync(dados, {
    filter: (f) => {
      if (/\.xml$/i.test(f.name) && f.originalSize > MAIOR_XML) {
        fora.push({ nome: f.name, motivo: 'Arquivo grande demais para ser uma nota' });
      }
      if (/\.(rar|7z)$/i.test(f.name)) {
        fora.push({ nome: f.name, motivo: 'Arquivo RAR ou 7z: compacte em ZIP' });
      }
      if (querido(f)) {
        const ultimo = pedacos[pedacos.length - 1];
        if (ultimo && ultimo.tamanho + f.originalSize <= POR_VEZ && n - ultimo.inicio < 1000) {
          ultimo.fim = n + 1;
          ultimo.tamanho += f.originalSize;
        } else pedacos.push({ inicio: n, fim: n + 1, tamanho: f.originalSize });
      }
      n += 1;
      return false;
    },
  });
  for (const [p, { inicio, fim }] of Array.from(pedacos.entries())) {
    // Quanto do arquivo todo já foi, de 0 a 1
    const [de, largura] = [parte[0] + (parte[1] * p) / pedacos.length, parte[1] / pedacos.length];
    let i = 0;
    const abrir = (f: { name: string; originalSize: number }) => {
      const dentro = i >= inicio && i < fim;
      i += 1;
      return dentro && querido(f);
    };
    let partes: Record<string, Uint8Array>;
    try {
      partes = unzipSync(dados, { filter: abrir });
    } catch {
      // Um arquivo estragado não pode derrubar os outros: abre um por um
      partes = {};
      for (let alvo = inicio; alvo < fim; alvo += 1) {
        let k = 0;
        let atual = '';
        try {
          Object.assign(
            partes,
            unzipSync(dados, {
              filter: (f) => {
                const este = k === alvo && querido(f);
                k += 1;
                if (este) atual = f.name;
                return este;
              },
            })
          );
        } catch {
          fora.push({ nome: atual, motivo: 'Arquivo com defeito ou com senha dentro do ZIP' });
        }
      }
    }
    await respirar();
    const lista = Object.entries(partes);
    for (const [k, [caminho, conteudo]] of Array.from(lista.entries())) {
      const daqui: [number, number] = [de + (largura * k) / lista.length, largura / lista.length];
      if (/\.xml$/i.test(caminho)) {
        aoLer(caminho, strFromU8(conteudo), daqui[0]);
        if (k % 100 === 99) await respirar();
      } else if (nivel >= PROFUNDIDADE) {
        fora.push({ nome: caminho, motivo: 'ZIP dentro de muitos outros: abra este à parte' });
      } else {
        try {
          fora.push(...(await lerZip(conteudo, aoLer, nivel + 1, daqui)));
        } catch {
          fora.push({ nome: caminho, motivo: 'Não consegui abrir este ZIP' });
        }
      }
    }
  }
  return fora;
}

// XML do cancelamento, que costuma vir junto com as notas: devolve a chave da nota cancelada
export function chaveCancelada(xml: string) {
  if (!/<(\w+:)?(infEvento|infCanc|infInut)\b/.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const texto = (nome: string) => doc.getElementsByTagNameNS('*', nome)[0]?.textContent?.trim() ?? '';
  const cancela = ['110111', '110112'].includes(texto('tpEvento')) || /<(\w+:)?infCanc\b/.test(xml);
  if (!cancela) return '';
  // Pedido recusado pela Sefaz não cancela a nota
  const retornos = Array.from(doc.getElementsByTagNameNS('*', 'cStat')).map((c) => c.textContent?.trim() ?? '');
  if (retornos.length && !retornos.some((c) => ['101', '135', '136', '151', '155'].includes(c))) return '';
  return texto('chNFe');
}

// Máquina que entra ou sai por um tempo, ou que é do cliente: não muda o estoque sozinha
export const costumaVoltar = (natureza: string) =>
  /conserto|reparo|demonstra|empr[eé]stimo|comodato|exposi|feira|dep[oó]sito|armaz|loca[cç]/i.test(natureza);

// No começo da descrição: "CORRENTE PARA MOTOSSERRA" é peça
const MAQUINA =
  /^\s*(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)\b/i;
const RAIZES_DA_CIAL = ['00591651', '55442442'];
const RAIZ_DA_STIHL = '87235172';

interface Resumida {
  nota: Nota;
  emitente: string;
  daNota: ReturnType<typeof empresaDaNota>;
  maquinas: MaquinaNaNota[];
  temMaquina: boolean;
  protocolo: boolean;
}

export function novoLote(modelos: string[]) {
  const fora: NotaFora[] = [];
  const canceladas = new Set<string>();
  const notas = new Map<string, Resumida>();

  function ler(nome: string, texto: string) {
    const cancelada = chaveCancelada(texto);
    if (cancelada !== null) {
      if (cancelada) canceladas.add(cancelada);
      return;
    }
    const lida = lerNota(texto);
    if (!lida) {
      fora.push({ nome, motivo: 'Não é o XML de uma NF-e' });
      return;
    }
    const { numero, chave, data, emissao, natureza, vendedor, semValor } = lida;
    if (chave.length !== 44 || !/^\d+$/.test(numero) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      fora.push({ nome, motivo: 'Nota sem chave, número ou data' });
      return;
    }
    if (semValor && !/teste/i.test(semValor)) canceladas.add(chave);
    // A mesma nota duas vezes no ZIP conta uma só; se uma das cópias diz que não vale, fica ela
    if (notas.has(chave) && !semValor) return;
    notas.set(chave, {
      nota: { numero, chave, data, emissao, natureza, vendedor, semValor },
      emitente: lida.emitente,
      daNota: empresaDaNota(lida),
      maquinas: maquinasDaNota(lida, modelos),
      temMaquina: lida.itens.some((i) => MAQUINA.test(i.descricao)),
      protocolo: /<(\w+:)?infProt\b/.test(texto),
    });
  }

  function terminar(): Lote {
    const itens: ItemDoLote[] = [];
    const semSerie: string[] = [];
    const semProtocolo: string[] = [];
    const novas = new Map<string, number>();
    const quando = (n: Nota) => Date.parse(n.emissao) || Date.parse(n.data);
    const emOrdem = Array.from(notas.values()).sort(
      (a, b) => quando(a.nota) - quando(b.nota) || Number(a.nota.numero) - Number(b.nota.numero)
    );
    for (const { nota, emitente, daNota, maquinas, temMaquina, protocolo } of emOrdem) {
      const nome = `NF ${nota.numero}`;
      const semValor = canceladas.has(nota.chave) ? 'Nota cancelada ou não autorizada' : nota.semValor;
      if (semValor) {
        fora.push({ nome, motivo: semValor });
      } else if (!daNota) {
        const daCial = RAIZES_DA_CIAL.includes(emitente.slice(0, 8));
        if (daCial && maquinas.length) novas.set(emitente, (novas.get(emitente) ?? 0) + 1);
        fora.push({
          nome,
          motivo: daCial ? 'Empresa da CIAL que o site ainda não conhece' : 'Nenhuma empresa da CIAL na nota',
        });
      } else if (!maquinas.length) {
        if (temMaquina) semSerie.push(nome);
        else fora.push({ nome, motivo: 'Sem máquina STIHL com número de série' });
      } else if (daNota.operacao !== 'Transferência' && costumaVoltar(nota.natureza)) {
        fora.push({
          nome: `${nome}, ${nota.natureza}`,
          motivo: 'Conserto, demonstração ou empréstimo: se for de vez, use a aba Registrar',
        });
      } else {
        if (!protocolo) semProtocolo.push(nome);
        const { operacao, empresa, destino } = daNota;
        for (const { serie, modelo } of maquinas) {
          itens.push({
            operacao,
            serie,
            modelo,
            origem: operacao === 'Entrada' ? null : empresa,
            destino: operacao === 'Entrada' ? empresa : destino || null,
            nota,
            daStihl: emitente.startsWith(RAIZ_DA_STIHL),
          });
        }
      }
    }
    const datas = emOrdem.map((n) => n.nota.data).sort();
    return {
      itens,
      fora,
      canceladas: Array.from(canceladas),
      semProtocolo,
      semSerie,
      empresasNovas: Array.from(novas, ([cnpj, total]) => ({ cnpj, notas: total })),
      notas: notas.size,
      de: datas[0] ?? '',
      ate: datas[datas.length - 1] ?? '',
    };
  }

  return { ler, terminar };
}
