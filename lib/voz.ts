// Reconhecimento de voz do próprio navegador (Chrome no Android e no computador, Safari no iPhone).
// Os tipos não vêm com o TypeScript.
interface Resultado {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

export interface Ouvinte {
  lang: string;
  maxAlternatives: number;
  onresult: ((e: Resultado) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

export function criarOuvinte(): Ouvinte | null {
  const janela = window as unknown as Record<string, (new () => Ouvinte) | undefined>;
  const Classe = janela.SpeechRecognition ?? janela.webkitSpeechRecognition;
  if (!Classe) return null;
  const ouvinte = new Classe();
  ouvinte.lang = 'pt-BR';
  ouvinte.maxAlternatives = 5;
  return ouvinte;
}

const NUMEROS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, meia: 6,
  sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14,
  quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30,
  quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100,
  cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600,
  setecentos: 700, oitocentos: 800, novecentos: 900,
};

// "três sete cinco", "375 842 029", "trezentos e setenta e cinco" e "375 milhões 842 mil e 29"
export function serieFalada(texto: string): string {
  const palavras = texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)[.,\s-]+(?=\d)/g, '$1 ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const grupos: string[] = [];
  let ligado = false; // a palavra anterior foi "e"
  let porExtenso = false; // o último grupo ainda aceita soma: "setenta" + "cinco"
  let milhares = false;
  for (const p of palavras) {
    if (p === 'e') {
      ligado = true;
      continue;
    }
    if (/^milh(ao|oes)$/.test(p) || p === 'mil') {
      // Falado como um número só: o que vem depois ocupa três casas
      milhares = true;
      grupos.push(p === 'mil' ? 'mil' : 'milhao');
      porExtenso = false;
    } else if (/^\d+$/.test(p)) {
      grupos.push(p);
      porExtenso = false;
    } else if (p in NUMEROS) {
      const valor = NUMEROS[p];
      const anterior = Number(grupos[grupos.length - 1]);
      const casa = anterior % 100 === 0 ? 100 : anterior % 10 === 0 ? 10 : 1;
      if (ligado && porExtenso && anterior > 0 && valor > 0 && valor < casa) {
        grupos[grupos.length - 1] = String(anterior + valor);
      } else {
        grupos.push(String(valor));
      }
      porExtenso = true;
    }
    ligado = false;
  }
  if (!milhares) return grupos.join('');
  let total = 0;
  let parte = 0;
  for (const g of grupos) {
    if (g === 'milhao' || g === 'mil') {
      total += (parte || 1) * (g === 'mil' ? 1e3 : 1e6);
      parte = 0;
    } else parte = parte ? Number(`${parte}${g}`) : Number(g);
  }
  return String(total + parte);
}

// Entre as opções que o navegador ouviu, fica a que tem o tamanho de uma série
export function escolherSerie(opcoes: string[], tamanho: number) {
  const series = opcoes.map(serieFalada).filter(Boolean);
  return series.find((s) => s.length === tamanho) ?? series[0] ?? '';
}

// Lê a resposta em voz alta para quem está com a máquina na mão
export function falar(texto: string) {
  if (!('speechSynthesis' in window)) return;
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(fala);
}
