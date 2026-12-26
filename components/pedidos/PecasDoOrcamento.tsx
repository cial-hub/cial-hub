'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import CampoQuantidade from '@/components/CampoQuantidade';
import { Peca } from '@/components/pedidos/PecaDoPedido';
import { guardarQuemPede, lerQuemPede } from '@/lib/pedidosDoAparelho';
import { PecaDoOrcamento } from '@/lib/pedidosInternos';
import { supabase } from '@/lib/supabase';

const BOTAO =
  'rounded-lg px-3 py-2 text-sm font-semibold transition whitespace-nowrap disabled:opacity-50';

// Peças de orçamento que a loja não tem. Nada é pedido sozinho: uma pessoa decide, peça por peça.
export default function PecasDoOrcamento({
  pecas,
  aoPedir,
  aoFalhar,
}: {
  pecas: PecaDoOrcamento[];
  aoPedir: (aviso: string) => Promise<void>;
  aoFalhar: () => Promise<void>;
}) {
  const [quem, setQuem] = useState('');
  const [quantidades, setQuantidades] = useState<Record<string, number>>({});
  const [erro, setErro] = useState<{ id: string; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => setQuem(lerQuemPede().quem), []);

  const esperando = pecas.filter((p) => !p.dispensada);
  const dispensadas = pecas.filter((p) => p.dispensada);
  const quantidadeDe = (p: PecaDoOrcamento) => quantidades[p.id] ?? p.falta;

  async function falhou(id: string, mudou: boolean) {
    setErro({
      id,
      texto: mudou
        ? 'Esta peça mudou enquanto você olhava. A tela foi atualizada: confira e peça de novo.'
        : 'Não foi possível gravar. Confira a internet e tente de novo.',
    });
    await aoFalhar();
  }

  async function pedir(e: FormEvent, p: PecaDoOrcamento) {
    e.preventDefault();
    if (!supabase || enviando) return;
    if (quem.trim().length < 2)
      return setErro({ id: p.id, texto: 'Digite o seu nome em "Quem está pedindo".' });
    setErro(null);
    setEnviando(true);
    const { data, error } = await supabase.rpc('pedir_peca_do_orcamento', {
      p_item: p.id,
      p_quem: quem.trim(),
      p_quantidade: quantidadeDe(p),
      p_no_pedido: p.pedido_aberto,
    });
    if (error) await falhou(p.id, error.code === '23514' || error.code === '23505');
    else {
      guardarQuemPede({ ...lerQuemPede(), quem: quem.trim() });
      await aoPedir(
        p.pedido_aberto
          ? `${p.nome}: quantidade somada no pedido nº ${data}.`
          : `${p.nome}: pedido nº ${data} feito.`
      );
    }
    setEnviando(false);
  }

  async function dispensar(p: PecaDoOrcamento, dispensada: boolean) {
    if (!supabase || enviando) return;
    setErro(null);
    setEnviando(true);
    const { error } = await supabase.rpc('orcamento_peca_dispensar', {
      p_item: p.id,
      p_dispensar: dispensada,
    });
    if (error) await falhou(p.id, error.code === '23514');
    else await aoFalhar();
    setEnviando(false);
  }

  if (pecas.length === 0) return null;

  const dados = (p: PecaDoOrcamento) => (
    <div className="min-w-0 flex-1">
      <Peca i={p} />
      <p className="text-xs text-slate-600">
        <Link href={`/orcamento?id=${p.orcamento_id}`} className="underline hover:text-orange-700">
          Orçamento nº {p.orcamento}
        </Link>
        {[p.cliente, p.equipamento, new Date(p.criado_em).toLocaleDateString('pt-BR')]
          .filter(Boolean)
          .map((t) => ` • ${t}`)}
      </p>
      <p className="text-sm font-semibold text-amber-900">
        {p.sob_consulta ? 'Sob consulta' : 'Não tem na prateleira'} • {p.falta} un.
      </p>
      {erro?.id === p.id && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {erro.texto}
        </p>
      )}
    </div>
  );

  return (
    <section className="mb-8 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <h2 className="font-bold">Peças de orçamento para pedir ({esperando.length})</h2>
      <p className="text-sm text-slate-700">
        Estão em orçamentos da sua loja e faltam no estoque. Só vira pedido quando você pedir.
      </p>
      {esperando.length > 0 && (
        <>
          <label className="mt-3 block max-w-xs text-sm font-medium text-slate-700">
            Quem está pedindo
            <input
              maxLength={80}
              autoComplete="name"
              value={quem}
              onChange={(e) => setQuem(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </label>
          <ul className="mt-3 space-y-2">
            {esperando.map((p) => {
              const travada = p.pedido_aberto !== null && !p.pode_somar;
              return (
                <li key={p.id} className="rounded-lg border border-amber-200 bg-white p-3">
                  <form
                    onSubmit={(e) => pedir(e, p)}
                    className="flex flex-col gap-3 sm:flex-row sm:items-center"
                  >
                    {dados(p)}
                    <div className="flex flex-wrap items-center gap-2">
                      {travada ? (
                        <p className="max-w-[16rem] text-sm text-slate-700">
                          Já está no pedido nº {p.pedido_aberto}, em atendimento. Dá para pedir de
                          novo quando ele for confirmado.
                        </p>
                      ) : (
                        <>
                          <CampoQuantidade
                            nome={p.nome}
                            quantidade={quantidadeDe(p)}
                            aoMudar={(nova) =>
                              setQuantidades({ ...quantidades, [p.id]: Math.max(1, nova) })
                            }
                          />
                          <button
                            type="submit"
                            disabled={enviando}
                            aria-label={`${p.pedido_aberto ? 'Somar' : 'Pedir'} ${p.nome}`}
                            className={`${BOTAO} bg-orange-600 text-white hover:bg-orange-700`}
                          >
                            {p.pedido_aberto ? `Somar ao pedido nº ${p.pedido_aberto}` : 'Pedir'}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={enviando}
                        onClick={() => dispensar(p, true)}
                        aria-label={`Não pedir ${p.nome}`}
                        className={`${BOTAO} text-slate-600 hover:bg-slate-100`}
                      >
                        Não pedir
                      </button>
                    </div>
                  </form>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {dispensadas.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            Marcadas como não pedir ({dispensadas.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {dispensadas.map((p) => (
              <li
                key={p.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center"
              >
                {dados(p)}
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => dispensar(p, false)}
                  aria-label={`Voltar ${p.nome} para a lista`}
                  className={`${BOTAO} text-orange-700 underline`}
                >
                  Voltar para a lista
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
