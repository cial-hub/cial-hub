// Marcas e tipos do catálogo saem do cadastro (tabela equipamentos): máquina de fabricante
// novo aparece sozinha na separação, sem mexer no código.

export interface Maquina {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
  descricao?: string | null;
  foto_capa_url?: string | null;
}

export interface Grupo {
  chave: string;
  nome: string;
  maquinas: Maquina[];
}

// Para comparar sem depender de acento, maiúscula ou espaço sobrando
export function normalizar(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function nomeDaMarca(marca: string) {
  return marca.replace(/\s+/g, ' ').trim().toUpperCase();
}

// Arquivos em public/marcas/. Chave: nome da marca em minúsculas, sem acento.
// Marca sem logo aparece só com o nome.
const LOGOS: Record<string, string> = {
  stihl: '/marcas/stihl.svg',
  branco: '/marcas/branco.svg',
};

export function logoDaMarca(marca: string): string | undefined {
  return LOGOS[normalizar(marca)];
}

function plural(palavra: string) {
  if (/ão$/.test(palavra)) return palavra.replace(/ão$/, 'ões');
  if (/[aeiou]l$/.test(palavra)) return palavra.replace(/l$/, 'is');
  if (/[rz]$/.test(palavra)) return `${palavra}es`;
  if (/[aeiouáéíóúãê]$/.test(palavra)) return `${palavra}s`;
  return palavra;
}

// "ROÇADEIRA " vira "Roçadeiras"; "CORTADOR DE GRAMA" vira "Cortadores de grama";
// "FERRAMENTA MULTIFUNCIONAL" vira "Ferramentas multifuncionais"
export function nomeDoTipo(categoria: string) {
  const palavras = categoria.replace(/\s+/g, ' ').trim().toLowerCase().split(' ');
  if (!palavras[0]) return 'Outros equipamentos';
  const ligacao = palavras.findIndex((p) => /^(de|do|da|dos|das|a|à|para|com|e)$/.test(p));
  const fim = ligacao === -1 ? palavras.length : ligacao;
  const nome = palavras.map((p, i) => (i < fim ? plural(p) : p)).join(' ');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

function agrupar(maquinas: Maquina[], nomear: (m: Maquina) => string): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const m of maquinas) {
    const nome = nomear(m);
    const chave = normalizar(nome);
    const grupo = grupos.get(chave) ?? { chave, nome, maquinas: [] };
    grupo.maquinas.push(m);
    grupos.set(chave, grupo);
  }
  return Array.from(grupos.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// Cerca de 80% do uso da CIAL: vem primeiro e já escolhida na tela inicial
const MARCA_PRINCIPAL = 'stihl';

const ehMarcaPrincipal = (marca: Grupo) => marca.chave === MARCA_PRINCIPAL;

export const agruparPorMarca = (maquinas: Maquina[]) =>
  agrupar(maquinas, (m) => nomeDaMarca(m.marca)).sort(
    (a, b) => Number(ehMarcaPrincipal(b)) - Number(ehMarcaPrincipal(a))
  );

// Para listas corridas, sem separação por marca: a marca principal vem antes das outras
export function principalPrimeiro<T extends { marca: string; modelo: string }>(maquinas: T[]) {
  const ordem = (m: T) => Number(normalizar(m.marca) !== MARCA_PRINCIPAL);
  return [...maquinas].sort(
    (a, b) =>
      ordem(a) - ordem(b) ||
      a.marca.localeCompare(b.marca, 'pt-BR') ||
      a.modelo.localeCompare(b.modelo, 'pt-BR', { numeric: true })
  );
}

// Dentro do tipo, MS 162 vem antes de MS 1000
export const agruparPorTipo = (maquinas: Maquina[]) =>
  agrupar(
    [...maquinas].sort((a, b) => a.modelo.localeCompare(b.modelo, 'pt-BR', { numeric: true })),
    (m) => nomeDoTipo(m.categoria)
  );

// Todas as palavras precisam aparecer; "ms162" também encontra "MS 162"
export function buscarMaquinas(maquinas: Maquina[], busca: string) {
  const palavras = normalizar(busca).split(' ');
  const junto = palavras.join('');
  return maquinas.filter((m) => {
    const texto = normalizar(`${m.marca} ${m.categoria} ${nomeDoTipo(m.categoria)} ${m.modelo}`);
    return (
      palavras.every((p) => texto.includes(p)) ||
      normalizar(m.modelo).replace(/ /g, '').includes(junto)
    );
  });
}

// Máquinas escolhidas pela CIAL para representar o tipo no botão
const MODELOS_DE_CAPA = ['ms 162', 'fs 161'];

// Sem a escolhida, vale a primeira máquina do tipo que tiver foto
export function fotoDoTipo(tipo: Grupo) {
  const comFoto = tipo.maquinas.filter((m) => m.foto_capa_url);
  const capa = comFoto.find((m) => MODELOS_DE_CAPA.includes(normalizar(m.modelo)));
  return (capa ?? comFoto[0])?.foto_capa_url;
}

export function linkDoCatalogo(pagina: string, marca?: string, tipo?: string) {
  const filtro = new URLSearchParams();
  if (marca) filtro.set('marca', normalizar(marca));
  if (tipo) filtro.set('tipo', normalizar(tipo));
  const texto = filtro.toString();
  return texto ? `${pagina}?${texto}` : pagina;
}
