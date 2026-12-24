'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigation } from 'lucide-react';
import Logo from '@/components/Logo';
import { BOTAO, BOTAO_CLARO, formatarData } from '@/components/oficina/comum';
import { SituacaoDaParada, horaDe, linkDoMapa } from '@/lib/rotas';
import { supabase } from '@/lib/supabase';

const ENVIAR_A_CADA = 30_000;

interface RotaDoMotorista {
  dia: string;
  situacao: 'montagem' | 'em_andamento' | 'encerrada';
  saida: string | null;
  chegada: { nome: string; endereco: string } | null;
  paradas: { id: string; nome: string; endereco: string; nota: string | null; observacao: string | null; situacao: SituacaoDaParada }[];
}

// Abre pelo link enviado ao motorista. Quem protege são as funções motorista_* do banco.
export default function MotoristaPage() {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [rota, setRota] = useState<RotaDoMotorista | null>(null);
  const [tela, setTela] = useState<'carregando' | 'pronta' | 'invalida' | 'erro'>('carregando');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => setCodigo(window.location.hash.slice(1)), []);

  const carregar = useCallback(async () => {
    if (codigo === null) return;
    if (!codigo || !supabase) return setTela('invalida');
    const { data, error } = await supabase.rpc('motorista_ver_rota', { p_codigo: codigo });
    if (error) return setTela((t) => (t === 'pronta' ? t : 'erro'));
    setRota(data);
    setTela(data ? 'pronta' : 'invalida');
  }, [codigo]);

  // O escritório pode mudar a rota durante o dia
  useEffect(() => {
    carregar();
    const relogio = setInterval(carregar, 60_000);
    return () => clearInterval(relogio);
  }, [carregar]);

  async function chamar(funcao: string, dados: Record<string, string>) {
    if (ocupado) return;
    setOcupado(true);
    const { data, error } = await supabase!.rpc(funcao, { p_codigo: codigo, ...dados });
    setAviso(error || !data ? 'Não foi salvo. Confira a internet e toque de novo.' : '');
    await carregar();
    setOcupado(false);
  }

  const emRota = rota?.situacao === 'em_andamento';
  const localizacao = useLocalizacao(codigo, emRota);

  if (tela !== 'pronta' || !rota) {
    return (
      <main className="min-h-screen bg-slate-50 grid place-items-center p-6 text-center text-slate-700">
        <div className="space-y-4">
          <p>
            {tela === 'carregando' ? 'Carregando...' : tela === 'erro'
              ? 'Não foi possível carregar a rota. Confira a internet.'
              : 'Este link não vale mais. Peça o link do dia ao escritório.'}
          </p>
          {tela === 'erro' && <button type="button" onClick={carregar} className={BOTAO}>Tentar de novo</button>}
        </div>
      </main>
    );
  }

  const proxima = rota.paradas.find((p) => p.situacao === 'pendente');
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 pb-12">
      <header className="bg-orange-600 text-white px-4 py-4 flex items-center gap-3">
        <Logo />
        <h1 className="text-lg font-bold">Rota de {formatarData(rota.dia)}</h1>
      </header>
      <div className="max-w-xl mx-auto px-4 py-5 space-y-4">
        {rota.situacao === 'montagem' && (
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <p>
              Ao iniciar, o escritório e as filiais passam a ver a sua localização. Ela para de ser enviada
              quando você encerra a rota.
            </p>
            <button type="button" disabled={ocupado || !rota.paradas.length} className={`${BOTAO} w-full py-4 text-lg`}
              onClick={() => chamar('motorista_mudar_rota', { p_situacao: 'em_andamento' })}>
              Iniciar rota
            </button>
          </section>
        )}
        {emRota && (
          <p role="status" className={`rounded-xl p-4 text-sm ${localizacao.erro ? 'bg-red-50 text-red-800 border border-red-300' : 'bg-emerald-50 text-emerald-900 border border-emerald-300'}`}>
            {localizacao.erro || (localizacao.enviadaEm ? `Localização enviada às ${horaDe(localizacao.enviadaEm)}.` : 'Procurando a sua localização...')}{' '}
            Ela só é enviada com esta página aberta na tela. Ao voltar do mapa, abra esta página de novo.
          </p>
        )}
        {rota.situacao === 'encerrada' && <p className="bg-white border border-slate-200 rounded-xl p-5 font-semibold">Rota encerrada. A localização não é mais enviada.</p>}
        {aviso && <p role="alert" className="text-red-700 font-medium">{aviso}</p>}

        {rota.saida && <p className="text-sm text-slate-600">Saída: {rota.saida}</p>}
        <ol className="space-y-3">
          {rota.paradas.map((p, i) => (
            <li key={p.id} className={`bg-white rounded-xl p-4 border-2 ${p === proxima && emRota ? 'border-orange-500' : 'border-slate-200'}`}>
              <p className="text-lg font-bold break-words">{i + 1}. {p.nome}</p>
              <p className="text-slate-700 break-words">{p.endereco}</p>
              <p className="text-sm text-slate-600">{[p.nota && `Nota ${p.nota}`, p.observacao].filter(Boolean).join(' • ')}</p>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <a href={linkDoMapa(p.endereco)} target="_blank" rel="noopener noreferrer" className={`${BOTAO_CLARO} col-span-2 py-3`}>
                  <Navigation className="w-4 h-4" />Abrir no mapa
                </a>
                {emRota && ([['entregue', 'Entregue', 'bg-emerald-700'], ['nao_entregue', 'Não entregue', 'bg-red-700']] as const).map(([valor, texto, cor]) => (
                  <button key={valor} type="button" disabled={ocupado} aria-pressed={p.situacao === valor}
                    className={`py-3 rounded-lg font-semibold border disabled:opacity-60 ${p.situacao === valor ? `${cor} text-white border-transparent` : 'border-slate-300'}`}
                    onClick={() => chamar('motorista_marcar', { p_parada: p.id, p_situacao: p.situacao === valor ? 'pendente' : valor })}>
                    {texto}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ol>
        {rota.chegada && (
          <a href={linkDoMapa(rota.chegada.endereco)} target="_blank" rel="noopener noreferrer" className={`${BOTAO_CLARO} w-full py-3`}>
            <Navigation className="w-4 h-4" />Voltar para {rota.chegada.nome}
          </a>
        )}
        {emRota && (
          <button type="button" disabled={ocupado} className={`${BOTAO_CLARO} w-full py-3`}
            onClick={() => chamar('motorista_mudar_rota', { p_situacao: 'encerrada' })}>
            Encerrar rota{proxima ? ' com entregas pendentes' : ''}
          </button>
        )}
        {rota.situacao === 'encerrada' && (
          <button type="button" disabled={ocupado} className={`${BOTAO_CLARO} w-full py-3`}
            onClick={() => chamar('motorista_mudar_rota', { p_situacao: 'em_andamento' })}>
            Reabrir rota
          </button>
        )}
      </div>
    </main>
  );
}

function useLocalizacao(codigo: string | null, ativa: boolean) {
  const [enviadaEm, setEnviadaEm] = useState('');
  const [erro, setErro] = useState('');
  const ultima = useRef<GeolocationCoordinates | null>(null);

  useEffect(() => {
    if (!ativa || !codigo) return;
    if (!navigator.geolocation) {
      setErro('Este celular não informa a localização.');
      return;
    }
    let ultimoEnvio = 0;
    let tela: WakeLockSentinel | null = null;
    let fim = false;

    const enviar = async () => {
      const c = ultima.current;
      if (!c || Date.now() - ultimoEnvio < ENVIAR_A_CADA) return;
      ultimoEnvio = Date.now();
      ultima.current = null;
      const { data, error } = await supabase!.rpc('motorista_enviar_posicao', {
        p_codigo: codigo, p_lat: c.latitude, p_lng: c.longitude, p_precisao: c.accuracy,
      });
      if (fim) return;
      if (error || !data) setErro('A localização não foi enviada. Confira a internet.');
      else {
        setErro('');
        setEnviadaEm(new Date().toISOString());
      }
    };
    const vigia = navigator.geolocation.watchPosition(
      (p) => {
        ultima.current = p.coords;
        enviar();
      },
      (e) => setErro(e.code === e.PERMISSION_DENIED
        ? 'A localização está bloqueada. Libere nas permissões do navegador.'
        : 'Sem sinal de localização no momento.'),
      { enableHighAccuracy: true, maximumAge: 10_000 }
    );
    const relogio = setInterval(enviar, 5_000);
    // Mantém a tela acesa; o navegador solta o bloqueio quando a página sai da frente
    const acender = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const nova = await navigator.wakeLock?.request('screen');
        if (fim) nova?.release();
        else tela = nova ?? null;
      } catch {
        // Economia de bateria pode recusar; a rota segue sem isso
      }
    };
    acender();
    document.addEventListener('visibilitychange', acender);
    return () => {
      fim = true;
      ultima.current = null;
      navigator.geolocation.clearWatch(vigia);
      clearInterval(relogio);
      document.removeEventListener('visibilitychange', acender);
      tela?.release();
    };
  }, [ativa, codigo]);

  return { enviadaEm, erro };
}
