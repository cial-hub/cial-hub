'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import CampoQuantidade from '@/components/CampoQuantidade';
import ConferirPeca from '@/components/pedidos/ConferirPeca';
import { supabase } from '@/lib/supabase';

// Usa o catálogo aberto (pedido_maquina): sem preço, estoque nem código do fabricante.
// Quem já entrou com a senha da loja vê também o código do fabricante e o endereço.

// A Infopoint só informa o estoque e o endereço da Matriz
const LOJA_DO_ESTOQUE = 'Taguatinga';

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

export interface Escolha {
  // Id da peça, ou o código digitado quando ela não foi escolhida no desenho
  chave: string;
  nome: string;
  codigo: string | null;
  // Só para quem entrou com a senha da loja
  fabricante: string | null;
  endereco: string | null;
  // Nulo quando a Infopoint não informa, que é diferente de zero
  estoque: number | null;
  quantidade: number;
  digitada: boolean;
  equipamentoId: string | null;
  maquina: string | null;
  numero: string | null;
  desenho: { url: string; x: number; y: number } | null;
}

interface Conferencia {
  peca_id: string;
  pecas: {
    codigo_fabricante: string;
    endereco_estoque: string | null;
    estoque_cache: number | null;
  } | null;
}

export type Mudar = (peca: Omit<Escolha, 'quantidade'>, quantidade: number) => void;

function EstoqueEEndereco({ peca }: { peca: Omit<Escolha, 'quantidade'> }) {
  if (!peca.codigo)
    return (
      <span className="block text-xs text-slate-500">
        Sem código na Infopoint: estoque e endereço não informados
      </span>
    );
  const estoque = peca.estoque ?? null;
  return (
    <>
      <span className="block text-xs text-slate-700">
        Estoque em {LOJA_DO_ESTOQUE}:{' '}
        <strong className={estoque ? 'text-emerald-700' : 'text-red-700'}>
          {estoque === null ? 'não informado' : `${estoque} un.`}
        </strong>
      </span>
      <span className="block text-xs text-slate-700">
        Endereço: {peca.endereco ? <strong>{peca.endereco}</strong> : 'não cadastrado na Infopoint'}
      </span>
    </>
  );
}

// Para conferir a peça antes de pedir. Só quem entrou com a senha tem o código do fabricante,
// e só para essa pessoa aparecem estoque e endereço.
export function DadosDaPeca({ peca }: { peca: Omit<Escolha, 'quantidade'> }) {
  return (
    <>
      {peca.fabricante && (
        <span className="block font-mono text-xs font-semibold text-orange-700">
          {peca.fabricante}
        </span>
      )}
      {peca.codigo && (
        <span className="block text-xs text-slate-500">
          {peca.fabricante ? 'Infopoint' : 'Cód.'} {peca.codigo}
        </span>
      )}
      {peca.fabricante && <EstoqueEEndereco peca={peca} />}
    </>
  );
}

export function Contador({
  peca,
  quantidade,
  mudar,
  aoIncluir,
}: {
  peca: Omit<Escolha, 'quantidade'>;
  quantidade: number;
  mudar: Mudar;
  aoIncluir?: () => void;
}) {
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
      onClick={aoIncluir ?? (() => mudar(peca, 1))}
      aria-label={`Incluir ${peca.nome}`}
      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-semibold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"
    >
      <Plus className="w-4 h-4" />
      Incluir
    </button>
  );
}

const comparar = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });

export default function PecasDaMaquina({
  id,
  voltar,
  quantidadeDe,
  mudar,
}: {
  id: string;
  voltar: string;
  quantidadeDe: (chave: string) => number;
  mudar: Mudar;
}) {
  const [maquina, setMaquina] = useState<{ nome: string; vistas: Vista[]; pecas: Peca[] } | null>(
    null
  );
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [vistaId, setVistaId] = useState('');
  // Peça aberta na janela de conferir
  const [aberta, setAberta] = useState<string | null>(null);
  const [conferencia, setConferencia] = useState<Conferencia[]>([]);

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

  // Sem senha não pergunta; e o banco recusa a leitura de quem não está em acesso_catalogo
  useEffect(() => {
    let atual = true;
    async function carregar() {
      setConferencia([]);
      if (!supabase || !vistaId) return;
      const { data: acesso } = await supabase.auth.getSession();
      if (!acesso.session) return;
      const { data } = await supabase
        .from('vista_hotspots')
        .select('peca_id, pecas(codigo_fabricante, endereco_estoque, estoque_cache)')
        .eq('vista_id', vistaId)
        .returns<Conferencia[]>();
      if (atual && data) setConferencia(data);
    }
    carregar();
    return () => {
      atual = false;
    };
  }, [vistaId]);

  const vista = maquina?.vistas.find((v) => v.id === vistaId);

  // Uma linha por peça, com todos os números que ela tem neste desenho
  const linhas = useMemo(() => {
    if (!maquina || !vista) return [];
    return maquina.pecas
      .flatMap((peca) => {
        const pontos = vista.pontos.filter((p) => p.peca_id === peca.id);
        if (pontos.length === 0) return [];
        const dados = conferencia.find((c) => c.peca_id === peca.id)?.pecas;
        const numeros = Array.from(new Set(pontos.flatMap((p) => (p.numero ? [p.numero] : []))));
        return [
          {
            chave: peca.id,
            nome: peca.nome,
            codigo: peca.codigo,
            fabricante: dados?.codigo_fabricante ?? null,
            endereco: dados?.endereco_estoque ?? null,
            estoque: dados?.estoque_cache ?? null,
            digitada: false,
            equipamentoId: id,
            maquina: maquina.nome,
            numero: numeros.sort(comparar).join(', ') || null,
            desenho: { url: vista.imagem_url, x: pontos[0].x, y: pontos[0].y },
          },
        ];
      })
      .sort((a, b) => comparar(a.numero ?? '\uffff', b.numero ?? '\uffff'));
  }, [maquina, vista, id, conferencia]);

  if (situacao === 'carregando')
    return <p className="text-slate-500 text-center py-12">Carregando desenhos...</p>;
  if (situacao === 'erro')
    return (
      <p role="alert" className="text-red-700 text-center py-12">
        Não foi possível carregar. Confira a internet e abra a página de novo.
      </p>
    );
  if (!maquina) return <p className="text-slate-600 text-center py-12">Máquina não encontrada.</p>;

  const pecaAberta = linhas.find((l) => l.chave === aberta);

  return (
    <>
      <Link
        href={voltar}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-3"
      >
        <ArrowLeft className="w-4 h-4" />
        Escolher outra máquina (as peças continuam no pedido)
      </Link>
      <h2 className="text-2xl font-bold">{maquina.nome}</h2>
      {!vista ? (
        <p className="text-slate-600 py-8">Os desenhos desta máquina ainda não estão prontos.</p>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-700 mt-3">
            Parte da máquina
            <select
              value={vistaId}
              onChange={(e) => setVistaId(e.target.value)}
              className="mt-1 w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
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
                const linha = linhas.find((l) => l.chave === ponto.peca_id);
                if (!linha) return null;
                const quantidade = quantidadeDe(linha.chave);
                return (
                  <button
                    key={ponto.id}
                    type="button"
                    onClick={() => setAberta(linha.chave)}
                    style={{ left: `${ponto.x}%`, top: `${ponto.y}%` }}
                    title={linha.nome}
                    aria-label={`Nº ${ponto.numero}: incluir ${linha.nome}`}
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
          <p className="text-xs text-slate-600 mt-2">
            Toque no número do desenho ou em Incluir. No celular, arraste o desenho para o lado.
          </p>
          <ul className="mt-3 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {linhas.map((linha) => (
              <li key={linha.chave} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-10 shrink-0 text-center text-sm font-bold text-slate-600">
                  {linha.numero ?? '—'}
                </span>
                <span className="flex-1 min-w-0 text-sm">
                  {linha.nome}
                  <DadosDaPeca peca={linha} />
                </span>
                <Contador
                  peca={linha}
                  quantidade={quantidadeDe(linha.chave)}
                  mudar={mudar}
                  aoIncluir={() => setAberta(linha.chave)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {pecaAberta && (
        <ConferirPeca
          key={pecaAberta.chave}
          peca={pecaAberta}
          noPedido={quantidadeDe(pecaAberta.chave)}
          aoConfirmar={(quantidade) => mudar(pecaAberta, quantidade)}
          aoFechar={() => setAberta(null)}
        />
      )}
    </>
  );
}
