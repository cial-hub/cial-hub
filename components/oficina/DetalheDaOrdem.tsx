'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ClipboardCopy, Copy, Layers, Pencil, RotateCcw, Save, Trash2 } from 'lucide-react';
import { nomeDaMarca } from '@/lib/catalogo';
import { supabase } from '@/lib/supabase';
import FormularioDaOrdem from './FormularioDaOrdem';
import EnviarOrdem from './EnviarOrdem';
import IncluirItem from './IncluirItem';
import {
  BOTAO,
  BOTAO_CLARO,
  COLUNAS_ORDEM,
  DadosDaOrdem,
  Item,
  NUMERO_REPETIDO,
  Ordem,
  codigoInterno,
  descreverMaquina,
  ehMaoDeObra,
  formatarData,
  formatarMoeda,
  lerNumero,
  mesmoTexto,
  totalDosItens,
  valorDoItem,
} from './comum';

type MudancaNoItem = Partial<Pick<Item, 'quantidade' | 'preco_unitario'>>;

const FALHA = 'Não foi possível salvar. Confira a internet e tente de novo.';

function numeroComVirgula(valor: number, casas = 0) {
  return valor.toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
}

// A equipe prefere o código da Infopoint, que é mais curto. O do fabricante vem depois e é o
// que sobra quando a peça ainda não está ligada à Infopoint.
function codigosDoItem(item: Item) {
  const codigos: { sistema: string; codigo: string }[] = [];
  const interno = codigoInterno(item);
  if (interno) codigos.push({ sistema: 'Infopoint', codigo: interno });
  if (item.codigo) {
    codigos.push({
      sistema: item.pecas ? nomeDaMarca(item.pecas.marca) : 'Código',
      codigo: item.codigo,
    });
  }
  return codigos;
}

