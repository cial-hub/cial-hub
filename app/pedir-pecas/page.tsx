'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Plus, Send } from 'lucide-react';
import CatalogoDeMaquinas from '@/components/CatalogoDeMaquinas';
import Logo from '@/components/Logo';
import AcompanharPedido from '@/components/pedidos/AcompanharPedido';
import PecasDaMaquina, {
  Contador,
  DadosDaPeca,
  Escolha,
  Mudar,
} from '@/components/pedidos/PecasDaMaquina';
import RecorteDoDesenho from '@/components/pedidos/RecorteDoDesenho';
import { Maquina } from '@/lib/catalogo';
import { LOJAS } from '@/lib/lojas';
import { FINALIDADES, Finalidade } from '@/lib/pedidosInternos';
import { guardar, guardarQuemPede, ler, lerQuemPede } from '@/lib/pedidosDoAparelho';
import { supabase } from '@/lib/supabase';

// Pedido de peças para quem não tem a senha da loja. Não mostra preço nem estoque e não
// passa por orçamento nem OS: cai no painel /pedidos-de-pecas, que cruza com o estoque.

const PAGINA = '/pedir-pecas';
const CAMPO =
  'mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500';
const CHAVE_PEDIDOS = 'cial-meus-pedidos';
// Pedido ainda não enviado: vale enquanto a aba estiver aberta
const CHAVE_RASCUNHO = 'cial-pedido-aberto';
// Pedido já enviado que vai receber as peças escolhidas, no lugar de criar outro
const CHAVE_ACRESCENTAR = 'cial-acrescentar';

interface PedidoGuardado {
  id: string;
  numero: number;
}

