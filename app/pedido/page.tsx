'use client';

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ChevronRight, Minus, Phone, Plus, Send, Wrench } from 'lucide-react';
import { UNIDADES, WHATSAPP_DA_LOJA, numeroWhatsApp } from '@/lib/orcamento';
import { supabase } from '@/lib/supabase';

// Página aberta ao cliente. O banco só entrega nome, número do desenho e código interno:
// preço, estoque e código do fabricante não chegam ao navegador.

interface Maquina {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
}

interface Ponto {
  id: string;
  peca_id: string;
  x: number;
  y: number;
  numero: string | null;
}

interface Vista {
  id: string;
  titulo: string;
  ordem: number;
  imagem_url: string;
  pontos: Ponto[];
}

interface Peca {
  id: string;
  nome: string;
  codigo: string | null;
}

interface MaquinaCompleta {
  nome: string;
  vistas: Vista[];
  pecas: Peca[];
}

interface Escolha {
  peca: Peca;
  quantidade: number;
  numero: string;
}

const CAMPO =
  'mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';
const ERRO_DE_CARGA = 'Não foi possível carregar. Confira a internet e abra a página de novo.';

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

  if (erro) return <p role="alert" className="text-red-700 text-center py-12">{ERRO_DE_CARGA}</p>;
  if (!maquinas) return <p className="text-slate-500 text-center py-12">Carregando máquinas...</p>;

  return (
    <>
      <h2 className="text-xl font-bold">Qual é a sua máquina?</h2>
      <p className="text-slate-600 text-sm mt-1 mb-4">
        Escolha o modelo e marque no desenho as peças que você precisa. A CIAL confere o estoque e
        responde com o orçamento.
      </p>
      <ul className="grid sm:grid-cols-2 gap-3">
        {maquinas.map((m) => (
          <li key={m.id}>
            <Link
              href={`/pedido?id=${m.id}`}
              className="bg-white border border-slate-200 hover:border-orange-300 rounded-xl p-4 flex items-center justify-between"
            >
              <span>
                <span className="block text-sm text-slate-600">
                  {m.marca} • {m.categoria}
                </span>
                <span className="block text-lg font-bold">{m.modelo}</span>
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function MontarPedido({ id }: { id: string }) {
  const [maquina, setMaquina] = useState<MaquinaCompleta | null>(null);
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [vistaId, setVistaId] = useState('');
  const [escolhas, setEscolhas] = useState<Escolha[]>([]);
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [unidade, setUnidade] = useState('');
  const [recado, setRecado] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [numeroPedido, setNumeroPedido] = useState<number | null>(null);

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

  // Uma linha por peça, com todos os números que ela tem neste desenho
  const linhas = useMemo(() => {
    const numeros = new Map<string, string[]>();
    for (const p of vista?.pontos ?? []) {
      const lista = numeros.get(p.peca_id) ?? [];
      if (p.numero && !lista.includes(p.numero)) lista.push(p.numero);
      numeros.set(p.peca_id, lista);
    }
    const comparar = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });
    return (maquina?.pecas ?? [])
      .filter((p) => numeros.has(p.id))
      .map((peca) => ({ peca, numero: numeros.get(peca.id)!.sort(comparar).join(', ') }))
      .sort((a, b) => comparar(a.numero || '\uffff', b.numero || '\uffff'));
  }, [maquina, vista]);

  if (situacao === 'carregando')
    return <p className="text-slate-500 text-center py-12">Carregando desenhos...</p>;
  if (situacao === 'erro')
    return <p role="alert" className="text-red-700 text-center py-12">{ERRO_DE_CARGA}</p>;
  if (!maquina) return <p className="text-slate-600 text-center py-12">Máquina não encontrada.</p>;

  const nomeDaMaquina = maquina.nome;
  const quantidadeDe = (pecaId: string) =>
    escolhas.find((e) => e.peca.id === pecaId)?.quantidade ?? 0;

  function mudar(peca: Peca, numero: string, delta: number) {
    setEscolhas((atuais) => {
      if (!atuais.some((e) => e.peca.id === peca.id))
        return delta > 0 ? [...atuais, { peca, numero, quantidade: 1 }] : atuais;
      return atuais
        .map((e) =>
          e.peca.id === peca.id ? { ...e, quantidade: Math.min(999, e.quantidade + delta) } : e
        )
        .filter((e) => e.quantidade > 0);
    });
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    if (!numeroWhatsApp(whatsapp)) return setErro('Confira o WhatsApp: digite o DDD e o número.');
    setErro('');
    setEnviando(true);
    const { data, error } = await supabase.rpc('pedido_enviar', {
      p_equipamento: id,
      p_unidade: unidade,
      p_nome: nome.trim(),
      p_whatsapp: whatsapp.trim(),
      p_recado: recado.trim() || null,
      p_itens: escolhas.map((x) => ({
        peca_id: x.peca.id,
        quantidade: x.quantidade,
        numero_desenho: x.numero || null,
      })),
    });
    setEnviando(false);
    if (error) {
      setErro('Não foi possível enviar. Tente de novo ou fale com a loja pelo WhatsApp.');
      return;
    }
    setNumeroPedido(data);
    window.scrollTo(0, 0);
  }

  function contador(peca: Peca, numero: string) {
    const qtd = quantidadeDe(peca.id);
    if (qtd === 0)
      return (
        <button
          type="button"
          onClick={() => mudar(peca, numero, 1)}
          aria-label={`Incluir ${peca.nome}`}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-semibold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"
        >
          <Plus className="w-4 h-4" />
          Incluir
        </button>
      );
    return (
      <span className="inline-flex items-center border border-slate-300 rounded-lg bg-white">
        <button
          type="button"
          onClick={() => mudar(peca, numero, -1)}
          aria-label={`Tirar uma unidade de ${peca.nome}`}
          className="p-2.5"
        >
          <Minus className="w-4 h-4" />
        </button>
        <span className="min-w-[1.75rem] text-center font-semibold">{qtd}</span>
        <button
          type="button"
          onClick={() => mudar(peca, numero, 1)}
          aria-label={`Mais uma unidade de ${peca.nome}`}
          className="p-2.5"
        >
          <Plus className="w-4 h-4" />
        </button>
      </span>
    );
  }

  if (numeroPedido !== null) {
    const itens = escolhas
      .map((x) => `${x.quantidade}x ${x.peca.codigo ? `Cód. ${x.peca.codigo} - ` : ''}${x.peca.nome}`)
      .join('\n');
    const texto = `Olá, CIAL ${unidade}! Fiz o pedido de orçamento nº ${numeroPedido} pelo catálogo.\n\n${nomeDaMaquina}\n${itens}\n\nNome: ${nome.trim()}`;
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center">
        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
        <h2 className="text-xl font-bold mt-3">Pedido nº {numeroPedido} enviado</h2>
        <p className="text-slate-600 mt-1">
          A loja vai conferir o estoque e responder no seu WhatsApp com o orçamento.
        </p>
        <a
          href={`https://wa.me/${WHATSAPP_DA_LOJA}?text=${encodeURIComponent(texto)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-3 rounded-lg"
        >
          <Phone className="w-4 h-4" />
          Avisar a loja no WhatsApp
        </a>
        <Link href="/pedido" className="block mt-4 text-sm font-medium text-slate-600">
          Pedir peças de outra máquina
        </Link>
      </div>
    );
  }

  return (
    <>
      <Link
        href="/pedido"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        Trocar de máquina
      </Link>
      <h2 className="text-2xl font-bold">{nomeDaMaquina}</h2>

      {!vista ? (
        <p className="text-slate-600 py-8">Os desenhos desta máquina ainda não estão prontos.</p>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-700 mt-4">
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
                const linha = linhas.find((l) => l.peca.id === ponto.peca_id);
                if (!linha) return null;
                return (
                  <button
                    key={ponto.id}
                    type="button"
                    onClick={() => mudar(linha.peca, linha.numero, 1)}
                    style={{ left: `${ponto.x}%`, top: `${ponto.y}%` }}
                    title={linha.peca.nome}
                    aria-label={`Nº ${ponto.numero}: incluir ${linha.peca.nome}`}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 ${
                      quantidadeDe(ponto.peca_id) > 0
                        ? 'border-emerald-600 bg-emerald-500/40'
                        : 'border-orange-500 bg-orange-400/10'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          <p className="text-xs text-slate-600 mt-2">
            Toque no número do desenho ou em Incluir. No celular, arraste o desenho para o lado.
          </p>

          <ul className="mt-3 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {linhas.map(({ peca, numero }) => (
              <li key={peca.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-10 shrink-0 text-center text-sm font-bold text-slate-600">
                  {numero || '—'}
                </span>
                <span className="flex-1 min-w-0 text-sm">
                  {peca.nome}
                  {peca.codigo && (
                    <span className="block text-xs text-slate-500">Cód. {peca.codigo}</span>
                  )}
                </span>
                {contador(peca, numero)}
              </li>
            ))}
          </ul>
        </>
      )}

      {escolhas.length > 0 && (
        <form
          id="pedido"
          onSubmit={enviar}
          className="mt-6 bg-white border border-slate-200 rounded-xl p-4 space-y-4"
        >
          <h3 className="text-lg font-bold">Seu pedido</h3>
          <ul className="divide-y divide-slate-100">
            {escolhas.map((x) => (
              <li key={x.peca.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm">{x.peca.nome}</span>
                {contador(x.peca, x.numero)}
              </li>
            ))}
          </ul>
          <label className="block text-sm font-medium text-slate-700">
            Seu nome
            <input
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className={CAMPO}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Seu WhatsApp, com DDD
            <input
              required
              type="tel"
              maxLength={25}
              autoComplete="tel-national"
              value={whatsapp}
              onChange={(e) => {
                setWhatsapp(e.target.value);
                setErro('');
              }}
              className={CAMPO}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Loja que vai atender
            <select
              required
              value={unidade}
              onChange={(e) => setUnidade(e.target.value)}
              className={CAMPO}
            >
              <option value="">Escolha...</option>
              {UNIDADES.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Recado para a loja (opcional)
            <textarea
              rows={2}
              maxLength={500}
              value={recado}
              onChange={(e) => setRecado(e.target.value)}
              placeholder="Ex.: não encontrei uma peça"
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
            className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold px-4 py-3 rounded-lg"
          >
            <Send className="w-4 h-4" />
            {enviando ? 'Enviando...' : 'Enviar pedido para a loja'}
          </button>
        </form>
      )}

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

function PedidoConteudo() {
  const id = useSearchParams().get('id');
  return id ? <MontarPedido key={id} id={id} /> : <EscolherMaquina />;
}

export default function PedidoPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <header className="bg-orange-600 text-white">
        <div className="max-w-3xl mx-auto px-4 py-5 flex items-center gap-3">
          <Wrench className="w-7 h-7 shrink-0" />
          <h1 className="text-xl font-bold tracking-tight">CIAL — Pedido de Peças</h1>
        </div>
      </header>
      <div className="max-w-3xl mx-auto px-4 py-6">
        <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
          <PedidoConteudo />
        </Suspense>
      </div>
    </main>
  );
}
