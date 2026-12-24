'use client';

import { ReactNode, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronRight, Search, Wrench } from 'lucide-react';
import {
  Grupo,
  Maquina,
  agruparPorMarca,
  agruparPorTipo,
  buscarMaquinas,
  fotoDoTipo,
  linkDoCatalogo,
  logoDaMarca,
} from '@/lib/catalogo';

interface Props {
  maquinas: Maquina[];
  // Página onde o catálogo está: '/' na equipe, '/solicitar-orcamento' no cliente
  pagina: string;
  // Página que abre a máquina, com ?id=
  destino: string;
  chamada: string;
}

const GRADE = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2';

function quantas(n: number) {
  return n === 1 ? '1 máquina' : `${n} máquinas`;
}

// Marca e tipo ficam no endereço da página: o "voltar" do navegador mantém a escolha.
export default function CatalogoDeMaquinas({ maquinas, pagina, destino, chamada }: Props) {
  const parametros = useSearchParams();
  const [busca, setBusca] = useState('');

  const marcas = agruparPorMarca(maquinas);
  const buscando = busca.trim() !== '';
  // A busca olha o catálogo inteiro, seja qual for a marca ou o tipo escolhido
  // Sem escolha, abre a primeira, que é a marca principal
  const marca = buscando
    ? undefined
    : marcas.find((m) => m.chave === parametros.get('marca')) ?? marcas[0];
  const daMarca = marca?.maquinas ?? maquinas;
  const tipos = agruparPorTipo(daMarca);
  // Os tipos são pastas: os modelos só aparecem depois de abrir uma
  const tipo = buscando ? undefined : tipos.find((t) => t.chave === parametros.get('tipo'));
  const encontradas = buscando ? buscarMaquinas(maquinas, busca) : [];

  function opcao(
    texto: string,
    total: number,
    ativa: boolean,
    href: string,
    forma: string,
    logo?: string
  ) {
    // A logo precisa do fundo branco: o botão escolhido ganha contorno em vez de ficar escuro
    const escuro = ativa && !logo;
    const cores = escuro
      ? 'bg-slate-900 border-slate-900 text-white'
      : ativa
        ? 'bg-white border-slate-900 ring-2 ring-slate-900 text-slate-800'
        : 'bg-white border-slate-300 text-slate-800 hover:border-orange-500 hover:text-orange-700';
    return (
      <li key={href}>
        <Link
          href={href}
          scroll={false}
          onClick={() => setBusca('')}
          aria-current={ativa ? 'true' : undefined}
          className={`flex items-center justify-between gap-3 rounded-lg border font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 ${forma} ${cores}`}
        >
          {logo ? <img src={logo} alt={texto} className="h-10 max-w-[9rem] object-contain" /> : texto}
          <span className={`text-sm font-normal ${escuro ? 'text-slate-300' : 'text-slate-500'}`}>
            {total}
          </span>
        </Link>
      </li>
    );
  }

  // O mesmo quadrado serve para a pasta e para a máquina dentro dela
  function quadrado(href: string, nome: string, foto?: string | null, rodape?: ReactNode) {
    return (
      <li key={href}>
        <Link
          href={href}
          className="h-full flex flex-col rounded-lg border border-slate-300 bg-white p-3 font-semibold text-slate-800 transition hover:border-orange-500 hover:text-orange-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
        >
          <span className="h-28 sm:h-36 flex items-center justify-center">
            {foto ? (
              <img src={foto} alt="" className="max-h-full max-w-full object-contain" />
            ) : (
              <Wrench className="w-10 h-10 text-slate-300" />
            )}
          </span>
          <span className="mt-3 flex items-center justify-between gap-2">
            {nome}
            {rodape}
          </span>
        </Link>
      </li>
    );
  }

  const pasta = (t: Grupo) =>
    quadrado(
      linkDoCatalogo(pagina, marca?.chave, t.chave),
      t.nome,
      fotoDoTipo(t),
      <span className="text-sm font-normal text-slate-500">{t.maquinas.length}</span>
    );

  function maquinaDaPasta(m: Maquina) {
    const href = `${destino}?id=${m.id}`;
    const seta = <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />;
    if (m.foto_capa_url) return quadrado(href, m.modelo, m.foto_capa_url, seta);
    // Sem foto cadastrada, só o nome e a chamada, sem desenho no lugar
    return (
      <li key={href}>
        <Link
          href={href}
          className="group h-full flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white p-3 transition hover:border-orange-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
        >
          <span className="min-w-0">
            <span className="block text-xl font-bold group-hover:text-orange-700">{m.modelo}</span>
            <span className="block mt-1 text-sm text-orange-700">{chamada}</span>
          </span>
          {seta}
        </Link>
      </li>
    );
  }

  return (
    <>
      <div className="relative">
        <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3.5" />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          aria-label="Buscar máquina"
          placeholder="Buscar por modelo, marca ou tipo"
          className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
      </div>

      <nav aria-label="Marcas" className="mt-6">
        <h2 className="text-lg font-bold mb-2">Marca</h2>
        <ul className="flex flex-wrap gap-2">
          {marcas.map((m) =>
            opcao(
              m.nome,
              m.maquinas.length,
              m === marca,
              linkDoCatalogo(pagina, m.chave),
              'h-14 px-4',
              logoDaMarca(m.nome)
            )
          )}
        </ul>
      </nav>

      {/* Na busca, o resultado vem logo abaixo, de todas as marcas */}
      {!buscando && !tipo && (
        <nav aria-label="Tipos de equipamento" className="mt-6">
          <h2 className="text-lg font-bold mb-2">Equipamento</h2>
          <ul className={GRADE}>{tipos.map(pasta)}</ul>
        </nav>
      )}

      {tipo && (
        <section aria-label={tipo.nome} className="mt-6">
          <Link
            href={linkDoCatalogo(pagina, marca?.chave)}
            className="inline-flex items-center gap-1.5 py-1 text-sm font-medium text-slate-600 hover:text-orange-600"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar para os equipamentos
          </Link>
          <h2 className="text-2xl font-bold mt-1">{tipo.nome}</h2>
          <p className="text-sm text-slate-600 mb-3">
            {quantas(tipo.maquinas.length)}. Clique no modelo para abrir.
          </p>
          <ul className={GRADE}>{tipo.maquinas.map(maquinaDaPasta)}</ul>
        </section>
      )}

      <div aria-live="polite" className="mt-8">
        {buscando && (
          <p className="text-sm text-slate-600">
            {encontradas.length === 0
              ? `Nenhuma máquina encontrada para “${busca.trim()}”. Confira o modelo ou escolha a marca acima.`
              : `${quantas(encontradas.length)} para “${busca.trim()}”`}
          </p>
        )}
      </div>

      {agruparPorMarca(encontradas).map((m) => (
        <section key={m.chave} aria-label={m.nome} className="mb-10">
          <h2 className="text-2xl font-bold border-b-2 border-orange-600 pb-2">{m.nome}</h2>
          {agruparPorTipo(m.maquinas).map((t) => (
            <div key={t.chave} className="mt-5">
              <h3 className="text-lg font-semibold text-slate-700 mb-3">{t.nome}</h3>
              <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {t.maquinas.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`${destino}?id=${item.id}`}
                      className="group h-full bg-white rounded-xl border border-slate-200 hover:border-orange-500 p-4 flex items-center gap-4 transition"
                    >
                      {item.foto_capa_url && (
                        <img
                          src={item.foto_capa_url}
                          alt=""
                          className="w-24 h-24 object-contain shrink-0"
                        />
                      )}
                      <span className="flex-1 min-w-0">
                        <span className="block text-xl font-bold group-hover:text-orange-700">
                          {item.modelo}
                        </span>
                        {item.descricao && (
                          <span className="block text-sm text-slate-600 line-clamp-2">
                            {item.descricao}
                          </span>
                        )}
                        <span className="block mt-1 text-sm text-orange-700">{chamada}</span>
                      </span>
                      <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-orange-600 shrink-0" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
