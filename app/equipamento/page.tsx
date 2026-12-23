'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { ArrowLeft, Search, Phone, Wrench, Layers } from 'lucide-react';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabase = supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

interface Equipamento {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
  descricao: string | null;
}

interface VistaExplodida {
  id: string;
  equipamento_id: string;
  titulo: string;
  ordem: number;
  imagem_url: string;
}

interface Peca {
  id: string;
  marca: string;
  codigo_fabricante: string;
  nome: string;
  sku_infopoint?: string | null;
  preco_referencia?: number | null;
}

function EquipamentoConteudo() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';

  const [equipamento, setEquipamento] = useState<Equipamento | null>(null);
  const [vistas, setVistas] = useState<VistaExplodida[]>([]);
  const [vistaAtiva, setVistaAtiva] = useState<VistaExplodida | null>(null);
  const [pecas, setPecas] = useState<Peca[]>([]);
  const [buscaPeca, setBuscaPeca] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    async function carregarDados() {
      if (!supabase || !id) {
        setCarregando(false);
        return;
      }

      const { data: eq } = await supabase
        .from('equipamentos')
        .select('*')
        .eq('id', id)
        .single();

      if (eq) {
        setEquipamento(eq);

        const { data: vs } = await supabase
          .from('vistas_explodidas')
          .select('*')
          .eq('equipamento_id', eq.id)
          .order('ordem', { ascending: true });

        if (vs && vs.length > 0) {
          setVistas(vs);
          setVistaAtiva(vs[0]);
        }

        const { data: ps } = await supabase
          .from('pecas')
          .select('id, marca, codigo_fabricante, nome, sku_infopoint, preco_referencia')
          .ilike('marca', eq.marca)
          .order('codigo_fabricante', { ascending: true });

        if (ps) setPecas(ps);
      }

      setCarregando(false);
    }
    carregarDados();
  }, [id]);

  const pecasFiltradas = pecas.filter(
    (p) =>
      p.nome.toLowerCase().includes(buscaPeca.toLowerCase()) ||
      p.codigo_fabricante.toLowerCase().includes(buscaPeca.toLowerCase())
  );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <Wrench className="w-7 h-7" />
            <div>
              <h1 className="text-xl font-bold tracking-tight">CIAL — Catálogo de Peças</h1>
              <p className="text-orange-100 text-xs">
                Taguatinga • Planaltina • Núcleo Bandeirante • Distribuidora
              </p>
            </div>
          </div>
          <a
            href="https://wa.me/5561996539692"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 bg-white text-orange-700 font-semibold px-4 py-2 rounded-lg text-sm hover:bg-orange-50 transition"
          >
            <Phone className="w-4 h-4" />
            Orçamento no WhatsApp
          </a>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 py-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para o catálogo
        </Link>

        {carregando ? (
          <p className="text-slate-500 text-center py-12">Carregando vistas e peças...</p>
        ) : !equipamento ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
            <p className="text-slate-600">Equipamento não encontrado.</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-orange-600">
                {equipamento.marca} • {equipamento.categoria}
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mt-1">{equipamento.modelo}</h2>
              {equipamento.descricao && (
                <p className="text-sm text-slate-600 mt-1">{equipamento.descricao}</p>
              )}
            </div>

            {vistas.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center">
                <Layers className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-slate-600 text-sm">
                  Nenhuma vista explodida cadastrada para este equipamento ainda.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-base font-bold text-slate-900 mb-3">Vistas Explodidas</h3>
                <div className="flex flex-wrap gap-2 mb-4">
                  {vistas.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setVistaAtiva(v)}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
                        vistaAtiva?.id === v.id
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-orange-300'
                      }`}
                    >
                      {v.ordem}. {v.titulo}
                    </button>
                  ))}
                </div>

                {vistaAtiva && (
                  <div className="border border-slate-200 rounded-lg bg-white overflow-auto p-2">
                    <img
                      src={vistaAtiva.imagem_url}
                      alt={vistaAtiva.titulo}
                      className="w-full max-w-4xl mx-auto h-auto"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <h3 className="text-base font-bold text-slate-900">
                  Peças ({pecasFiltradas.length})
                </h3>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={buscaPeca}
                    onChange={(e) => setBuscaPeca(e.target.value)}
                    placeholder="Filtrar por código ou nome..."
                    className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">Código</th>
                      <th className="py-2 pr-4 font-semibold">Descrição da peça</th>
                      <th className="py-2 font-semibold text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pecasFiltradas.map((p) => {
                      const msg = encodeURIComponent(
                        `Olá, gostaria de consultar preço/estoque da peça ${p.codigo_fabricante} - ${p.nome} (${equipamento.modelo}).`
                      );
                      return (
                        <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {p.codigo_fabricante}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-800">{p.nome}</td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <a
                              href={`https://wa.me/5561996539692?text=${msg}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:text-orange-800"
                            >
                              Cotar no WhatsApp
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export default function EquipamentoPage() {
  return (
    <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
      <EquipamentoConteudo />
    </Suspense>
  );
}