function Voltar({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
    >
      <ArrowLeft className="w-4 h-4" />
      {children}
    </Link>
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

  if (erro)
    return (
      <p role="alert" className="text-red-700 text-center py-12">
        Não foi possível carregar. Confira a internet e abra a página de novo.
      </p>
    );
  if (!maquinas) return <p className="text-slate-500 text-center py-12">Carregando máquinas...</p>;
  return (
    <CatalogoDeMaquinas
      maquinas={maquinas}
      pagina={PAGINA}
      destino={PAGINA}
      chamada="Escolher as peças"
    />
  );
}

function PorCodigo({ mudar }: { mudar: Mudar }) {
  const [codigo, setCodigo] = useState('');

  function incluir(e: FormEvent) {
    e.preventDefault();
    const texto = codigo.trim();
    if (texto.length < 2) return;
    mudar(
      {
        chave: texto.toUpperCase(),
        nome: texto,
        codigo: null,
        fabricante: null,
        endereco: null,
        estoque: null,
        digitada: true,
        equipamentoId: null,
        maquina: null,
        numero: null,
        desenho: null,
      },
      1
    );
    setCodigo('');
  }

  return (
    <form onSubmit={incluir} className="mt-6 bg-white border border-slate-200 rounded-xl p-4">
      <label className="block text-sm font-medium text-slate-700">
        Já sabe o código ou não achou a peça no desenho?
        <span className="mt-1 flex gap-2">
          <input
            maxLength={60}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="Digite o código ou o nome da peça"
            className={`${CAMPO} mt-0 min-w-0`}
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-4 rounded-lg text-sm font-semibold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"
          >
            <Plus className="w-4 h-4" />
            Incluir
          </button>
        </span>
      </label>
    </form>
  );
}

function PedirPecas() {
  const router = useRouter();
  const parametros = useSearchParams();
  const id = parametros.get('id');
  const acompanhar = parametros.get('pedido');
  const pedidoParaAcrescentar = parametros.get('acrescentar');
  // Fica nesta tela enquanto a pessoa troca de máquina
  const [escolhas, setEscolhas] = useState<Escolha[]>([]);
  const [acrescentar, setAcrescentar] = useState<PedidoGuardado | null>(null);
  const [rascunhoLido, setRascunhoLido] = useState(false);
  const [finalidade, setFinalidade] = useState<Finalidade | ''>('');
  const [loja, setLoja] = useState('');
  const [quem, setQuem] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [meusPedidos, setMeusPedidos] = useState<PedidoGuardado[]>([]);

  useEffect(() => {
    setMeusPedidos(ler<PedidoGuardado[]>(CHAVE_PEDIDOS, []));
    const salvo = lerQuemPede();
    setLoja(salvo.loja);
    setQuem(salvo.quem);
    setEscolhas(ler<Escolha[]>(CHAVE_RASCUNHO, [], sessionStorage));
    setAcrescentar(ler<PedidoGuardado | null>(CHAVE_ACRESCENTAR, null, sessionStorage));
    setRascunhoLido(true);
  }, []);

  // Voltar para a tela principal não perde as peças escolhidas
  useEffect(() => {
    if (rascunhoLido) guardar(CHAVE_RASCUNHO, escolhas, sessionStorage);
  }, [rascunhoLido, escolhas]);

  useEffect(() => {
    if (!pedidoParaAcrescentar) return;
    async function abrir(pedido: string) {
      const resposta = await supabase?.rpc('pedido_acompanhar', { p_id: pedido });
      if (resposta?.data) receberPecas({ id: pedido, numero: resposta.data.numero });
      else setErro('Não foi possível abrir o pedido. Volte e tente de novo.');
      // Sai do endereço para continuar valendo ao trocar de máquina
      router.replace(PAGINA);
    }
    abrir(pedidoParaAcrescentar);
  }, [pedidoParaAcrescentar, router]);

  function receberPecas(pedido: PedidoGuardado | null) {
    setErro('');
    setAcrescentar(pedido);
    guardar(CHAVE_ACRESCENTAR, pedido, sessionStorage);
  }

  const quantidadeDe = (chave: string) => escolhas.find((e) => e.chave === chave)?.quantidade ?? 0;

  const mudar: Mudar = (peca, quantidade) =>
    setEscolhas((atuais) =>
      atuais.some((e) => e.chave === peca.chave)
        ? atuais
            .map((e) => (e.chave === peca.chave ? { ...e, quantidade } : e))
            .filter((e) => e.quantidade > 0)
        : [...atuais, { ...peca, quantidade }]
    );

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!supabase || enviando) return;
    setErro('');
    setEnviando(true);
    const itens = escolhas.map((x) =>
      x.digitada
        ? { codigo: x.nome, quantidade: x.quantidade }
        : {
            peca_id: x.chave,
            equipamento_id: x.equipamentoId,
            numero_desenho: x.numero,
            quantidade: x.quantidade,
          }
    );
    if (acrescentar) {
      const { error } = await supabase.rpc('pedido_alterar', {
        p_id: acrescentar.id,
        p_quem: quem.trim(),
        p_itens: [],
        p_novos: itens,
      });
      setEnviando(false);
      if (error)
        return setErro(
          error.code === '23505'
            ? error.message
            : error.code === '23514'
              ? `O pedido nº ${acrescentar.numero} não aceita mais peças, porque já foi atendido ou está cheio. Faça um pedido novo.`
              : 'Não foi possível incluir. Confira a internet e tente de novo.'
        );
      guardarQuemPede({ ...lerQuemPede(), quem: quem.trim() });
      setEscolhas([]);
      receberPecas(null);
      return router.push(`${PAGINA}?pedido=${acrescentar.id}`);
    }
    const { data, error } = await supabase.rpc('pedir_pecas', {
      p_loja: loja,
      p_quem: quem.trim(),
      p_finalidade: finalidade,
      p_observacao: observacao.trim() || null,
      p_itens: itens,
    });
    setEnviando(false);
    if (error)
      return setErro(
        // O banco diz quais peças a loja já pediu e em qual pedido
        error.code === '23505'
          ? error.message
          : 'Não foi possível enviar. Confira a internet e tente de novo.'
      );
    const pedidos = [{ id: data.id, numero: data.numero }, ...meusPedidos].slice(0, 10);
    guardar(CHAVE_PEDIDOS, pedidos);
    guardarQuemPede({ loja, quem: quem.trim() });
    setMeusPedidos(pedidos);
    setEscolhas([]);
    setFinalidade('');
    setObservacao('');
    router.push(`${PAGINA}?pedido=${data.id}&novo=1`);
  }

  if (acompanhar)
    return (
      <>
        <Voltar href={PAGINA}>Voltar para pedir peças</Voltar>
        <AcompanharPedido key={acompanhar} id={acompanhar} novo={parametros.get('novo') === '1'} />
      </>
    );

  return (
    <>
      {acrescentar && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-300 bg-orange-50 p-4 text-sm"
        >
          <strong>Incluindo peças no pedido nº {acrescentar.numero}</strong>
          <button
            type="button"
            onClick={() => receberPecas(null)}
            className="font-semibold text-orange-800 underline"
          >
            Fazer um pedido novo
          </button>
        </div>
      )}
      {id ? (
        <PecasDaMaquina
          key={id}
          id={id}
          voltar={PAGINA}
          quantidadeDe={quantidadeDe}
          mudar={mudar}
        />
      ) : (
        <>
          {/* Sem senha, a tela principal é a de entrada */}
          <Voltar href="/">Voltar para a tela principal</Voltar>
          {meusPedidos.length > 0 && (
            <nav
              aria-label="Meus pedidos"
              className="mb-6 bg-white border border-slate-200 rounded-xl p-4"
            >
              <h2 className="font-bold text-sm mb-2">Meus pedidos</h2>
              <ul className="flex flex-wrap gap-2">
                {meusPedidos.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`${PAGINA}?pedido=${p.id}`}
                      className="block px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold hover:border-orange-500"
                    >
                      Nº {p.numero}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <p className="text-slate-700 mb-4">
            Abra a máquina, toque na peça no desenho e diga a quantidade. Você pode juntar peças de
            várias máquinas no mesmo pedido.
          </p>
          <EscolherMaquina />
        </>
      )}

      <PorCodigo mudar={mudar} />

      {escolhas.length > 0 && (
        <form
          id="pedido"
          onSubmit={enviar}
          className="mt-6 bg-white border border-slate-200 rounded-xl p-4 space-y-4"
        >
          <h2 className="text-lg font-bold">
            {acrescentar ? `Incluir no pedido nº ${acrescentar.numero}` : 'Seu pedido'}
          </h2>
          <ul className="divide-y divide-slate-100">
            {escolhas.map((x) => (
              <li key={x.chave} className="flex flex-wrap items-center gap-3 py-3">
                <RecorteDoDesenho
                  url={x.desenho?.url ?? null}
                  x={x.desenho?.x ?? null}
                  y={x.desenho?.y ?? null}
                />
                <span className="flex-1 min-w-[9rem] text-sm">
                  <span className="font-medium">{x.nome}</span>
                  <span className="block text-xs text-slate-500">
                    {x.digitada
                      ? 'Digitada: a loja vai conferir'
                      : [x.maquina, x.numero && `nº ${x.numero}`].filter(Boolean).join(' • ')}
                  </span>
                  <DadosDaPeca peca={x} />
                </span>
                <Contador peca={x} quantidade={x.quantidade} mudar={mudar} />
              </li>
            ))}
          </ul>
          {!acrescentar && (
            <>
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">Para que é o pedido?</legend>
                <div className="mt-1 grid sm:grid-cols-2 gap-2">
                  {(Object.keys(FINALIDADES) as Finalidade[]).map((f) => (
                    <label
                      key={f}
                      className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-3 text-sm cursor-pointer has-[:checked]:border-orange-600 has-[:checked]:bg-orange-50"
                    >
                      <input
                        type="radio"
                        name="finalidade"
                        required
                        checked={finalidade === f}
                        onChange={() => setFinalidade(f)}
                        className="accent-orange-600"
                      />
                      {f === 'estoque'
                        ? 'Repor o estoque da loja'
                        : 'Encomenda, alguém está esperando'}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm font-medium text-slate-700">
                Loja que precisa das peças
                <select
                  required
                  value={loja}
                  onChange={(e) => setLoja(e.target.value)}
                  className={CAMPO}
                >
                  <option value="">Escolha...</option>
                  {LOJAS.map((l) => (
                    <option key={l.nome}>{l.nome}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="block text-sm font-medium text-slate-700">
            Seu nome
            <input
              required
              pattern=".*\S.*\S.*"
              title="Digite o seu nome"
              maxLength={80}
              autoComplete="name"
              value={quem}
              onChange={(e) => setQuem(e.target.value)}
              className={CAMPO}
            />
          </label>
          {!acrescentar && (
            <label className="block text-sm font-medium text-slate-700">
              Recado
              <textarea
                rows={2}
                maxLength={500}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex.: preciso até sexta"
                className={CAMPO}
              />
            </label>
          )}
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
            {enviando
              ? 'Enviando...'
              : acrescentar
                ? `Incluir no pedido nº ${acrescentar.numero}`
                : 'Enviar pedido'}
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

export default function PedirPecasPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <header className="bg-orange-600 text-white">
        <div className="max-w-3xl mx-auto px-4 py-5 flex items-center gap-3">
          <Logo />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Pedir peças</h1>
            <p className="text-orange-100 text-xs">Para o estoque da loja ou por encomenda</p>
          </div>
        </div>
      </header>
      <div className="max-w-3xl mx-auto px-4 py-6">
        <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
          <PedirPecas />
        </Suspense>
      </div>
    </main>
  );
}
