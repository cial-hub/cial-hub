import { strFromU8, unzipSync } from 'fflate';
import { empresaDaNota } from './lojas';
import { MaquinaNaNota, NotaLida, lerNota, maquinasDaNota } from './nfe';

// Lê várias NF-e de uma vez, soltas ou em ZIP, e separa o que é saída de máquina da CIAL.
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

export interface SaidaNaNota {
  serie: string;
  modelo: string;
  nota: Nota;
  empresa: string;
  // Outras notas de saída com a mesma série; vale a mais nova
  outras: string[];
}

export interface NotaFora {
  nome: string;
  motivo: string;
}

export interface Lote {
  saidas: SaidaNaNota[];
  fora: NotaFora[];
  // Notas de saída com máquina e sem o número de série escrito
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

// Saída que costuma voltar para a loja: a pessoa decide se dá baixa
export const costumaVoltar = (natureza: string) =>
  /conserto|reparo|demonstra|empr[eé]stimo|comodato|exposi|feira|dep[oó]sito|armaz|loca[cç]/i.test(natureza);

const MAQUINA =
  /\b(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)/i;
const RAIZES_DA_CIAL = ['00591651', '55442442'];

interface Resumida {
  nota: Nota;
  emitente: string;
  daNota: ReturnType<typeof empresaDaNota>;
  maquinas: MaquinaNaNota[];
  temMaquina: boolean;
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
    if (chave.length !== 44 || !numero || !data) {
      fora.push({ nome, motivo: 'Nota sem chave, número ou data' });
      return;
    }
    // A mesma nota duas vezes no ZIP conta uma só; se uma das cópias diz que não vale, fica ela
    if (notas.has(chave) && !semValor) return;
    notas.set(chave, {
      nota: { numero, chave, data, emissao, natureza, vendedor, semValor },
      emitente: lida.emitente,
      daNota: empresaDaNota(lida),
      maquinas: maquinasDaNota(lida, modelos),
      temMaquina: lida.itens.some((i) => MAQUINA.test(i.descricao)),
    });
  }

  function terminar(): Lote {
    const semSerie: string[] = [];
    const saidas = new Map<string, SaidaNaNota>();
    const novas = new Map<string, number>();
    // Devolução de cliente: a máquina vendida voltou. Vale a última volta.
    const voltas = new Map<string, Nota>();
    // Da mais antiga para a mais nova
    const quando = (n: Nota) => Date.parse(n.emissao) || Date.parse(n.data);
    const emOrdem = Array.from(notas.values()).sort(
      (a, b) => quando(a.nota) - quando(b.nota) || Number(a.nota.numero) - Number(b.nota.numero)
    );
    for (const { nota, emitente, daNota, maquinas, temMaquina } of emOrdem) {
      const nome = `NF ${nota.numero}`;
      const semValor = canceladas.has(nota.chave) ? 'Nota cancelada' : nota.semValor;
      if (semValor) {
        fora.push({ nome, motivo: semValor });
        continue;
      }
      if (!daNota) {
        const daCial = RAIZES_DA_CIAL.includes(emitente.slice(0, 8));
        if (daCial && maquinas.length) novas.set(emitente, (novas.get(emitente) ?? 0) + 1);
        fora.push({
          nome,
          motivo: daCial ? 'Empresa da CIAL que o site ainda não conhece' : 'Nenhuma empresa da CIAL na nota',
        });
        continue;
      }
      if (daNota.operacao !== 'Saída') {
        if (daNota.operacao === 'Entrada') maquinas.forEach((m) => voltas.set(m.serie, nota));
        fora.push({
          nome,
          motivo:
            daNota.operacao === 'Transferência'
              ? 'Transferência entre empresas da CIAL: use a aba Registrar'
              : 'Nota de entrada: use a aba Entrada por nota ou Registrar',
        });
        continue;
      }
      if (!maquinas.length) {
        if (temMaquina) semSerie.push(nome);
        else fora.push({ nome, motivo: 'Sem máquina STIHL com número de série' });
        continue;
      }
      for (const m of maquinas) {
        const anterior = saidas.get(m.serie);
        saidas.set(m.serie, {
          ...m,
          nota,
          empresa: daNota.empresa,
          outras: anterior ? [...anterior.outras, `NF ${anterior.nota.numero}`] : [],
        });
      }
    }
    // Vendida, devolvida e vendida de novo: vale a última venda. Se a volta foi depois, não há baixa.
    const lista = Array.from(saidas.values()).filter((s) => {
      const volta = voltas.get(s.serie);
      if (!volta || quando(volta) < quando(s.nota)) return true;
      fora.push({
        nome: `Série ${s.serie}, vendida na NF ${s.nota.numero} e de volta na NF ${volta.numero}`,
        motivo: 'Máquina que voltou depois da última venda',
      });
      return false;
    });
    const datas = emOrdem.map((n) => n.nota.data).sort();
    return {
      saidas: lista,
      fora,
      semSerie,
      empresasNovas: Array.from(novas, ([cnpj, total]) => ({ cnpj, notas: total })),
      notas: notas.size,
      de: datas[0] ?? '',
      ate: datas[datas.length - 1] ?? '',
    };
  }

  return { ler, terminar };
}
