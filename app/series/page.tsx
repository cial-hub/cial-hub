'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import Logo from '@/components/Logo';
import ConferirSerie from '@/components/series/ConferirSerie';
import ConsultaDeSeries from '@/components/series/ConsultaDeSeries';
import EntradaPorNota from '@/components/series/EntradaPorNota';
import EstoqueInicial from '@/components/series/EstoqueInicial';
import LojaParceira from '@/components/series/LojaParceira';
import NotasDoEmail from '@/components/series/NotasDoEmail';
import Painel from '@/components/series/Painel';
import FormularioDeSerie from '@/components/series/FormularioDeSerie';
import Pendencias from '@/components/series/Pendencias';
import SaidaPorNota from '@/components/series/SaidaPorNota';
import TrocasDeChassi from '@/components/series/TrocaDeChassi';
import CadastroDePessoas from '@/components/series/Pessoas';
import RelatorioDeSeries from '@/components/series/RelatorioDeSeries';

const ABAS = [
  'Painel',
  'Conferir',
  'Registrar',
  'Entrada por nota',
  'Saída por nota',
  'Notas do e-mail',
  'Estoque inicial',
  'Loja parceira',
  'Consultar',
  'Relatório',
  'Trocas de chassi',
  'Pendências',
  'Equipe',
] as const;

export default function SeriesPage() {
  const [tentativa, setTentativa] = useState(0);
  const [aba, setAba] = useState<(typeof ABAS)[number]>('Conferir');
  // No endereço só das séries não há catálogo de peças para voltar
  const [enderecoProprio, setEnderecoProprio] = useState(false);
  useEffect(() => {
    setEnderecoProprio(window.location.hostname.includes('serie'));
    // /series#painel abre direto no painel
    if (window.location.hash === '#painel') setAba('Painel');
  }, []);
  const [planilha, setPlanilha] = useState<File | null>(null);
  function abrirPlanilha(arquivo: File) {
    setPlanilha(arquivo);
    irPara('Estoque inicial');
  }
  // ZIP aberto na aba Registrar: a baixa de várias notas tem aba própria
  const [zip, setZip] = useState<File | null>(null);
  function abrirZip(arquivo: File) {
    setZip(arquivo);
    irPara('Saída por nota');
  }
  function irPara(destino: (typeof ABAS)[number]) {
    setAba(destino);
    window.scrollTo(0, 0);
  }
  // Cancelar: a tela volta em branco e nada é gravado
  function recomecar() {
    setTentativa((n) => n + 1);
    window.scrollTo(0, 0);
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <header className="bg-orange-600 text-white shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center gap-3">
          <Logo />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Séries STIHL</h1>
            <p className="text-orange-100 text-xs">Série, modelo e movimentação das máquinas</p>
          </div>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-4 py-6">
        {!enderecoProprio && (
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-orange-600 mb-5"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar para o catálogo
          </Link>
        )}
        <div className="flex flex-wrap gap-2 mb-5">
          {ABAS.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={aba === a}
              onClick={() => setAba(a)}
              className={`px-3 py-2 rounded-lg text-sm font-medium border transition ${
                aba === a
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
              }`}
            >
              {a}
            </button>
          ))}
        </div>
        {aba === 'Painel' && <Painel irPara={irPara} />}
        {aba === 'Conferir' && <ConferirSerie />}
        {aba === 'Registrar' && (
          <FormularioDeSerie
            key={tentativa}
            aoCancelar={recomecar}
            aoAbrirPlanilha={abrirPlanilha}
            aoAbrirZip={abrirZip}
          />
        )}
        {aba === 'Entrada por nota' && (
          <EntradaPorNota key={tentativa} aoCancelar={recomecar} aoAbrirPlanilha={abrirPlanilha} />
        )}
        {aba === 'Saída por nota' && (
          <SaidaPorNota key={tentativa} zip={zip} aoReceber={() => setZip(null)} aoCancelar={recomecar} />
        )}
        {aba === 'Notas do e-mail' && <NotasDoEmail />}
        {aba === 'Estoque inicial' && (
          <EstoqueInicial planilha={planilha} aoReceber={() => setPlanilha(null)} />
        )}
        {aba === 'Loja parceira' && <LojaParceira />}
        {aba === 'Consultar' && <ConsultaDeSeries />}
        {aba === 'Relatório' && <RelatorioDeSeries />}
        {aba === 'Trocas de chassi' && <TrocasDeChassi />}
        {aba === 'Pendências' && <Pendencias />}
        {aba === 'Equipe' && <CadastroDePessoas />}
      </div>
    </main>
  );
}
