'use client';

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Plus, Send } from 'lucide-react';
import CampoQuantidade from '@/components/CampoQuantidade';
import CatalogoDeMaquinas from '@/components/CatalogoDeMaquinas';
import { Maquina } from '@/lib/catalogo';
import { useLoja } from '@/lib/lojas';
import { lerLinhasDoWhatsApp } from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

// Usa o mesmo catálogo aberto ao cliente (pedido_maquinas e pedido_maquina): sem preço nem saldo.

interface Peca {
  id: string;
  nome: string;
  codigo: string | null;
}

interface Vista {
  id: string;
  titulo: string;
  ordem: number;
  imagem_url: string;
  pontos: { id: string; peca_id: string; x: number; y: number; numero: string | null }[];
}

interface Escolha {
  peca: Peca;
  quantidade: number;
}

type Mudar = (peca: Peca, quantidade: number) => void;

const PAGINA = '/pedidos-das-filiais/novo';
const CAMPO =
  'mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';
const ERRO_DE_CARGA = 'Não foi possível carregar. Confira a internet e abra a página de novo.';

function Contador({ peca, quantidade, mudar }: { peca: Peca; quantidade: number; mudar: Mudar }) {
  if (quantidade > 0)
    return (
      <CampoQuantidade
        nome={peca.nome}
        quantidade={quantidade}
        aoMudar={(nova) => mudar(peca, nova)}
      />
    );
  return (
    <button
      type="button"
      onClick={() => mudar(peca, 1)}
      aria-label={`Incluir ${peca.nome}`}
      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-semibold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"
    >
      <Plus className="w-4 h-4" />
      Incluir
    </button>
  );
}

function EscolherMaquina() {
  const [maquinas, setMaquinas] = useState<Maquina[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    async function carregar() {
      const resposta = await supabase?.rpc('pedido_maquinas');
      if (resposta?.data) setMaquinas(resposta.data);
      else setErro(true);
    }
    carregar();
  }, []);

  if (erro) return <p role="alert" className="text-red-700 py-8">{ERRO_DE_CARGA}</p>;
  if (!maquinas) return <p className="text-slate-500 py-8">Carregando máquinas...</p>;
  return (
    <CatalogoDeMaquinas
      maquinas={maquinas}
      pagina={PAGINA}
      destino={PAGINA}
      chamada="Escolher as peças"
    />
  );
}