export default function DetalheDaOrdem({ id }: { id: string }) {
  const router = useRouter();
  const [ordem, setOrdem] = useState<Ordem | null>(null);
  const [itens, setItens] = useState<Item[]>([]);
  const [equipamentoId, setEquipamentoId] = useState('');
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'nao-achou' | 'erro'>('carregando');
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  // Pergunta aberta no fim da tela, antes de salvar ou de passar para "Já lançadas"
  const [pergunta, setPergunta] = useState<'' | 'sem-mao-de-obra' | 'lancada'>('');
  const [copiado, setCopiado] = useState('');

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const [resOrdem, resItens] = await Promise.all([
      supabase.from('ordens_servico').select(COLUNAS_ORDEM).eq('id', id).maybeSingle<Ordem>(),
      supabase
        .from('ordem_servico_itens')
        .select(
          'id, codigo, servico_codigo, descricao, quantidade, preco_unitario, pecas(marca, sku_infopoint, estoque_cache, endereco_estoque)'
        )
        .eq('ordem_id', id)
        .order('criado_em')
        .order('id')
        .returns<Item[]>(),
    ]);
    if (resOrdem.error || resItens.error) {
      setEstado('erro');
      return;
    }
    if (!resOrdem.data) {
      setEstado('nao-achou');
      return;
    }
    setOrdem(resOrdem.data);
    setItens(resItens.data ?? []);
    setEstado('pronto');
  }, [id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Se o modelo está no catálogo, oferece o desenho para escolher as peças
  const modelo = ordem?.modelo ?? '';
  useEffect(() => {
    let cancelado = false;
    setEquipamentoId('');
    async function procurar() {
      if (!supabase || !modelo) return;
      const { data } = await supabase.from('equipamentos').select('id, modelo').eq('ativo', true);
      const achado = data?.find((e) => mesmoTexto(e.modelo, modelo));
      if (!cancelado && achado) setEquipamentoId(achado.id);
    }
    procurar();
    return () => {
      cancelado = true;
    };
  }, [modelo]);

  async function salvarOrdem(mudanca: Partial<Omit<Ordem, 'id'>>) {
    if (!supabase || salvando) return;
    setSalvando(true);
    const { data, error } = await supabase
      .from('ordens_servico')
      .update(mudanca)
      .eq('id', id)
      .select(COLUNAS_ORDEM)
      .single<Ordem>();
    setSalvando(false);
    setErro(
      !error
        ? ''
        : error.code === NUMERO_REPETIDO
          ? 'Já existe outra OS com este número. Confira a etiqueta.'
          : FALHA
    );
    if (error) return;
    setOrdem(data);
    setEditando(false);
    setPergunta('');
  }

  async function excluirOrdem() {
    if (!supabase || salvando) return;
    setSalvando(true);
    const { error } = await supabase.from('ordens_servico').delete().eq('id', id);
    setSalvando(false);
    if (error) setErro(FALHA);
    else router.replace('/oficina');
  }

  async function mudarItem(item: Item, mudanca: MudancaNoItem) {
    if (!supabase) return;
    setItens((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...mudanca } : i)));
    const { error } = await supabase
      .from('ordem_servico_itens')
      .update(mudanca)
      .eq('id', item.id);
    setErro(error ? FALHA : '');
    if (error) carregar();
  }

  async function removerItem(item: Item) {
    if (!supabase) return;
    const { error } = await supabase.from('ordem_servico_itens').delete().eq('id', item.id);
    setErro(error ? FALHA : '');
    if (!error) setItens((prev) => prev.filter((i) => i.id !== item.id));
  }

  async function copiar(texto: string, marca: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setErro('');
      setCopiado(marca);
      setTimeout(() => setCopiado((atual) => (atual === marca ? '' : atual)), 2000);
    } catch {
      setErro('O navegador não deixou copiar. Selecione o texto e copie manualmente.');
    }
  }

  if (estado !== 'pronto' || !ordem) {
    return (
      <p className="text-slate-600 text-center py-12">
        {estado === 'erro'
          ? 'Não foi possível abrir a OS. Confira a internet e atualize a página.'
          : estado === 'nao-achou'
            ? 'Esta OS não existe mais.'
            : 'Carregando...'}
      </p>
    );
  }

  const aberta = ordem.situacao === 'aberta';
  const total = totalDosItens(itens);
  const temMaoDeObra = itens.some(ehMaoDeObra);
  const semPreco = itens.filter((i) => i.preco_unitario === null).length;
  const { id: _id, situacao: _situacao, ...dados } = ordem;

  // Os itens já estão gravados: salvar confere a mão de obra e volta para a lista
  function salvarEmOrcamento() {
    router.push(`/oficina?salva=${ordem!.numero}`);
  }

  function irParaMaoDeObra() {
    setPergunta('');
    const secao = document.getElementById('incluir-na-os');
    secao?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    secao?.querySelector('button')?.focus({ preventScroll: true });
  }

  function copiarLista() {
    // Vai o primeiro código de cada peça; quando não é o da Infopoint, a linha avisa
    const linhas = itens.map((i) => {
      const [principal] = codigosDoItem(i);
      const doFabricante = i.pecas && principal && principal.sistema !== 'Infopoint';
      const aviso = doFabricante ? ` (código ${principal.sistema})` : '';
      return [
        principal?.codigo ?? '',
        numeroComVirgula(i.quantidade),
        i.descricao + aviso,
      ].join('\t');
    });
    copiar(linhas.join('\n'), 'lista');
  }

  function botaoCopiar(texto: string, marca: string, descricao: string) {
    return (
      <button
        type="button"
        onClick={() => copiar(texto, marca)}
        aria-label={`Copiar ${descricao}`}
        className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-md px-2 py-1.5"
      >
        {texto}
        {copiado === marca ? (
          <Check className="w-3.5 h-3.5 text-emerald-700" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
    );
  }

  return (
    <div className="space-y-5">
      {erro && (
        <p role="alert" className="rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm p-3">
          {erro}
        </p>
      )}

      <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        {editando ? (
          <FormularioDaOrdem
            inicial={dados}
            rotuloSalvar="Salvar"
            salvando={salvando}
            aoSalvar={(novos: DadosDaOrdem) => salvarOrdem(novos)}
            aoCancelar={() => setEditando(false)}
          />
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-3xl font-bold">OS {ordem.numero}</h2>
                {!aberta && (
                  <span className="text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-full px-2.5 py-1">
                    Já lançada no sistema
                  </span>
                )}
              </div>
              <p className="text-xl font-bold text-orange-700 mt-1">
                {descreverMaquina(ordem)}
              </p>
              <p className="text-sm text-slate-600">
                {[formatarData(ordem.data_etiqueta), ordem.cliente_nome]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
              {ordem.observacoes && (
                <p className="text-sm text-slate-700 mt-2 whitespace-pre-line">
                  {ordem.observacoes}
                </p>
              )}
            </div>
            {aberta && (
              <div className="flex flex-wrap gap-2">
                {equipamentoId && (
                  <Link href={`/equipamento?id=${equipamentoId}&os=${id}`} className={BOTAO_CLARO}>
                    <Layers className="w-4 h-4" />
                    Escolher peças no desenho
                  </Link>
                )}
                <button type="button" onClick={() => setEditando(true)} className={BOTAO_CLARO}>
                  <Pencil className="w-4 h-4" />
                  Corrigir dados
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {aberta && <IncluirItem ordem={ordem} itens={itens} aoIncluir={carregar} />}

      <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="font-bold">Peças e serviços ({itens.length})</h3>
            {itens.length > 0 && (
              <p className="text-sm text-slate-600">
                {aberta && 'Tudo aqui já fica salvo sozinho. '}Clique no código para copiar.
              </p>
            )}
          </div>
          {itens.length > 0 && (
            <button type="button" onClick={copiarLista} className={BOTAO_CLARO}>
              {copiado === 'lista' ? (
                <Check className="w-4 h-4 text-emerald-700" />
              ) : (
                <ClipboardCopy className="w-4 h-4" />
              )}
              {copiado === 'lista' ? 'Lista copiada' : 'Copiar lista'}
            </button>
          )}
        </div>

        {itens.length === 0 ? (
          <p className="text-slate-600 text-sm text-center py-6">Nenhuma peça incluída ainda.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {itens.map((i) => (
              <li
                key={i.id}
                className="py-3 flex flex-wrap items-center gap-x-2 sm:gap-x-4 gap-y-2"
              >
                <div className="flex-1 min-w-[220px]">
                  <div className="font-medium">{i.descricao}</div>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    {codigosDoItem(i).map(({ sistema, codigo }) => (
                      <span
                        key={sistema}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-600"
                      >
                        {sistema}
                        {botaoCopiar(codigo, `${sistema}-${i.id}`, `código ${sistema} ${codigo}`)}
                      </span>
                    ))}
                  </div>
                  {i.pecas?.sku_infopoint && (
                    <p className="text-xs text-slate-600 mt-1">
                      Estoque matriz: {i.pecas.estoque_cache ?? '—'}
                      {i.pecas.endereco_estoque && ` • Endereço: ${i.pecas.endereco_estoque}`}
                    </p>
                  )}
                </div>
                <label className="text-xs text-slate-600">
                  Qtd.
                  <input
                    // A chave faz o campo voltar ao valor salvo quando ele muda
                    key={`q-${i.quantidade}`}
                    inputMode="decimal"
                    disabled={!aberta}
                    defaultValue={numeroComVirgula(i.quantidade)}
                    onBlur={(e) => {
                      const valor = lerNumero(e.target.value);
                      if (valor === i.quantidade) return;
                      if (valor && valor > 0) mudarItem(i, { quantidade: valor });
                      else e.target.value = numeroComVirgula(i.quantidade);
                    }}
                    className="block w-16 mt-0.5 px-2 py-1.5 text-sm text-slate-900 rounded-md border border-slate-300 disabled:bg-slate-50"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Preço unit.
                  <input
                    key={`p-${i.preco_unitario}`}
                    inputMode="decimal"
                    disabled={!aberta}
                    placeholder="A definir"
                    defaultValue={
                      i.preco_unitario === null ? '' : numeroComVirgula(i.preco_unitario, 2)
                    }
                    onBlur={(e) => {
                      const texto = e.target.value.trim();
                      const valor = lerNumero(texto);
                      if (valor === i.preco_unitario && (valor !== null || !texto)) return;
                      if (!texto || (valor !== null && valor >= 0)) {
                        mudarItem(i, { preco_unitario: valor });
                      } else {
                        e.target.value =
                          i.preco_unitario === null ? '' : numeroComVirgula(i.preco_unitario, 2);
                      }
                    }}
                    className="block w-24 mt-0.5 px-2 py-1.5 text-sm text-slate-900 rounded-md border border-slate-300 disabled:bg-slate-50"
                  />
                </label>
                <div className="w-24 text-right text-sm font-bold">
                  {i.preco_unitario === null
                    ? '—'
                    : formatarMoeda(valorDoItem(i))}
                </div>
                {aberta && (
                  <button
                    type="button"
                    onClick={() => removerItem(i)}
                    aria-label={`Remover ${i.descricao}`}
                    className="text-slate-400 hover:text-red-600 p-2"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {itens.length > 0 && (
          <div className="flex flex-wrap items-baseline justify-end gap-x-3 mt-4">
            {semPreco > 0 && (
              <span className="text-sm text-amber-800">
                {semPreco} {semPreco === 1 ? 'item sem preço' : 'itens sem preço'}, fora do total
              </span>
            )}
            <span className="text-lg font-bold">Total {formatarMoeda(total)}</span>
          </div>
        )}
      </section>

      {itens.length > 0 && <EnviarOrdem ordem={ordem} itens={itens} />}

      {aberta && pergunta === 'sem-mao-de-obra' && !temMaoDeObra && (
        <div role="alert" className="rounded-xl bg-amber-50 border border-amber-300 text-amber-950 p-4">
          <p className="font-semibold">Falta a mão de obra nesta OS.</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={irParaMaoDeObra} className={BOTAO}>
              Incluir mão de obra
            </button>
            <button type="button" onClick={salvarEmOrcamento} className={BOTAO_CLARO}>
              Salvar sem mão de obra
            </button>
          </div>
        </div>
      )}

      {aberta && pergunta === 'lancada' && (
        <div role="alert" className="rounded-xl bg-amber-50 border border-amber-300 text-amber-950 p-4">
          <p className="font-semibold">A OS {ordem.numero} já foi lançada no sistema?</p>
          <p className="text-sm mt-1">
            Ela sai de &quot;Em orçamento&quot; e vai para &quot;Já lançadas no sistema&quot;.
            {!temMaoDeObra && ' Atenção: ela está sem mão de obra.'}
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              type="button"
              disabled={salvando}
              onClick={() => salvarOrdem({ situacao: 'lancada' })}
              className={BOTAO}
            >
              <Check className="w-4 h-4" />
              Sim, já lancei
            </button>
            <button type="button" onClick={() => setPergunta('')} className={BOTAO_CLARO}>
              Ainda não
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {aberta ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                temMaoDeObra ? salvarEmOrcamento() : setPergunta('sem-mao-de-obra')
              }
              className={BOTAO}
            >
              <Save className="w-4 h-4" />
              Salvar em orçamento
            </button>
            <button
              type="button"
              disabled={salvando || itens.length === 0}
              onClick={() => setPergunta('lancada')}
              className={BOTAO_CLARO}
            >
              <Check className="w-4 h-4" />
              Já lancei no sistema
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={salvando}
            onClick={() => salvarOrdem({ situacao: 'aberta' })}
            className={BOTAO_CLARO}
          >
            <RotateCcw className="w-4 h-4" />
            Reabrir para corrigir
          </button>
        )}

        {confirmandoExclusao ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Excluir a OS {ordem.numero} e as peças dela?</span>
            <button
              type="button"
              disabled={salvando}
              onClick={excluirOrdem}
              className="bg-red-700 hover:bg-red-800 text-white font-semibold px-3 py-2 rounded-lg"
            >
              Sim, excluir
            </button>
            <button
              type="button"
              onClick={() => setConfirmandoExclusao(false)}
              className="font-semibold text-slate-700 px-3 py-2"
            >
              Não
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmandoExclusao(true)}
            className="text-sm font-medium text-slate-600 hover:text-red-700"
          >
            Excluir esta OS
          </button>
        )}
      </div>
    </div>
  );
}
