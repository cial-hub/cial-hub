export interface Destino {
  id: string;
  nome: string;
  endereco: string;
  cnpj: string | null;
  lat: number | null;
  lng: number | null;
}

export type SituacaoDaParada = 'pendente' | 'entregue' | 'nao_entregue';

export interface Parada {
  id: string;
  nome: string;
  endereco: string;
  lat: number | null;
  lng: number | null;
  nota: string | null;
  chave: string | null;
  observacao: string | null;
  ordem: number;
  situacao: SituacaoDaParada;
  marcada_em: string | null;
}

export interface Rota {
  id: string;
  dia: string;
  situacao: 'montagem' | 'em_andamento' | 'encerrada';
  saida_id: string | null;
  chegada_id: string | null;
  lat: number | null;
  lng: number | null;
  precisao_m: number | null;
  posicao_em: string | null;
}

// Lojas que montam a rota; a regra de verdade está no banco (pode_montar_rota)
export const LOJAS_QUE_MONTAM = ['Distribuidora', 'Taguatinga'];

type Ponto = [number, number];
type ComPosicao = { lat: number | null; lng: number | null };

export const posicao = (o?: ComPosicao | null): Ponto | null =>
  o && o.lat !== null && o.lng !== null ? [o.lat, o.lng] : null;

// Aceita "-15.82, -48.05" ou um link do mapa que traga as coordenadas
export function lerPosicao(texto: string): Ponto | null {
  const m = texto.match(/(-?\d{1,2}\.\d+)\s*(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// Distância em linha reta, em km
export function distancia(a: Ponto, b: Ponto) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b[0] - a[0]) * r) / 2) ** 2 +
    Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Ordem mais curta entre a saída e a chegada. Paradas sem posição vão para o fim.
export function melhorOrdem<T extends ComPosicao>(paradas: T[], saida: Ponto | null, chegada: Ponto | null): T[] {
  const com = paradas.filter((p) => posicao(p));
  const sem = paradas.filter((p) => !posicao(p));
  const custo = (lista: T[]) => {
    const pontos = [saida, ...lista.map(posicao), chegada].filter((p): p is Ponto => p !== null);
    let total = 0;
    for (let i = 1; i < pontos.length; i++) total += distancia(pontos[i - 1], pontos[i]);
    // Nos empates, começa pela parada mais perto da saída
    return total + (saida && lista.length ? distancia(saida, posicao(lista[0])!) * 1e-6 : 0);
  };

  let melhor = com;
  if (com.length <= 8) {
    let menor = custo(com);
    const testar = (feitas: T[], resto: T[]) => {
      if (!resto.length) {
        const c = custo(feitas);
        if (c < menor - 1e-9) [melhor, menor] = [feitas, c];
        return;
      }
      resto.forEach((p, i) => testar([...feitas, p], resto.filter((_, j) => j !== i)));
    };
    testar([], com);
  } else {
    // Muitas paradas: parte da ordem atual e desfaz os cruzamentos
    for (let mudou = true; mudou; ) {
      mudou = false;
      for (let i = 0; i < melhor.length - 1; i++) {
        for (let j = i + 1; j < melhor.length; j++) {
          const nova = [...melhor.slice(0, i), ...melhor.slice(i, j + 1).reverse(), ...melhor.slice(j + 1)];
          if (custo(nova) < custo(melhor) - 1e-9) {
            melhor = nova;
            mudou = true;
          }
        }
      }
    }
  }
  return [...melhor, ...sem];
}

export function linkDoMapa(destino: string) {
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', travelmode: 'driving', destination: destino })}`;
}

export interface Nota {
  nome: string;
  endereco: string;
  cnpj: string | null;
  nota: string;
  chave: string | null;
}

// Lê o XML da NF-e. O endereço é o do destinatário, ou o local de entrega quando a nota traz um.
export async function lerNota(arquivo: File): Promise<Nota> {
  const bytes = await arquivo.arrayBuffer();
  let texto = new TextDecoder().decode(bytes);
  if (/encoding=["']iso-8859-1/i.test(texto.slice(0, 200))) texto = new TextDecoder('iso-8859-1').decode(bytes);
  const xml = new DOMParser().parseFromString(texto, 'text/xml');
  if (xml.querySelector('parsererror')) throw new Error('não é um XML válido');
  const achar = (em: Element | Document | undefined, nome: string) => em?.getElementsByTagNameNS('*', nome)[0];
  const ler = (em: Element | undefined, nome: string) => achar(em, nome)?.textContent?.trim() ?? '';

  const nota = achar(xml, 'infNFe');
  const destinatario = achar(nota, 'dest');
  const entrega = achar(nota, 'entrega');
  const local = entrega ?? achar(destinatario, 'enderDest');
  if (!nota || !destinatario || !local) throw new Error('não é uma NF-e com endereço de entrega');
  const juntar = (partes: string[], meio: string) => partes.filter(Boolean).join(meio);
  return {
    nome: ler(entrega, 'xNome') || ler(destinatario, 'xNome'),
    endereco: juntar(
      [
        juntar([ler(local, 'xLgr'), ler(local, 'nro')], ', '),
        ler(local, 'xBairro'),
        juntar([ler(local, 'xMun'), ler(local, 'UF')], ' - '),
        ler(local, 'CEP').replace(/^(\d{5})(\d{3})$/, '$1-$2'),
      ],
      ', '
    ),
    cnpj: ler(entrega, 'CNPJ') || ler(destinatario, 'CNPJ') || null,
    nota: ler(achar(nota, 'ide'), 'nNF'),
    chave: nota.getAttribute('Id')?.replace(/^NFe/, '') || null,
  };
}

export const horaDe = (data: string) =>
  new Date(data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
