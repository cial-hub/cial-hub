import { strFromU8, unzipSync } from 'fflate';
import { empresaDaNota } from './lojas';
import { NotaLida, lerNota, maquinasDaNota } from './nfe';

// Lê várias NF-e de uma vez, soltas ou em ZIP, e separa o que é saída de máquina da CIAL.
// Tudo no próprio aparelho: o ZIP não é enviado a lugar nenhum.

const MB = 1024 * 1024;
const MAIOR_XML = 5 * MB;
const MAIOR_TOTAL = 300 * MB;

export interface SaidaNaNota {
  serie: string;
  modelo: string;
  nota: NotaLida;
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
  notas: number;
}

interface Xml {
  nome: string;
  texto: string;
}

// O que não é XML (PDF do DANFE, imagens) é ignorado, mas contado para avisar quando só há isso
export function abrirZip(dados: Uint8Array, nome = '', dentro = false): { xmls: Xml[]; fora: NotaFora[] } {
  const fora: NotaFora[] = [];
  let total = 0;
  const partes = unzipSync(dados, {
    filter: (f) => {
      if (/(^|\/)(__MACOSX\/|\._)/.test(f.name) || f.name.endsWith('/')) return false;
      const xml = /\.xml$/i.test(f.name);
      if (!xml && !/\.zip$/i.test(f.name)) return false;
      if (xml && f.originalSize > MAIOR_XML) {
        fora.push({ nome: f.name, motivo: 'Arquivo grande demais para ser uma nota' });
        return false;
      }
      total += f.originalSize;
      if (total > MAIOR_TOTAL) throw new Error('grande');
      return true;
    },
  });
  const xmls: Xml[] = [];
  for (const [caminho, conteudo] of Object.entries(partes)) {
    if (/\.xml$/i.test(caminho)) {
      xmls.push({ nome: caminho, texto: strFromU8(conteudo) });
    } else if (dentro) {
      fora.push({ nome: caminho, motivo: 'ZIP dentro de outro ZIP: abra este à parte' });
    } else {
      try {
        const interno = abrirZip(conteudo, caminho, true);
        xmls.push(...interno.xmls);
        fora.push(...interno.fora);
      } catch {
        fora.push({ nome: caminho, motivo: 'Não consegui abrir este ZIP' });
      }
    }
  }
  return { xmls, fora };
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

export function lerLote(xmls: Xml[], modelos: string[]): Lote {
  const fora: NotaFora[] = [];
  const canceladas = new Set<string>();
  const notas = new Map<string, NotaLida>();
  for (const { nome, texto } of xmls) {
    const cancelada = chaveCancelada(texto);
    if (cancelada !== null) {
      if (cancelada) canceladas.add(cancelada);
      continue;
    }
    const nota = lerNota(texto);
    if (!nota) fora.push({ nome, motivo: 'Não é o XML de uma NF-e' });
    else if (nota.chave.length !== 44 || !nota.numero || !nota.data) {
      fora.push({ nome, motivo: 'Nota sem chave, número ou data' });
    }
    // A mesma nota duas vezes no ZIP conta uma só; se uma das cópias diz que não vale, fica ela
    else if (!notas.has(nota.chave) || nota.semValor) notas.set(nota.chave, nota);
  }

  const semSerie: string[] = [];
  const saidas = new Map<string, SaidaNaNota>();
  // Devolução de cliente no mesmo ZIP: a máquina vendida voltou
  const voltas = new Map<string, NotaLida>();
  // Da mais antiga para a mais nova
  const emOrdem = Array.from(notas.values()).sort(
    (a, b) => a.data.localeCompare(b.data) || Number(a.numero) - Number(b.numero)
  );
  for (const nota of emOrdem) {
    const nome = `NF ${nota.numero}`;
    const semValor = canceladas.has(nota.chave) ? 'Nota cancelada' : nota.semValor;
    if (semValor) {
      fora.push({ nome, motivo: semValor });
      continue;
    }
    const daNota = empresaDaNota(nota);
    if (!daNota) {
      fora.push({ nome, motivo: 'Nenhuma empresa da CIAL nesta nota' });
      continue;
    }
    const maquinas = maquinasDaNota(nota, modelos);
    if (daNota.operacao !== 'Saída') {
      if (daNota.operacao === 'Entrada') maquinas.forEach((m) => voltas.set(m.serie, nota));
      fora.push({
        nome,
        motivo:
          daNota.operacao === 'Transferência'
            ? `Transferência de ${daNota.empresa} para ${daNota.destino}: use a aba Registrar`
            : 'Nota de entrada: use a aba Entrada por nota ou Registrar',
      });
      continue;
    }
    if (!maquinas.length) {
      const temMaquina = nota.itens.some((i) => /\b(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)/i.test(i.descricao));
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
  const lista = Array.from(saidas.values()).filter((s) => {
    const volta = voltas.get(s.serie);
    if (!volta || volta.data < s.nota.data) return true;
    fora.push({
      nome: `Série ${s.serie}`,
      motivo: `Vendida na NF ${s.nota.numero} e devolvida na NF ${volta.numero}`,
    });
    return false;
  });
  return { saidas: lista, fora, semSerie, notas: notas.size };
}