function PecasDaMaquina({
  id,
  quantidadeDe,
  mudar,
}: {
  id: string;
  quantidadeDe: (pecaId: string) => number;
  mudar: Mudar;
}) {
  const [maquina, setMaquina] = useState<{ nome: string; vistas: Vista[]; pecas: Peca[] } | null>(
    null
  );
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [vistaId, setVistaId] = useState('');

  useEffect(() => {
    async function carregar() {
      const resposta = await supabase?.rpc('pedido_maquina', { p_equipamento: id });
      if (!resposta || resposta.error) return setSituacao('erro');
      setMaquina(resposta.data);
      setVistaId(resposta.data?.vistas[0]?.id ?? '');
      setSituacao('pronto');
    }
    carregar();
  }, [id]);

  const vista = maquina?.vistas.find((v) => v.id === vistaId);
  const linhas = useMemo(() => {
    const comparar = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });
    return (maquina?.pecas ?? [])
      .map((peca) => ({
        peca,
        pontos: (vista?.pontos ?? []).filter((p) => p.peca_id === peca.id),
      }))
      .filter((l) => l.pontos.length > 0)
      .map(({ peca, pontos }) => ({
        peca,
        numero: Array.from(new Set(pontos.flatMap((p) => (p.numero ? [p.numero] : []))))
          .sort(comparar)
          .join(', '),
      }))
      .sort((a, b) => comparar(a.numero || '\uffff', b.numero || '\uffff'));
  }, [maquina, vista]);

  if (situacao === 'carregando') return <p className="text-slate-500 py-8">Carregando desenhos...</p>;
  if (situacao === 'erro') return <p role="alert" className="text-red-700 py-8">{ERRO_DE_CARGA}</p>;
  if (!maquina) return <p className="text-slate-600 py-8">Máquina não encontrada.</p>;

  return (
    <>
      <Link
        href={PAGINA}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-3"
      >
        <ArrowLeft className="w-4 h-4" />
        Trocar de máquina (as peças escolhidas continuam no pedido)
      </Link>
      <h2 className="text-2xl font-bold">{maquina.nome}</h2>
      {!vista ? (
        <p className="text-slate-600 py-8">Os desenhos desta máquina ainda não estão prontos.</p>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-700 mt-3">
            Parte da máquina
            <select value={vistaId} onChange={(e) => setVistaId(e.target.value)} className={CAMPO}>
              {maquina.vistas.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.ordem}. {v.titulo}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-3 bg-white border border-slate-200 rounded-xl p-2 overflow-auto">
            <div className="relative w-full min-w-[640px]">
              <img src={vista.imagem_url} alt={vista.titulo} className="w-full h-auto block" />
              {vista.pontos.map((ponto) => {
                const peca = maquina.pecas.find((p) => p.id === ponto.peca_id);
                if (!peca) return null;
                const quantidade = quantidadeDe(peca.id);
                return (
                  <button
                    key={ponto.id}
                    type="button"
                    onClick={() => mudar(peca, Math.max(1, quantidade))}
                    style={{ left: `${ponto.x}%`, top: `${ponto.y}%` }}
                    title={peca.nome}
                    aria-label={`Nº ${ponto.numero}: incluir ${peca.nome}`}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 ${
                      quantidade > 0
                        ? 'border-emerald-600 bg-emerald-500/40'
                        : 'border-orange-500 bg-orange-400/10'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          <ul className="mt-3 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {linhas.map(({ peca, numero }) => (
              <li key={peca.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-10 shrink-0 text-center text-sm font-bold text-slate-600">
                  {numero || '—'}
                </span>
                <span className="flex-1 min-w-0 text-sm">
                  {peca.nome}
                  {peca.codigo && (
                    <span className="block text-xs text-slate-500">Infopoint {peca.codigo}</span>
                  )}
                </span>
                <Contador peca={peca} quantidade={quantidadeDe(peca.id)} mudar={mudar} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function NovoPedido() {
  const id = useSearchParams().get('id');
  const loja = useLoja();
  // Fica nesta tela enquanto a pessoa troca de máquina
  const [escolhas, setEscolhas] = useState<Escolha[]>([]);
  const [codigos, setCodigos] = useState('');
  const [quem, setQuem] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [numero, setNumero] = useState<number | null>(null);

  const quantidadeDe = (pecaId: string) =>
    escolhas.find((e) => e.peca.id === pecaId)?.quantidade ?? 0;

  const mudar: Mudar = (peca, quantidade) =>
    setEscolhas((atuais) =>
      atuais.some((e) => e.peca.id === peca.id)
        ? atuais
            .map((e) => (e.peca.id === peca.id ? { ...e, quantidade } : e))
            .filter((e) => e.quantidade > 0)
        : [...atuais, { peca, quantidade }]
    );

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    const { itens, erros } = lerLinhasDoWhatsApp(codigos);
    if (erros.length > 0) return setErro(`Falta "= quantidade" em: ${erros.join('; ')}`);
    if (itens.length + escolhas.length === 0) return setErro('Escolha pelo menos uma peça.');
    setErro('');
    setEnviando(true);
    const { data, error } = await supabase.rpc('pedido_interno_criar', {
      p_canal: 'catalogo',
      p_loja: loja,
      p_quem: quem.trim(),
      p_observacao: observacao,
      p_itens: [
        ...escolhas.map((x) => ({ peca_id: x.peca.id, quantidade: x.quantidade })),
        ...itens,
      ],
    });
    setEnviando(false);
    if (error) return setErro('Não foi possível enviar. Confira a internet e tente de novo.');
    setNumero(data);
    window.scrollTo(0, 0);
  }

  if (numero !== null)
    return (
      <p role="status" className="bg-white border border-emerald-300 rounded-xl p-6 text-emerald-900">
        Pedido nº {numero} enviado para a Matriz.{' '}
        <Link href="/pedidos-das-filiais" className="font-semibold underline">
          Acompanhar
        </Link>
      </p>
    );

  return (
    <>
      {id ? (
        <PecasDaMaquina key={id} id={id} quantidadeDe={quantidadeDe} mudar={mudar} />
      ) : (
        <EscolherMaquina />
      )}
      <form
        id="pedido"
        onSubmit={enviar}
        className="mt-6 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
      >
        <h2 className="text-lg font-bold">Pedido da loja {loja}</h2>
        <ul className="divide-y divide-slate-100">
          {escolhas.map((x) => (
            <li key={x.peca.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm">{x.peca.nome}</span>
              <Contador peca={x.peca} quantidade={x.quantidade} mudar={mudar} />
            </li>
          ))}
        </ul>
        <label className="block text-xs font-medium text-slate-700">
          Já sabe o código? Uma peça por linha: código = quantidade
          <textarea
            rows={3}
            value={codigos}
            onChange={(e) => setCodigos(e.target.value)}
            placeholder={'1129 121 4800 = 5\n90222570 = 2'}
            className={`${CAMPO} font-mono`}
          />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Quem está pedindo
          <input
            required
            pattern=".*\S.*"
            maxLength={80}
            value={quem}
            onChange={(e) => setQuem(e.target.value)}
            className={CAMPO}
          />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Observação (opcional)
          <input
            maxLength={500}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            className={CAMPO}
          />
        </label>
        {erro && (
          <p role="alert" className="text-sm text-red-700">
            {erro}
          </p>
        )}
        <button
          type="submit"
          disabled={enviando}
          className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold py-3 rounded-lg text-sm transition"
        >
          <Send className="w-4 h-4" />
          {enviando ? 'Enviando...' : 'Enviar pedido para a Matriz'}
        </button>
      </form>
      {escolhas.length > 0 && (
        <a
          href="#pedido"
          className="fixed bottom-4 right-4 bg-slate-900 text-white font-semibold text-sm px-4 py-3 rounded-lg shadow-lg"
        >
          Ver pedido ({escolhas.reduce((soma, x) => soma + x.quantidade, 0)})
        </a>
      )}
    </>
  );
}

export default function NovoPedidoPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold tracking-tight">Novo pedido para a Matriz</h1>
          <Link href="/pedidos-das-filiais" className="text-sm font-semibold underline">
            Ver pedidos
          </Link>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-4 py-6">
        <Suspense fallback={<p className="text-slate-500 py-8">Carregando...</p>}>
          <NovoPedido />
        </Suspense>
      </div>
    </main>
  );
}
