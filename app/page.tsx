'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import CatalogoDeMaquinas from '@/components/CatalogoDeMaquinas';
import Logo from '@/components/Logo';
import { Maquina } from '@/lib/catalogo';
import { supabase } from '@/lib/supabase';
import { Wrench, Phone, Layers, ClipboardList, PackagePlus, ScanBarcode } from 'lucide-react';

export default function Home() {
  const [equipamentos, setEquipamentos] = useState<Maquina[]>([]);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    async function carregarEquipamentos() {
      if (!supabase) {
        setCarregando(false);
        return;
      }
      const { data, error } = await supabase
        .from('equipamentos')
        .select('*')
        .eq('ativo', true)
        .order('marca', { ascending: true });

      if (data) setEquipamentos(data);
      if (error) setErro(true);
      setCarregando(false);
    }
    carregarEquipamentos();
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Catálogo de Peças</h1>
              <p className="text-orange-100 text-sm">
                Taguatinga • Planaltina • Núcleo Bandeirante • Distribuidora
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/orcamentos"
              className="inline-flex items-center justify-center gap-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <ClipboardList className="w-4 h-4" />
              Orçamentos
            </Link>
            <Link
              href="/oficina"
              className="inline-flex items-center justify-center gap-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <Wrench className="w-4 h-4" />
              Oficina
            </Link>
            <Link
              href="/pedidos-de-pecas"
              className="inline-flex items-center justify-center gap-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <PackagePlus className="w-4 h-4" />
              Pedidos de peças
            </Link>
            <Link
              href="/series"
              className="inline-flex items-center justify-center gap-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold px-4 py-2 rounded-lg text-sm transition"
            >
              <ScanBarcode className="w-4 h-4" />
              Séries STIHL
            </Link>
            <a
              href="https://wa.me/5561996539692"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-white text-orange-700 font-semibold px-4 py-2 rounded-lg text-sm hover:bg-orange-50 transition"
            >
              <Phone className="w-4 h-4" />
              Falar no WhatsApp
            </a>
          </div>
        </div>
      </header>

      <section className="max-w-5xl mx-auto px-4 py-8">
        {carregando ? (
          <p className="text-slate-500 text-center py-12">Carregando catálogo...</p>
        ) : erro ? (
          <p role="alert" className="text-red-700 text-center py-12">
            Não foi possível carregar o catálogo. Confira a internet e abra a página de novo.
          </p>
        ) : equipamentos.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center">
            <Layers className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h2 className="text-lg font-semibold text-slate-800 mb-1">
              Catálogo pronto para receber equipamentos
            </h2>
            <p className="text-slate-500 text-sm max-w-md mx-auto">
              A conexão com o Supabase já está estruturada. Assim que você cadastrar os primeiros
              modelos na tabela <strong>equipamentos</strong>, eles aparecerão aqui com busca rápida
              e acesso às vistas explodidas.
            </p>
          </div>
        ) : (
          <Suspense>
            <CatalogoDeMaquinas
              maquinas={equipamentos}
              pagina="/"
              destino="/equipamento"
              chamada="Ver desenhos e peças"
            />
          </Suspense>
        )}
      </section>
    </main>
  );
}
