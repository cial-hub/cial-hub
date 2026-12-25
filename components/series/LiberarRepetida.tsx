'use client';

import { KeyboardEvent, useState } from 'react';
import { Lock } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO } from '@/components/oficina/comum';
import { GERENTE } from '@/lib/lojas';
import { clienteTemporario } from '@/lib/supabase';
import { Operacao, mensagemDeErro } from './comum';
import { CampoQuem } from './Pessoas';

const rotulo = 'block text-sm font-medium text-slate-700';

export interface Liberacao {
  id: string;
  quem: string;
}

export function EtiquetaDeLiberada() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-red-700 text-white px-2 py-0.5 text-xs font-semibold">
      <Lock className="w-3.5 h-3.5" />
      Número repetido, liberado com senha
    </span>
  );
}

// O gerente entra só para esta liberação, sem mexer na entrada da loja. Quem confere a senha e
// grava a liberação é o Supabase.
export default function LiberarRepetida({
  serie,
  operacao,
  aoLiberar,
}: {
  serie: string;
  operacao: Operacao;
  aoLiberar: (l: Liberacao) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState('');
  const [quem, setQuem] = useState('');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function liberar() {
    if (enviando || !senha || !quem || motivo.trim().length < 3) return;
    setEnviando(true);
    setErro('');
    const acesso = clienteTemporario('cial-series-liberar');
    const entrada = await acesso.auth.signInWithPassword({ email: GERENTE.usuario, password: senha });
    setSenha('');
    if (entrada.error) {
      setEnviando(false);
      return setErro(
        entrada.error.code === 'invalid_credentials'
          ? 'Senha do gerente incorreta.'
          : entrada.error.status === 429
            ? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
            : 'Não foi possível conferir a senha. Confira a internet e tente de novo.'
      );
    }
    const { data, error } = await acesso.rpc('serie_liberar_repetida', {
      p_serie: serie,
      p_operacao: operacao,
      p_quem: quem,
      p_motivo: motivo,
    });
    await acesso.auth.signOut({ scope: 'local' });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    aoLiberar({ id: data as string, quem });
  }

  // Fica dentro do formulário do registro: Enter aqui libera, não registra
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    liberar();
  };

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className={BOTAO_CLARO}>
        <Lock className="w-4 h-4" />
        Liberar com senha
      </button>
    );
  }
  return (
    <div className="rounded-lg border border-red-300 bg-white p-4 space-y-3">
      <div className="grid sm:grid-cols-2 gap-4">
        <CampoQuem rotulo="Quem está liberando" valor={quem} aoMudar={setQuem} />
        <label className={rotulo}>
          Senha do gerente
          {/* new-password: o navegador não oferece guardar no computador da loja */}
          <input
            type="password"
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            onKeyDown={aoTeclar}
            className={CAMPO}
          />
        </label>
      </div>
      <label className={rotulo}>
        Motivo
        <input
          maxLength={200}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          onKeyDown={aoTeclar}
          className={CAMPO}
        />
      </label>
      {erro && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={enviando || !senha || !quem || motivo.trim().length < 3}
          onClick={liberar}
          className={BOTAO}
        >
          {enviando ? 'Conferindo...' : 'Liberar esta série'}
        </button>
        <button type="button" disabled={enviando} onClick={() => setAberto(false)} className={BOTAO_CLARO}>
          Voltar
        </button>
      </div>
    </div>
  );
}
