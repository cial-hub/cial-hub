'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Wrench } from 'lucide-react';
import ListaDeOrdens from '@/components/oficina/ListaDeOrdens';
import DetalheDaOrdem from '@/components/oficina/DetalheDaOrdem';
import { useLoja } from '@/lib/lojas';

function OficinaConteudo() {
  const id = useSearchParams().get('id') || '';
  const loja = useLoja();
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center gap-3">
          <Wrench className="w-7 h-7 shrink-0" />
          <div>
            <h1 className="text-xl font-bold tracking-tight">CIAL — Oficina</h1>
            <p className="text-orange-100 text-xs">Ordens de serviço e orçamento de peças</p>
          </div>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-4 py-6">
        <Link
          href={id ? '/oficina' : '/'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          {id ? 'Voltar para as OS' : 'Voltar para o catálogo'}
        </Link>
        {!loja ? (
          <p className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-700">
            A oficina separa as OS por loja. Clique em <strong>Sair</strong>, no alto da tela, e
            entre com a senha da sua loja.
          </p>
        ) : id ? (
          <DetalheDaOrdem key={id} id={id} />
        ) : (
          <ListaDeOrdens />
        )}
      </div>
    </main>
  );
}

export default function OficinaPage() {
  return (
    <Suspense fallback={<p className="text-slate-500 text-center py-12">Carregando...</p>}>
      <OficinaConteudo />
    </Suspense>
  );
}
