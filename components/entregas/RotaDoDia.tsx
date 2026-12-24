'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileUp, MapPin, Send, Trash2 } from 'lucide-react';
import { BOTAO, BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import {
  Destino,
  LOJAS_QUE_MONTAM,
  Parada,
  Rota,
  horaDe,
  lerNota,
  lerPosicao,
  melhorOrdem,
  posicao,
} from '@/lib/rotas';
import { supabase } from '@/lib/supabase';

const ATUALIZAR_A_CADA = 20_000;
const FALHA = 'Não foi possível salvar. Confira a internet e tente de novo.';
const CARTAO = 'bg-white rounded-xl border border-slate-200 p-5 shadow-sm';
const SITUACAO = { pendente: 'Pendente', entregue: 'Entregue', nao_entregue: 'Não entregue' };
const COLUNAS_ROTA = 'id, dia, situacao, saida_id, chegada_id, lat, lng, precisao_m, posicao_em';

export default function RotaDoDia({ loja }: { loja: string }) {
  const monta = LOJAS_QUE_MONTAM.includes(loja);
  const [dia, setDia] = useState(diaDeHoje());
  const [rota, setRota] = useState<Rota | null>(null);
  const [paradas, setParadas] = useState<Parada[]>([]);
  const [destinos, setDestinos] = useState<Destino[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const este = ++pedido.current;
    const [d, r] = await Promise.all([
      supabase.from('entrega_destinos').select('id, nome, endereco, cnpj, lat, lng').order('nome').returns<Destino[]>(),
      supabase.from('rotas').select(COLUNAS_ROTA).eq('dia', dia).maybeSingle<Rota>(),
    ]);
    const p = r.data
      ? await supabase.from('rota_paradas').select('*').eq('rota_id', r.data.id).order('ordem').order('id').returns<Parada[]>()
      : { data: [], error: null };
    // Mudou o dia, ou outra leitura começou depois desta
    if (este !== pedido.current) return;
    if (d.error || r.error || p.error) {
      setErro('Não foi possível carregar a rota. Confira a internet.');
      return;
    }
    setErro('');
    setDestinos(d.data ?? []);
    setRota(r.data);
    setParadas(p.data ?? []);
    setCarregado(true);
  }, [dia]);

  useEffect(() => {
    setCarregado(false);
    setAviso('');
    carregar();
    const relogio = setInterval(carregar, ATUALIZAR_A_CADA);
    return () => clearInterval(relogio);
  }, [carregar]);

  async function gravar(acao: () => Promise<string | void>) {
    if (ocupado) return;
    setOcupado(true);
    setAviso('');
    try {
      setAviso((await acao()) || '');
    } catch (e) {
      console.error(e);
      setAviso(FALHA);
    }
    await carregar();
    setOcupado(false);
  }

  const conferir = <T,>({ data, error }: { data: T; error: unknown }) => {
    if (error) throw error;
    return data;
  };

  // A rota do dia nasce na primeira parada, saindo da Distribuidora e voltando para a matriz (Taguatinga)
  async function idDaRota(): Promise<string> {
    if (rota) return rota.id;
    const achar = (nome: string) => destinos.find((d) => d.nome === nome)?.id ?? null;
    conferir(
      await supabase!
        .from('rotas')
        .upsert({ dia, saida_id: achar('Cial Distribuidora'), chegada_id: achar('Cial Taguatinga') }, { onConflict: 'dia', ignoreDuplicates: true })
    );
    return conferir(await supabase!.from('rotas').select('id').eq('dia', dia).single())!.id;
  }

  type Nova = Pick<Parada, 'nome' | 'endereco' | 'lat' | 'lng'> & Partial<Pick<Parada, 'nota' | 'chave' | 'observacao'>>;
  async function incluir({ nome, endereco, lat, lng, nota, chave, observacao }: Nova) {
    const rota_id = await idDaRota();
    return supabase!.from('rota_paradas').insert({ rota_id, nome, endereco, lat, lng, nota, chave, observacao });
  }

  const importar = (arquivos: File[]) =>
    gravar(async () => {
      const linhas: string[] = [];
      const conhecidos = [...destinos];
      for (const arquivo of arquivos) {
        try {
          const n = await lerNota(arquivo);
          let destino = conhecidos.find((d) => n.cnpj && d.cnpj === n.cnpj);
          if (!destino && n.cnpj) {
            destino = conferir(
              await supabase!
                .from('entrega_destinos')
                .insert({ nome: n.nome, endereco: n.endereco, cnpj: n.cnpj })
                .select('id, nome, endereco, cnpj, lat, lng')
                .single<Destino>()
            )!;
            conhecidos.push(destino);
          }
          const { error } = await incluir({ lat: null, lng: null, ...n, ...(destino && { nome: destino.nome, endereco: destino.endereco, lat: destino.lat, lng: destino.lng }) });
          if (error?.code === '23505') linhas.push(`Nota ${n.nota}: já está na rota.`);
          else if (error) throw new Error('não foi possível salvar');
          else linhas.push(`Nota ${n.nota}: ${destino?.nome ?? n.nome}, incluída.`);
        } catch (e) {
          linhas.push(`${arquivo.name}: ${e instanceof Error ? e.message : 'não foi possível salvar'}.`);
        }
      }
      return linhas.join('\n');
    });

  const ordenar = (nova: Parada[]) =>
    gravar(async () => {
      const vagas = nova.map((p) => p.ordem).sort((a, b) => a - b);
      for (let i = 0; i < nova.length; i++) {
        if (nova[i].ordem !== vagas[i]) {
          conferir(await supabase!.from('rota_paradas').update({ ordem: vagas[i] }).eq('id', nova[i].id));
        }
      }
    });

  function calcular() {
    const pendentes = paradas.filter((p) => p.situacao === 'pendente');
    const ponto = (id?: string | null) => posicao(destinos.find((d) => d.id === id));
    const nova = melhorOrdem(pendentes, ponto(rota?.saida_id), ponto(rota?.chegada_id));
    const sem = pendentes.filter((p) => !posicao(p)).map((p) => p.nome);
    ordenar(nova).then(() =>
      setAviso(
        (a) =>
          a ||
          'Ordem calculada pela distância em linha reta, sem considerar trânsito.' +
            (sem.length ? ` Sem posição no mapa, no fim: ${sem.join(', ')}.` : '')
      )
    );
  }

  function mover(i: number, passo: number) {
    const nova = [...paradas];
    [nova[i], nova[i + passo]] = [nova[i + passo], nova[i]];
    ordenar(nova);
  }

  if (!carregado) {
    return <p className={erro ? 'text-red-700 text-center py-10' : 'text-slate-500 text-center py-10'}>{erro || 'Carregando...'}</p>;
  }

  const feitas = paradas.filter((p) => p.situacao === 'entregue').length;
  const pendentes = paradas.filter((p) => p.situacao === 'pendente');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-sm font-medium text-slate-700">
          Dia da rota
          <input type="date" required value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} className={CAMPO} />
        </label>
        <p className="font-medium" role="status">
          {paradas.length === 0
            ? 'Nenhuma parada neste dia'
            : `${feitas} de ${paradas.length} entregues, ${
                { montagem: 'motorista ainda não saiu', em_andamento: 'motorista em rota', encerrada: 'rota encerrada' }[rota!.situacao]
              }`}
        </p>
      </div>
      {erro && <p role="alert" className="text-red-700 text-sm">{erro}</p>}

      {rota && rota.situacao === 'em_andamento' && <Motorista rota={rota} />}

      {monta && (
        <section className={CARTAO}>
          <h2 className="font-bold mb-3">Incluir na rota</h2>
          <div className="flex flex-wrap gap-2">
            {destinos.map((d) => (
              <button key={d.id} type="button" disabled={ocupado} className={BOTAO_CLARO}
                onClick={() => gravar(async () => { conferir(await incluir(d)); })}>
                {d.nome}
              </button>
            ))}
            <label className={`${BOTAO} cursor-pointer focus-within:ring-2 focus-within:ring-orange-500 focus-within:ring-offset-2`}>
              <FileUp className="w-4 h-4" />
              XML da nota
              <input type="file" accept=".xml,text/xml" multiple disabled={ocupado} className="sr-only"
                onChange={(e) => {
                  const arquivos = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (arquivos.length) importar(arquivos);
                }} />
            </label>
          </div>
          <OutroDestino ocupado={ocupado} aoIncluir={(p) => gravar(async () => { conferir(await incluir(p)); })} />
        </section>
      )}
      {aviso && <p role="status" className="text-sm text-slate-700 whitespace-pre-line">{aviso}</p>}

      {rota && paradas.length > 0 && (
        <section className={CARTAO}>
          {monta && (
            <div className="grid sm:grid-cols-3 gap-3 items-end mb-4">
              {([['saida_id', 'Saída'], ['chegada_id', 'Chegada']] as const).map(([campo, rotulo]) => (
                <label key={campo} className="text-sm font-medium text-slate-700">
                  {rotulo}
                  <select value={rota[campo] ?? ''} disabled={ocupado} className={CAMPO}
                    onChange={(e) => {
                      const valor = e.target.value || null;
                      gravar(async () => { conferir(await supabase!.from('rotas').update({ [campo]: valor }).eq('id', rota.id)); });
                    }}>
                    <option value="">Não definida</option>
                    {destinos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
                  </select>
                </label>
              ))}
              <button type="button" onClick={calcular} disabled={ocupado || pendentes.length < 2} className={BOTAO}>
                Calcular a melhor ordem
              </button>
            </div>
          )}
          <ol className="divide-y divide-slate-100">
            {paradas.map((p, i) => (
              <li key={p.id} className="py-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
                <span className={`w-8 h-8 shrink-0 rounded-full grid place-items-center font-bold ${
                  p.situacao === 'entregue' ? 'bg-emerald-700 text-white' : p.situacao === 'nao_entregue' ? 'bg-red-700 text-white' : 'bg-slate-200'
                }`}>{i + 1}</span>
                <div className="flex-1 min-w-0 basis-52">
                  <p className="font-semibold break-words">{p.nome}</p>
                  <p className="text-sm text-slate-600 break-words">{p.endereco}</p>
                  <p className="text-sm text-slate-600">
                    {[p.nota && `Nota ${p.nota}`, p.observacao, SITUACAO[p.situacao] + (p.marcada_em ? ` às ${horaDe(p.marcada_em)}` : '')].filter(Boolean).join(' • ')}
                  </p>
                </div>
                {monta && (
                  <div className="flex gap-1">
                    <button type="button" aria-label={`Subir ${p.nome}`} disabled={ocupado || i === 0} onClick={() => mover(i, -1)} className="p-2.5 disabled:opacity-30"><ArrowUp className="w-5 h-5" /></button>
                    <button type="button" aria-label={`Descer ${p.nome}`} disabled={ocupado || i === paradas.length - 1} onClick={() => mover(i, 1)} className="p-2.5 disabled:opacity-30"><ArrowDown className="w-5 h-5" /></button>
                    <button type="button" aria-label={`Remover ${p.nome}`} disabled={ocupado} className="p-2.5 text-red-700 disabled:opacity-30"
                      onClick={() => gravar(async () => {
                        conferir(await supabase!.from('rota_paradas').delete().eq('id', p.id));
                        return `${p.nome} saiu da rota.`;
                      })}><Trash2 className="w-5 h-5" /></button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {monta && rota && paradas.length > 0 && rota.situacao !== 'encerrada' && <LinkDoMotorista rota={rota} />}
    </div>
  );
}

function Motorista({ rota }: { rota: Rota }) {
  if (rota.lat === null || rota.lng === null || !rota.posicao_em) {
    return <p className={CARTAO}>O motorista iniciou a rota, mas a localização ainda não chegou.</p>;
  }
  const minutos = Math.max(0, Math.floor((Date.now() - new Date(rota.posicao_em).getTime()) / 60_000));
  // Três casas (cerca de 100 m) para o mapa não recarregar a cada metro
  const [lat, lng] = [rota.lat.toFixed(3), rota.lng.toFixed(3)].map(Number);
  const area = [lng - 0.02, lat - 0.012, lng + 0.02, lat + 0.012].map((n) => n.toFixed(4)).join(',');
  return (
    <section className={CARTAO}>
      <div className="flex flex-wrap justify-between gap-2 mb-3">
        <h2 className="font-bold">Onde está o motorista</h2>
        <a href={`https://www.google.com/maps/search/?api=1&query=${rota.lat},${rota.lng}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-orange-700">
          <MapPin className="w-4 h-4" />Abrir no Google Maps
        </a>
      </div>
      <p className={`text-sm mb-3 ${minutos >= 5 ? 'text-red-700 font-semibold' : 'text-slate-600'}`}>
        Última localização às {horaDe(rota.posicao_em)}
        {minutos >= 5 && `, há ${minutos} minutos. O celular pode estar bloqueado ou sem internet.`}
      </p>
      <iframe title="Mapa com a posição do motorista" className="w-full h-72 rounded-lg border border-slate-200"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(area)}&layer=mapnik&marker=${lat}%2C${lng}`} />
    </section>
  );
}

function OutroDestino({ ocupado, aoIncluir }: {
  ocupado: boolean;
  aoIncluir: (p: { nome: string; endereco: string; lat: number | null; lng: number | null; observacao: string | null }) => void;
}) {
  const [erro, setErro] = useState('');
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const campos = new FormData(e.currentTarget);
    const ler = (nome: string) => String(campos.get(nome) ?? '').trim();
    const ponto = lerPosicao(ler('posicao'));
    if (ler('posicao') && !ponto) {
      setErro('A posição não foi reconhecida. Use coordenadas, como -15.82, -48.05.');
      return;
    }
    setErro('');
    aoIncluir({ nome: ler('nome'), endereco: ler('endereco'), lat: ponto?.[0] ?? null, lng: ponto?.[1] ?? null, observacao: ler('observacao') || null });
    e.currentTarget.reset();
  }
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-700 py-1">Outro destino</summary>
      <form onSubmit={enviar} className="grid sm:grid-cols-2 gap-3 mt-3">
        {([
          ['nome', 'Nome', true], ['endereco', 'Endereço', true],
          ['posicao', 'Posição no mapa (opcional)', false], ['observacao', 'O que vai (opcional)', false],
        ] as const).map(([nome, rotulo, obrigatorio]) => (
          <label key={nome} className="text-sm font-medium text-slate-700">
            {rotulo}
            <input name={nome} required={obrigatorio} className={CAMPO} />
          </label>
        ))}
        {erro && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{erro}</p>}
        <button disabled={ocupado} className={BOTAO_CLARO}>Incluir na rota</button>
      </form>
    </details>
  );
}

function LinkDoMotorista({ rota }: { rota: Rota }) {
  const [link, setLink] = useState('');
  const [erro, setErro] = useState('');
  async function criar() {
    setErro('');
    // Repetir devolve o mesmo link: o código só nasce uma vez
    const novo = await supabase!.from('rota_links').upsert({ rota_id: rota.id }, { onConflict: 'rota_id', ignoreDuplicates: true });
    const { data, error } = await supabase!.from('rota_links').select('codigo').eq('rota_id', rota.id).single();
    if (novo.error || error) setErro('Não foi possível criar o link. Tente de novo.');
    // Depois do #, o código não vai para os registros do servidor
    else setLink(`${window.location.origin}/motorista#${data.codigo}`);
  }
  useEffect(() => setLink(''), [rota.id]);
  return (
    <section className={CARTAO}>
      <h2 className="font-bold">Link do motorista</h2>
      <p className="text-sm text-slate-600 mt-1 mb-3">
        Abre a rota no celular, sem senha. Vale no dia da rota e no dia seguinte. Quem tiver o link pode marcar as entregas.
      </p>
      {link ? (
        <>
          <p className="text-sm break-all bg-slate-100 rounded-lg p-3 mb-3">{link}</p>
          <a className={BOTAO} target="_blank" rel="noopener noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`Rota de entrega de ${formatarData(rota.dia)}:\n${link}`)}`}>
            <Send className="w-4 h-4" />Enviar pelo WhatsApp
          </a>
        </>
      ) : (
        <button type="button" onClick={criar} className={BOTAO}>Criar link</button>
      )}
      {erro && <p role="alert" className="text-sm text-red-700 mt-2">{erro}</p>}
    </section>
  );
}
