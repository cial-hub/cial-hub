'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO } from '@/components/oficina/comum';
import { LOJAS, useLoja } from '@/lib/lojas';
import { supabase } from '@/lib/supabase';
import { mensagemDeErro } from './comum';

const NOVO = '__novo__';
const rotuloCss = 'block text-sm font-medium text-slate-700';

interface Pessoa {
  id: string;
  nome: string;
  loja: string | null;
}

function usePessoas() {
  // null = carregando
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const carregar = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('serie_pessoas')
      .select('id, nome, loja')
      .eq('ativo', true)
      .order('nome')
      .returns<Pessoa[]>();
    setFalhou(Boolean(error));
    setPessoas(data ?? []);
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return { pessoas, falhou, carregar };
}

async function cadastrar(nome: string, loja: string | null) {
  if (!supabase) return { nome: '', erro: 'Sem conexão' };
  const { data, error } = await supabase.rpc('serie_cadastrar_pessoa', { p_nome: nome, p_loja: loja });
  return { nome: (data as string) ?? '', erro: error ? mensagemDeErro(error) : '' };
}

// Escolha de quem recebeu ou conferiu. O nome que falta pode ser cadastrado aqui mesmo.
export function CampoQuem({
  rotulo,
  valor,
  aoMudar,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (nome: string) => void;
}) {
  const loja = useLoja();
  const { pessoas, falhou, carregar } = usePessoas();
  const [cadastrando, setCadastrando] = useState(false);
  const [novo, setNovo] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  // O aparelho lembra o último nome usado; se ele não está no cadastro, precisa escolher de novo
  useEffect(() => {
    if (pessoas && !falhou && valor && !pessoas.some((p) => p.nome === valor)) aoMudar('');
  }, [pessoas, falhou, valor, aoMudar]);

  async function salvar() {
    if (salvando || !novo.trim()) return;
    setSalvando(true);
    const r = await cadastrar(novo, loja);
    if (!r.erro) await carregar();
    setSalvando(false);
    setErro(r.erro);
    if (r.erro) return;
    aoMudar(r.nome);
    setCadastrando(false);
    setNovo('');
  }

  // Sem a lista, digitar o nome não pode impedir o registro
  if (falhou) {
    return (
      <label className={rotuloCss}>
        {rotulo}
        <input required maxLength={60} value={valor} onChange={(e) => aoMudar(e.target.value)} className={CAMPO} />
      </label>
    );
  }

  if (cadastrando || pessoas?.length === 0) {
    return (
      <div className="space-y-2">
        <label className={rotuloCss}>
          {rotulo}: cadastrar nome
          <input
            required
            autoFocus={cadastrando}
            autoComplete="off"
            maxLength={60}
            placeholder="Nome e sobrenome"
            value={novo}
            onChange={(e) => {
              setNovo(e.target.value);
              setErro('');
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              salvar();
            }}
            className={CAMPO}
          />
        </label>
        {erro && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={salvando || !novo.trim()} onClick={salvar} className={BOTAO_CLARO}>
            <UserPlus className="w-4 h-4" />
            {salvando ? 'Salvando...' : 'Salvar nome'}
          </button>
          {cadastrando && (
            <button type="button" onClick={() => setCadastrando(false)} className={BOTAO_CLARO}>
              Voltar
            </button>
          )}
        </div>
      </div>
    );
  }

  const daqui = (pessoas ?? []).filter((p) => !loja || !p.loja || p.loja === loja);
  const deFora = (pessoas ?? []).filter((p) => !daqui.includes(p));
  const opcoes = (lista: Pessoa[]) =>
    lista.map((p) => (
      <option key={p.id} value={p.nome}>
        {p.nome}
      </option>
    ));
  return (
    <label className={rotuloCss}>
      {rotulo}
      <select
        required
        value={pessoas ? valor : ''}
        onChange={(e) => {
          if (e.target.value === NOVO) setCadastrando(true);
          else aoMudar(e.target.value);
        }}
        className={CAMPO}
      >
        <option value="">{pessoas ? 'Escolha o nome' : 'Carregando...'}</option>
        {opcoes(daqui)}
        {deFora.length > 0 && <optgroup label="Outras lojas">{opcoes(deFora)}</optgroup>}
        <option value={NOVO}>+ Cadastrar outro nome</option>
      </select>
    </label>
  );
}

// Aba Equipe: a lista completa, igual para todas as lojas
export default function CadastroDePessoas() {
  const loja = useLoja();
  const { pessoas, falhou, carregar } = usePessoas();
  const [nome, setNome] = useState('');
  const [daLoja, setDaLoja] = useState(loja ?? '');
  const [retirando, setRetirando] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    const r = await cadastrar(nome, daLoja || null);
    if (!r.erro) {
      setNome('');
      await carregar();
    }
    setErro(r.erro);
    setSalvando(false);
  }

  async function retirar(id: string) {
    if (!supabase) return;
    const { error } = await supabase.rpc('serie_retirar_pessoa', { p_id: id });
    setErro(error ? mensagemDeErro(error) : '');
    setRetirando('');
    carregar();
  }

  return (
    <section className="max-w-2xl space-y-4">
      <form onSubmit={salvar} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <h2 className="text-lg font-bold">Quem recebe e confere</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className={rotuloCss}>
            Nome
            <input
              required
              autoComplete="off"
              maxLength={60}
              placeholder="Nome e sobrenome"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                setErro('');
              }}
              className={CAMPO}
            />
          </label>
          <label className={rotuloCss}>
            Loja
            <select value={daLoja} onChange={(e) => setDaLoja(e.target.value)} className={CAMPO}>
              <option value="">Todas as lojas</option>
              {LOJAS.map((l) => (
                <option key={l.nome}>{l.nome}</option>
              ))}
            </select>
          </label>
        </div>
        {erro && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {erro}
          </p>
        )}
        <button type="submit" disabled={salvando} className={BOTAO}>
          <UserPlus className="w-4 h-4" />
          {salvando ? 'Salvando...' : 'Cadastrar'}
        </button>
      </form>

      {falhou ? (
        <p role="alert" className="text-red-700 text-center py-10">
          Não foi possível carregar. Confira a internet e tente de novo.
        </p>
      ) : !pessoas ? (
        <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : pessoas.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          Nenhum nome cadastrado ainda.
        </p>
      ) : (
        <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {pessoas.map((p) => (
            <li key={p.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="block font-semibold break-words">{p.nome}</span>
                <span className="block text-sm text-slate-600">{p.loja ?? 'Todas as lojas'}</span>
              </span>
              {retirando === p.id ? (
                <span className="flex gap-2">
                  <button type="button" onClick={() => retirar(p.id)} className={BOTAO_CLARO}>
                    Confirmar
                  </button>
                  <button type="button" onClick={() => setRetirando('')} className={BOTAO_CLARO}>
                    Voltar
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Retirar ${p.nome}`}
                  onClick={() => setRetirando(p.id)}
                  className={BOTAO_CLARO}
                >
                  Retirar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
