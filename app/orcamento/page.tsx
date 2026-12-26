'use client';

import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Phone,
  MapPin,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react';
import CampoQuantidade from '@/components/CampoQuantidade';
import {
  Conferencia,
  ETAPAS,
  ExibicaoDePreco,
  ItemSalvo,
  Orcamento,
  StatusOrcamento,
  avisoDeEnvio,
  estoqueConferido,
  etapaDoOrcamento,
  formatarData,
  formatarMoeda,
  lerPreco,
  numeroWhatsApp,
  precoMinimo,
  quantidadeAtendida,
  semPreco,
  situacaoDoOrcamento,
  textoDaSolicitacaoDePreco,
  textoDoOrcamento,
  totalDoOrcamento,
} from '@/lib/orcamento';
import { supabase } from '@/lib/supabase';
import { useAgora } from '@/lib/useAgora';

const CHAVE_EXIBICAO = 'cial-exibicao-preco';

type GeradorPdf = typeof import('@/lib/orcamentoPdf');

const CAMPO =
  'px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-100';
const BOTAO =
  'inline-flex items-center justify-center gap-2 font-semibold px-4 py-2.5 rounded-lg text-sm transition disabled:opacity-50 disabled:cursor-not-allowed';
const BOTAO_CLARO = `${BOTAO} bg-white border border-slate-300 text-slate-800 enabled:hover:border-orange-400`;

