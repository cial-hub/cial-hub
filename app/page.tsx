'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Logo from '@/components/Logo';
import { supabase } from '@/lib/supabase';
import { Search, Wrench, Phone, Layers, ChevronRight, ClipboardList } from 'lucide-react';

interface Equipamento {
  id: string;
  marca: string;
  categoria: string;
  modelo: string;
  descricao: string | null;
  foto_capa_url: string | null;
}

export default function Home() {
  const [equipamentos, setEquipamentos] = useState<Equipamento[]>([]);
  const [busca, setBusca] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    async function carregarEquipamentos() {
      if (!supabase) {
        setCarregando(false);
        return;
      }
      const { data } = await supabase
        .from('equipamentos')
        .select('*')
        .eq('ativo', true)
        .order('marca', { ascending: true });

      if (data) setEquipamentos(data);
      setCarregando(false);
    }
    carregarEquipamentos();
  }, []);

  const filtrados = equipamentos.filter(
    (item) =>
      item.modelo.toLowerCase().includes(busca.toLowerCase()) ||
      item.marca.toLowerCase().includes(busca.toLowerCase()) ||
      item.categoria.toLowerCase().includes(busca.toLowerCase())
  );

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
        <div className="relative mb-8">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3.5" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por modelo, marca ou categoria (ex.: MS 162, FS 220, Motobomba)..."
            className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        {carregando ? (
          <p className="text-slate-500 text-center py-12">Carregando catálogo...</p>
        ) : filtrados.length === 0 ? (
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtrados.map((item) => (
              <Link
                key={item.id}
                href={`/equipamento?id=${item.id}`}
                className="group bg-white rounded-xl border border-slate-200 p-4 shadow-sm hover:shadow-md hover:border-orange-300 transition block"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-orange-600 mb-1">
                      {item.marca} • {item.categoria}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 group-hover:text-orange-700 transition">
                      {item.modelo}
                    </h3>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-orange-600 mt-1 shrink-0" />
                </div>
                {item.descricao && (
                  <p className="text-sm text-slate-600 mt-1 line-clamp-2">{item.descricao}</p>
                )}
                <div className="mt-3 text-xs font-semibold text-orange-600">
                  Ver vistas explodidas e peças →
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
