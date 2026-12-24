'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import Logo from '@/components/Logo';
import RotaDoDia from '@/components/entregas/RotaDoDia';
import { useLoja } from '@/lib/lojas';

export default function EntregasPage() {
  const loja = useLoja();
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center gap-3">
          <Logo />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Entregas</h1>
            <p className="text-orange-100 text-xs">Rota do dia e localização do motorista</p>
          </div>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-4 py-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para o catálogo
        </Link>
        {loja ? (
          <RotaDoDia loja={loja} />
        ) : (
          <p className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-700">
            Clique em <strong>Sair</strong>, no alto da tela, e entre com a senha da sua loja.
          </p>
        )}
      </div>
    </main>
  );
}