function LinhaItem({
  item,
  bloqueado,
  aoMudar,
  aoRemover,
}: {
  item: ItemSalvo;
  bloqueado: boolean;
  aoMudar: (mudanca: Partial<ItemSalvo>) => void;
  aoRemover?: () => void;
}) {
  const precoTexto = item.preco_unitario_cotado?.toFixed(2).replace('.', ',') ?? '';
  const minimo = precoMinimo(item);
  const abaixoDoMinimo = minimo !== null && (item.preco_unitario_cotado ?? 0) < minimo;
  const [preco, setPreco] = useState(precoTexto);
  const [quantidade, setQuantidade] = useState(String(item.quantidade));
  const [erro, setErro] = useState('');

  useEffect(() => setPreco(precoTexto), [precoTexto]);
  useEffect(() => setQuantidade(String(item.quantidade)), [item.quantidade]);

  function salvarPreco() {
    const valor = lerPreco(preco);
    if (valor === undefined) return setErro('Preço inválido. Exemplo: 12,50');
    if (minimo !== null && (valor ?? 0) < minimo) {
      setPreco(precoTexto);
      return setErro(`O preço não pode ser menor que ${formatarMoeda(minimo)}, o valor da Infopoint.`);
    }
    setErro('');
    if (valor !== item.preco_unitario_cotado) aoMudar({ preco_unitario_cotado: valor });
  }

  function salvarQuantidade() {
    if (!/^[1-9]\d{0,4}$/.test(quantidade)) return setErro('Quantidade inválida.');
    setErro('');
    const nova = Number(quantidade);
    // Outra quantidade pede outra olhada na prateleira
    if (nova !== item.quantidade)
      aoMudar({ quantidade: nova, conferencia: 'pendente', quantidade_disponivel: null });
  }

  function conferir(conferencia: Conferencia) {
    aoMudar({
      conferencia,
      quantidade_disponivel: conferencia === 'parcial' ? item.quantidade - 1 : null,
    });
  }

  const opcoes: { valor: Conferencia; texto: string; ativo: string }[] = [
    // Sem preço na Infopoint a peça costuma vir de fora: "Não tem" a tiraria do total
    {
      valor: 'tem',
      texto: minimo === null ? 'Tem ou encomenda' : 'Tem',
      ativo: 'bg-emerald-600 border-emerald-600 text-white',
    },
    ...(item.quantidade > 1
      ? [{ valor: 'parcial' as const, texto: 'Tem parte', ativo: 'bg-amber-500 border-amber-500 text-slate-900' }]
      : []),
    { valor: 'nao_tem', texto: 'Não tem', ativo: 'bg-red-600 border-red-600 text-white' },
  ];

  return (
    <li className="border border-slate-200 rounded-xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-xs font-semibold text-orange-700">
            {item.numero_desenho && `Nº ${item.numero_desenho} • `}
            {item.codigo}
            {item.pecas?.sku_infopoint && ` • Interno ${item.pecas.sku_infopoint}`}
          </div>
          <div className="text-sm font-medium">{item.nome}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {item.pecas?.sku_infopoint
              ? `No sistema (matriz): ${item.pecas.estoque_cache ?? 0}`
              : 'Sem estoque no sistema para esta peça'}
          </div>
        </div>
        <div className="flex items-start gap-3 shrink-0">
          {/* Em destaque para achar a peça na prateleira. É o endereço da matriz na Infopoint */}
          <div className="text-right">
            <div className="text-xs text-slate-500">Endereço</div>
            {item.pecas?.endereco_estoque ? (
              <div className="flex items-center justify-end gap-1 text-xl font-bold text-orange-700 whitespace-nowrap">
                <MapPin className="w-5 h-5 shrink-0" />
                {item.pecas.endereco_estoque}
              </div>
            ) : (
              <div className="text-sm text-slate-500">Sem endereço</div>
            )}
          </div>
          {!bloqueado && aoRemover && (
            <button
              onClick={aoRemover}
              aria-label={`Remover ${item.nome}`}
              className="text-slate-400 hover:text-red-600 p-1"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-slate-600">
          Quantidade
          <input
            inputMode="numeric"
            value={quantidade}
            disabled={bloqueado}
            onChange={(e) => {
              setQuantidade(e.target.value);
              setErro('');
            }}
            onBlur={salvarQuantidade}
            className={`${CAMPO} block mt-1 w-20`}
          />
        </label>
        <label className="text-xs font-medium text-slate-600">
          Preço unitário (R$)
          <input
            inputMode="decimal"
            value={preco}
            disabled={bloqueado}
            placeholder="A confirmar"
            onChange={(e) => {
              setPreco(e.target.value);
              setErro('');
            }}
            onBlur={salvarPreco}
            className={`${CAMPO} block mt-1 w-28`}
          />
        </label>
        <div role="group" aria-label="Estoque físico" className="text-xs font-medium text-slate-600">
          Na prateleira
          <div className="flex gap-1.5 mt-1">
            {opcoes.map((o) => (
              <button
                key={o.valor}
                disabled={bloqueado}
                aria-pressed={item.conferencia === o.valor}
                onClick={() => conferir(o.valor)}
                className={`px-3 py-2 rounded-lg border text-sm font-semibold transition ${
                  item.conferencia === o.valor ? o.ativo : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                {o.texto}
              </button>
            ))}
          </div>
        </div>
        {item.conferencia === 'parcial' && (
          <label className="text-xs font-medium text-slate-600">
            Quantas tem?
            <select
              value={item.quantidade_disponivel ?? ''}
              disabled={bloqueado}
              onChange={(e) => aoMudar({ quantidade_disponivel: Number(e.target.value) })}
              className={`${CAMPO} block mt-1 w-20`}
            >
              {Array.from({ length: item.quantidade - 1 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
        <div className="ml-auto text-right font-bold">
          {item.preco_unitario_cotado
            ? formatarMoeda(item.preco_unitario_cotado * quantidadeAtendida(item))
            : '—'}
        </div>
      </div>
      {abaixoDoMinimo && !bloqueado && (
        <button
          onClick={() => {
            setErro('');
            aoMudar({ preco_unitario_cotado: minimo });
          }}
          className="mt-2 text-xs font-semibold text-orange-700 underline"
        >
          Usar o preço atual da Infopoint: {formatarMoeda(minimo)}
        </button>
      )}
      {erro && (
        <p role="alert" className="text-xs text-red-700 mt-2">
          {erro}
        </p>
      )}
    </li>
  );
}

// Peça sob consulta: entra no orçamento só quando o preço novo é informado aqui
function LinhaSemPreco({
  item,
  bloqueado,
  aoInformarPreco,
  aoMudarQuantidade,
  aoRemover,
}: {
  item: ItemSalvo;
  bloqueado: boolean;
  aoInformarPreco: (preco: number) => void;
  aoMudarQuantidade: (quantidade: number) => void;
  aoRemover?: () => void;
}) {
  // Se a peça passou a ter preço na Infopoint, ele já vem preenchido
  const minimo = precoMinimo(item);
  const [preco, setPreco] = useState(minimo?.toFixed(2).replace('.', ',') ?? '');
  const [erro, setErro] = useState('');

  function informar(e: FormEvent) {
    e.preventDefault();
    const valor = lerPreco(preco);
    if (!valor) return setErro('Digite o preço. Exemplo: 12,50');
    if (minimo !== null && valor < minimo)
      return setErro(`O preço não pode ser menor que ${formatarMoeda(minimo)}, o valor da Infopoint.`);
    aoInformarPreco(valor);
  }

  return (
    <li className="border border-amber-200 bg-white rounded-xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-xs font-semibold text-orange-700">
            {item.numero_desenho && `Nº ${item.numero_desenho} • `}
            {item.codigo}
            {item.pecas?.sku_infopoint && ` • Interno ${item.pecas.sku_infopoint}`}
          </div>
          <div className="text-sm font-medium">{item.nome}</div>
          {bloqueado && <div className="text-xs text-slate-600 mt-0.5">{item.quantidade} un.</div>}
        </div>
        {!bloqueado && aoRemover && (
          <button
            onClick={aoRemover}
            aria-label={`Remover ${item.nome}`}
            className="text-slate-400 hover:text-red-600 p-1"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
      {!bloqueado && (
        <form onSubmit={informar} className="mt-3 flex flex-wrap items-end gap-3">
          <div className="text-xs font-medium text-slate-600">
            <span className="block mb-1">Quantidade</span>
            <CampoQuantidade
              nome={item.nome}
              quantidade={item.quantidade}
              // Para tirar a peça existe a lixeira
              aoMudar={(nova) => nova > 0 && aoMudarQuantidade(nova)}
            />
          </div>
          <label className="text-xs font-medium text-slate-600">
            Preço unitário (R$)
            <input
              inputMode="decimal"
              value={preco}
              onChange={(e) => {
                setPreco(e.target.value);
                setErro('');
              }}
              className={`${CAMPO} block mt-1 w-28`}
            />
          </label>
          <button type="submit" className={BOTAO_CLARO}>
            Colocar no orçamento
          </button>
        </form>
      )}
      {erro && (
        <p role="alert" className="text-xs text-red-700 mt-2">
          {erro}
        </p>
      )}
    </li>
  );
}

function OrcamentoConteudo() {
  const id = useSearchParams().get('id') ?? '';
  const [orcamento, setOrcamento] = useState<Orcamento | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [pdf, setPdf] = useState<GeradorPdf | null>(null);
  const [podeCompartilhar, setPodeCompartilhar] = useState(false);
  const [aviso, setAviso] = useState('');
  const [exibicao, setExibicao] = useState<ExibicaoDePreco>('por_peca');
  const [copiado, setCopiado] = useState(false);
  const [solicitacaoCopiada, setSolicitacaoCopiada] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const agora = useAgora();

  const carregar = useCallback(async () => {
    if (!supabase || !id) return setCarregando(false);
    const { data } = await supabase
      .from('orcamentos')
      .select('*, orcamento_itens(*, pecas(sku_infopoint, estoque_cache, endereco_estoque, preco_referencia))')
      .eq('id', id)
      .order('ordem', { referencedTable: 'orcamento_itens' })
      .maybeSingle<Orcamento>();
    setOrcamento(data);
    setWhatsapp(data?.cliente_whatsapp ?? '');
    setCarregando(false);
  }, [id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Carrega antes do clique: o navegador só deixa compartilhar e abrir janela na hora do toque
  useEffect(() => {
    import('@/lib/orcamentoPdf').then(setPdf, () =>
      setAviso('Não foi possível preparar o PDF. Abra a página de novo.')
    );
    if (localStorage.getItem(CHAVE_EXIBICAO) === 'so_total') setExibicao('so_total');
    const teste = new File([''], 'teste.pdf', { type: 'application/pdf' });
    // No computador a janela de compartilhar não alcança o WhatsApp Web: lá o PDF vai como anexo
    const celular = window.matchMedia('(pointer: coarse)').matches;
    setPodeCompartilhar(celular && Boolean(navigator.canShare?.({ files: [teste] })));
  }, []);

  if (carregando) return <p className="text-slate-500 text-center py-12">Carregando orçamento...</p>;
  if (!orcamento)
    return <p className="text-slate-600 text-center py-12">Orçamento não encontrado.</p>;

  const o = orcamento;
  const itens = o.orcamento_itens;
  const encerrado = o.status === 'vendido' || o.status === 'nao_vendido';
  const conferido = estoqueConferido(itens);
  const comPreco = itens.filter((i) => !semPreco(i));
  const sobConsulta = itens.filter(semPreco);
  const faltam = comPreco.filter((i) => i.conferencia === 'pendente').length;
  const vendaveis = itens.filter((i) => quantidadeAtendida(i) > 0);
  const situacao = situacaoDoOrcamento(o);
  const avisoPrazo = avisoDeEnvio(o, agora);
  const telefone = numeroWhatsApp(whatsapp);

  // A tela muda na hora e o banco em seguida: assim, sair do campo de preço direto para
  // "Baixar PDF" já usa o preço novo. Se o banco recusar, volta ao que está gravado.
  async function salvar(
    aplicar: (atual: Orcamento) => Orcamento,
    gravar: () => PromiseLike<{ error: unknown }>
  ) {
    setAviso('');
    setOrcamento((atual) => atual && aplicar(atual));
    const { error } = await gravar();
    if (error) {
      setAviso('Não foi possível salvar. Confira a internet e tente de novo.');
      await carregar();
    }
  }

  async function mudarOrcamento(mudanca: Partial<Orcamento>) {
    const banco = supabase;
    if (!banco) return;
    await salvar(
      (atual) => ({
        ...atual,
        ...mudanca,
        // O banco também reinicia o prazo quando volta a ficar por enviar
        ...(mudanca.status === 'pendente' &&
          atual.status !== 'pendente' && { a_enviar_desde: new Date().toISOString() }),
      }),
      () => banco.from('orcamentos').update(mudanca).eq('id', o.id)
    );
  }

  // Mudou depois de enviado: o cliente está com a versão antiga, então volta a ficar por enviar
  async function voltarParaPendente() {
    if (o.status === 'enviado') await mudarOrcamento({ status: 'pendente' });
  }

  async function mudarItem(itemId: string, mudanca: Partial<ItemSalvo>) {
    const banco = supabase;
    if (!banco) return;
    voltarParaPendente();
    await salvar(
      (atual) => ({
        ...atual,
        orcamento_itens: atual.orcamento_itens.map((i) =>
          i.id === itemId ? { ...i, ...mudanca } : i
        ),
      }),
      () => banco.from('orcamento_itens').update(mudanca).eq('id', itemId)
    );
  }

  async function removerItem(itemId: string) {
    const banco = supabase;
    if (!banco) return;
    voltarParaPendente();
    await salvar(
      (atual) => ({
        ...atual,
        orcamento_itens: atual.orcamento_itens.filter((i) => i.id !== itemId),
      }),
      () => banco.from('orcamento_itens').delete().eq('id', itemId)
    );
  }

  async function salvarWhatsapp() {
    const novo = whatsapp.trim() || null;
    if (novo !== o.cliente_whatsapp && (!novo || telefone))
      await mudarOrcamento({ cliente_whatsapp: novo });
  }

  async function compartilhar() {
    if (!pdf) return;
    const arquivo = new File([pdf.gerarPdf(o, exibicao).output('blob')], pdf.nomeDoPdf(o), {
      type: 'application/pdf',
    });
    try {
      await navigator.share({ files: [arquivo], title: `Orçamento nº ${o.numero}` });
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        setAviso('Não foi possível compartilhar. Use Baixar PDF.');
    }
  }

  function abrirParaImprimir(doc: ReturnType<GeradorPdf['gerarPdf']>) {
    doc.autoPrint();
    window.open(URL.createObjectURL(doc.output('blob')), '_blank');
  }

  function imprimir() {
    if (!pdf) return;
    abrirParaImprimir(pdf.gerarPdf(o, exibicao));
  }

  async function copiarCodigos() {
    const texto = vendaveis.map((i) => `${i.pecas?.sku_infopoint ?? i.codigo}\t${quantidadeAtendida(i)}`).join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setAviso('Não foi possível copiar. Selecione os códigos na lista e copie.');
    }
  }

  async function copiarSolicitacao() {
    try {
      await navigator.clipboard.writeText(textoDaSolicitacaoDePreco(sobConsulta));
      setSolicitacaoCopiada(true);
      setTimeout(() => setSolicitacaoCopiada(false), 2500);
    } catch {
      setAviso('Não foi possível copiar. Selecione os códigos na lista e copie.');
    }
  }

  const mudarStatus = (status: StatusOrcamento) => mudarOrcamento({ status });

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">
            {o.status === 'vendido' ? 'Pedido' : 'Orçamento'} nº {o.numero}
          </h1>
          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${situacao.cor}`}>
            {situacao.texto}
          </span>
        </div>
        <p className="text-sm text-slate-600 mt-1">
          {[formatarData(o.created_at), o.unidade, o.equipamento].filter(Boolean).join(' • ')}
        </p>
        <p className="text-sm mt-2">
          <strong>{o.cliente_nome}</strong>
          {o.cliente_whatsapp && ` • ${o.cliente_whatsapp}`}
        </p>
        {o.peca_nao_encontrada && (
          <p className="text-sm mt-2 bg-amber-50 border border-amber-200 rounded-lg p-3 whitespace-pre-line break-words">
            <strong>Recado do cliente:</strong> {o.peca_nao_encontrada}
          </p>
        )}
        {o.status !== 'nao_vendido' && (
          <ol className="mt-4 grid grid-cols-4 gap-1.5 text-xs">
            {ETAPAS.map((nome, i) => {
              const atual = etapaDoOrcamento(o);
              return (
                <li
                  key={nome}
                  aria-current={i === atual ? 'step' : undefined}
                  className={`border-t-4 pt-1.5 ${
                    i < atual
                      ? 'border-emerald-600 text-slate-600'
                      : i === atual
                        ? 'border-orange-600 font-bold text-slate-900'
                        : 'border-slate-200 text-slate-500'
                  }`}
                >
                  {nome}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {avisoPrazo && (
        <p
          role="status"
          className={`flex items-center gap-2 font-semibold text-sm rounded-lg p-3 ${avisoPrazo.cor}`}
        >
          <Clock className="w-5 h-5 shrink-0" />
          {avisoPrazo.texto}
        </p>
      )}

      {aviso && (
        <p role="alert" className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg p-3">
          {aviso}
        </p>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-bold">1. Confira o estoque físico</h2>
        <p className="text-sm text-slate-600 mb-3">
          Olhe na prateleira e marque cada peça. O número do sistema é só uma referência.
        </p>
        {!encerrado && (
          <button
            disabled={!pdf}
            onClick={() => pdf && abrirParaImprimir(pdf.gerarFolhaDeConferencia(o))}
            className={`${BOTAO_CLARO} mb-4`}
          >
            <ClipboardList className="w-4 h-4" />
            Imprimir folha de conferência
          </button>
        )}
        {comPreco.length === 0 && (
          <p className="text-sm text-slate-600">
            Nenhuma peça com preço ainda. Veja a solicitação de preço abaixo.
          </p>
        )}
        <ul className="space-y-3">
          {comPreco.map((i) => (
            <LinhaItem
              key={i.id}
              item={i}
              bloqueado={encerrado}
              aoMudar={(m) => mudarItem(i.id, m)}
              aoRemover={itens.length > 1 ? () => removerItem(i.id) : undefined}
            />
          ))}
        </ul>
        <div className="flex items-center justify-between mt-4 text-lg font-bold">
          <span>Total</span>
          <span className="text-orange-700">{formatarMoeda(totalDoOrcamento(itens))}</span>
        </div>
        {sobConsulta.length > 0 && (
          <p className="text-xs text-slate-600 text-right">
            Não inclui {sobConsulta.length === 1 ? 'a peça' : `as ${sobConsulta.length} peças`} sob
            consulta.
          </p>
        )}
        {o.status !== 'nao_vendido' &&
          itens.some((i) => semPreco(i) || quantidadeAtendida(i) < i.quantidade) && (
            <p className="text-sm text-slate-700 mt-3">
              As peças que faltam aparecem em{' '}
              <Link href="/pedidos-de-pecas" className="font-semibold text-orange-700 underline">
                Pedidos de peças
              </Link>{' '}
              para você pedir.
            </p>
          )}
        <label className="block text-sm font-medium text-slate-700 mt-4">
          Observações para o cliente
          <textarea
            key={o.id}
            defaultValue={o.observacoes ?? ''}
            disabled={encerrado}
            rows={2}
            placeholder="Ex.: prazo para chegar a peça que falta"
            onBlur={async (e) => {
              const texto = e.target.value.trim() || null;
              if (texto === o.observacoes) return;
              await mudarOrcamento({
                observacoes: texto,
                ...(o.status === 'enviado' && { status: 'pendente' as const }),
              });
            }}
            className={`${CAMPO} block w-full mt-1`}
          />
        </label>
      </div>

      {sobConsulta.length > 0 && (
        <div className="bg-amber-50 rounded-xl border border-amber-300 p-5">
          <h2 className="text-base font-bold">Solicitação de preço ({sobConsulta.length})</h2>
          <p className="text-sm text-slate-700 mb-3">
            Peças sob consulta, fora do total.
            {!encerrado && ' Peça o preço atual e, quando chegar, digite aqui.'}
          </p>
          {!encerrado && (
            <button onClick={copiarSolicitacao} className={`${BOTAO_CLARO} mb-4`}>
              <Copy className="w-4 h-4" />
              {solicitacaoCopiada ? 'Copiado' : 'Copiar lista para pedir preço'}
            </button>
          )}
          <ul className="space-y-3">
            {sobConsulta.map((i) => (
              <LinhaSemPreco
                key={i.id}
                item={i}
                bloqueado={encerrado}
                aoInformarPreco={(preco) => mudarItem(i.id, { preco_unitario_cotado: preco })}
                aoMudarQuantidade={(quantidade) =>
                  mudarItem(i.id, {
                    quantidade,
                    conferencia: 'pendente',
                    quantidade_disponivel: null,
                  })
                }
                aoRemover={itens.length > 1 ? () => removerItem(i.id) : undefined}
              />
            ))}
          </ul>
        </div>
      )}

      {!encerrado && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold">2. Envie o orçamento ao cliente</h2>
          {!conferido ? (
            <p className="text-sm text-amber-900 mt-1">
              {comPreco.length === 0
                ? 'Falta o preço das peças'
                : faltam === 1
                  ? 'Falta conferir 1 peça'
                  : `Faltam conferir ${faltam} peças`}{' '}
              para liberar o envio.
            </p>
          ) : (
            <ol className="list-decimal pl-5 text-sm text-slate-700 mt-1 space-y-0.5">
              {podeCompartilhar ? (
                <li>Toque em Enviar PDF, escolha o WhatsApp e o cliente.</li>
              ) : (
                <>
                  <li>Clique em Baixar PDF.</li>
                  <li>Clique em Abrir conversa no WhatsApp.</li>
                  <li>
                    Na conversa, clique no + (ou no clipe), depois em Documento, e escolha o
                    arquivo <strong className="whitespace-nowrap">orcamento-cial-{o.numero}.pdf</strong>.
                  </li>
                </>
              )}
              <li>Depois que o PDF for enviado, volte aqui e marque Já enviei ao cliente.</li>
            </ol>
          )}
          <label className="block text-sm font-medium text-slate-700 mt-3">
            WhatsApp do cliente
            <input
              type="tel"
              value={whatsapp}
              placeholder="61 99999-9999"
              onChange={(e) => setWhatsapp(e.target.value)}
              onBlur={salvarWhatsapp}
              className={`${CAMPO} block mt-1 w-full sm:w-56`}
            />
          </label>
          {/* Guarda o espaço, para os botões não pularem enquanto a pessoa digita */}
          <p className={`text-xs text-red-700 mt-1 ${telefone ? 'invisible' : ''}`}>
            Digite o DDD e o número para abrir a conversa.
          </p>
          <fieldset className="mt-3">
            <legend className="text-sm font-medium text-slate-700">O cliente vai ver</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
              {(
                [
                  ['por_peca', 'Preço de cada peça e total'],
                  ['so_total', 'Só o preço total'],
                ] as const
              ).map(([valor, texto]) => (
                <label key={valor} className="inline-flex items-center gap-2 text-sm py-1.5">
                  <input
                    type="radio"
                    name="exibicao"
                    checked={exibicao === valor}
                    onChange={() => {
                      setExibicao(valor);
                      localStorage.setItem(CHAVE_EXIBICAO, valor);
                    }}
                    className="w-4 h-4 accent-orange-600"
                  />
                  {texto}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2 mt-3">
            {podeCompartilhar && (
              <button
                disabled={!conferido || !pdf}
                onClick={compartilhar}
                className={`${BOTAO} bg-emerald-600 enabled:hover:bg-emerald-700 text-white`}
              >
                <Share2 className="w-4 h-4" />
                Enviar PDF
              </button>
            )}
            <button
              disabled={!conferido || !pdf}
              onClick={() => pdf?.gerarPdf(o, exibicao).save(pdf.nomeDoPdf(o))}
              className={BOTAO_CLARO}
            >
              <Download className="w-4 h-4" />
              Baixar PDF
            </button>
            <button
              disabled={!conferido || !telefone}
              onClick={() => {
                window.open(
                  `https://wa.me/${telefone}?text=${encodeURIComponent(textoDoOrcamento(o, exibicao))}`,
                  '_blank',
                  'noopener'
                );
              }}
              className={BOTAO_CLARO}
            >
              <Phone className="w-4 h-4" />
              Abrir conversa no WhatsApp
            </button>
            <button disabled={!conferido || !pdf} onClick={imprimir} className={BOTAO_CLARO}>
              <Printer className="w-4 h-4" />
              Imprimir
            </button>
          </div>
          <div className="mt-4 pt-4 border-t border-slate-200">
            {o.status === 'pendente' ? (
              <button
                disabled={!conferido}
                onClick={() => mudarStatus('enviado')}
                className={`${BOTAO} bg-emerald-600 enabled:hover:bg-emerald-700 text-white`}
              >
                <Check className="w-4 h-4" />
                Já enviei ao cliente
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <span className="font-semibold text-emerald-800">Marcado como enviado ao cliente.</span>
                <button
                  onClick={() => mudarStatus('pendente')}
                  className="font-semibold text-orange-700 underline"
                >
                  Ainda não foi enviado
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-bold">{encerrado ? 'Resultado' : '3. Negociação'}</h2>
        {!encerrado && (
          <p className="text-sm text-slate-600 mt-1">
            {o.status === 'enviado'
              ? 'Se mudar uma peça ou um preço, envie o orçamento de novo. Só vira pedido quando o cliente aceitar.'
              : 'Começa depois que o orçamento for enviado ao cliente.'}
          </p>
        )}
        {o.status === 'enviado' && sobConsulta.length > 0 && (
          <p className="text-sm text-amber-900 mt-1">
            Para virar pedido, coloque o preço das peças sob consulta ou remova-as do orçamento.
          </p>
        )}
        {!encerrado ? (
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              disabled={
                o.status !== 'enviado' ||
                !conferido ||
                vendaveis.length === 0 ||
                sobConsulta.length > 0
              }
              onClick={() => mudarStatus('vendido')}
              className={`${BOTAO} bg-orange-600 enabled:hover:bg-orange-700 text-white`}
            >
              <Check className="w-4 h-4" />
              Cliente aceitou: virar pedido
            </button>
            <button onClick={() => mudarStatus('nao_vendido')} className={BOTAO_CLARO}>
              Não fechou
            </button>
          </div>
        ) : (
          <>
            {o.status === 'vendido' ? (
              <>
                <p className="text-sm text-slate-600 mt-1">
                  Pedido confirmado aqui no catálogo. Falta lançar na Infopoint, com estes códigos:
                </p>
                <table className="mt-3 text-sm w-full">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-1.5 pr-3">Interno</th>
                      <th className="py-1.5 pr-3">Fabricante</th>
                      <th className="py-1.5 pr-3">Peça</th>
                      <th className="py-1.5 text-right">Qtd.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendaveis.map((i) => (
                      <tr key={i.id} className="border-b border-slate-100">
                        <td className="py-1.5 pr-3 font-mono">{i.pecas?.sku_infopoint ?? '—'}</td>
                        <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{i.codigo}</td>
                        <td className="py-1.5 pr-3">{i.nome}</td>
                        <td className="py-1.5 text-right font-semibold">{quantidadeAtendida(i)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <p className="text-sm text-slate-600 mt-1">Este orçamento não virou pedido.</p>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
              {o.status === 'vendido' && (
                <button onClick={copiarCodigos} className={BOTAO_CLARO}>
                  <Copy className="w-4 h-4" />
                  {copiado ? 'Copiado' : 'Copiar códigos e quantidades'}
                </button>
              )}
              <button onClick={() => mudarStatus('pendente')} className={BOTAO_CLARO}>
                <RotateCcw className="w-4 h-4" />
                Reabrir orçamento
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function OrcamentoPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <section className="max-w-3xl mx-auto px-4 py-6">
        <Link
          href="/orcamentos"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Todos os orçamentos
        </Link>
        <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
          <OrcamentoConteudo />
        </Suspense>
      </section>
    </main>
  );
}
