'use client';

import { useCallback, useEffect, useState } from 'react';
import { BOTAO_CLARO, formatarData } from '@/components/oficina/comum';
import { supabase } from '@/lib/supabase';
import { mensagemDeErro } from './comum';
import { CampoQuem } from './Pessoas';

const LIMITE = 100;
const HORA = 60 * 60 * 1000;

interface Item {
  id: string;
  arquivo: string | null;
  nf: string | null;
  data_nf: string | null;
  operacao: 'Entrada' | 'Transferência' | 'Saída';
  empresa: string | null;
  destino: string | null;
  natureza: string | null;
  vendedor: string | null;
  serie: string | null;
  modelo: string | null;
  motivo: string | null;
  detalhe: string | null;
  quem: string | null;
  mudou_em: string;
}
interface Rodada {
  rodou_em: string;
  baixas: number;
  conferir: number;
}
interface Dados {
  conferir: Item[];
  baixas: Item[];
  totalConferir: number;
  aguardando: number;
  rodada: Rodada | null;
  contato: string | null;
}

const COLUNAS = 'id, arquivo, nf, data_nf, operacao, empresa, destino, natureza, vendedor, serie, modelo, motivo, detalhe, quem, mudou_em';

// O que a pessoa lê e o que ela faz em cada caso
const MOTIVOS: Record<string, [string, string]> = {
  'JÁ SAIU': ['Já tinha baixa', 'Confira qual das duas notas é a certa.'],
  'SEM ENTRADA': ['Não está no estoque nem na planilha', 'Registre a entrada: a nota é registrada sozinha na próxima rodada.'],
  'EM PENDÊNCIAS': ['Já está em Pendências', 'Corrija na aba Pendências.'],
  'MODELO DIFERENTE': ['Modelo diferente', 'Confira a plaqueta da máquina.'],
  'SEM MODELO': ['A nota não diz o modelo', 'Registre na aba Registrar.'],
  'VOLTOU DEPOIS': ['Voltou ao estoque depois desta venda', 'Se ela está na loja, tire da lista.'],
  'EM OUTRA LOJA': ['Está em outra loja', 'Confira onde a máquina está.'],
  'COSTUMA VOLTAR': ['Conserto, demonstração ou empréstimo', 'Registre só se a máquina entra ou sai de vez do estoque.'],
  'CANCELADA DEPOIS DO REGISTRO': ['Nota cancelada depois de registrada', 'A máquina já teve outro registro, ou a nota era de compra. Confira onde ela está.'],
  'NOTA DE ENTRADA': ['Nota de entrada ou devolução', 'Registre na aba Entrada por nota ou Registrar.'],
  TRANSFERÊNCIA: ['Transferência entre lojas', 'Registre na aba Registrar.'],
  'SEM SÉRIE NA NOTA': ['Nota de máquina sem número de série', 'Registre na aba Registrar, com o número da plaqueta.'],
  'SEM AUTORIZAÇÃO DA SEFAZ': ['Nota sem a autorização da Sefaz', 'Confira se a nota vale e registre na aba Registrar.'],
  'XML COM DEFEITO': ['Arquivo que não abriu', 'Peça o XML de novo.'],
  'SÓ O PDF': ['E-mail sem o XML da nota', 'O PDF não é lido. Registre pela aba Registrar.'],
};

// Sempre no horário de Brasília, mesmo com o celular em outro fuso
const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const NOMES = { Entrada: 'Entrada', Transferência: 'Transferência', Saída: 'Venda ou saída' };

const daNota = (i: Item) =>
  i.arquivo ??
  [
    NOMES[i.operacao],
    `NF ${i.nf}`,
    i.data_nf && formatarData(i.data_nf),
    [i.empresa, i.destino].filter(Boolean).join(' para '),
    i.vendedor && `Vendedor: ${i.vendedor}`,
  ]
    .filter(Boolean)
    .join(' • ');

// Notas que chegam por e-mail: o banco registra às 12:00 e às 18:30. Aqui fica o que ele
// não pôde decidir sozinho.
export default function NotasDoEmail() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [quem, setQuem] = useState('');
  const [aberto, setAberto] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const itens = (situacao: string) =>
      supabase!
        .from('serie_email_itens')
        .select(COLUNAS, { count: 'exact' })
        .eq('situacao', situacao)
        .order('mudou_em', { ascending: false })
        .limit(LIMITE)
        .returns<Item[]>();
    const [conferir, baixas, aguardando, rodada, leitor] = await Promise.all([
      itens('conferir'),
      itens('baixa'),
      supabase.from('serie_email_itens').select('id', { count: 'exact', head: true }).eq('situacao', 'aguardando'),
      supabase
        .from('serie_email_rodadas')
        .select('rodou_em, baixas, conferir')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle<Rodada>(),
      supabase.from('serie_email_leitor').select('ultimo_contato').maybeSingle<{ ultimo_contato: string | null }>(),
    ]);
    if ([conferir, baixas, aguardando, rodada, leitor].some((r) => r.error)) {
      return setErro('Não foi possível carregar. Confira a internet e tente de novo.');
    }
    setErro('');
    setDados({
      conferir: conferir.data ?? [],
      baixas: baixas.data ?? [],
      totalConferir: conferir.count ?? 0,
      aguardando: aguardando.count ?? 0,
      rodada: rodada.data,
      contato: leitor.data?.ultimo_contato ?? null,
    });
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function resolver(id: string, baixa: boolean) {
    if (!supabase || ocupado || !quem.trim()) return;
    setOcupado(true);
    const { error } = await supabase.rpc('serie_email_resolver', { p_id: id, p_quem: quem, p_baixa: baixa });
    setOcupado(false);
    if (error) return setErro(mensagemDeErro(error));
    setAberto('');
    carregar();
  }

  if (!dados) {
    return erro ? (
      <p role="alert" className="text-red-700">{erro}</p>
    ) : (
      <p className="text-slate-500 text-center py-10">Carregando...</p>
    );
  }

  const parado = !dados.contato || Date.now() - new Date(dados.contato).getTime() > HORA;

  return (
    <section className="max-w-2xl space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-2">
        <p className="text-slate-700">
          As notas que chegam no e-mail são registradas sozinhas <strong>às 12:00 e às 18:30</strong>, no horário de
          Brasília: compra e devolução entram, transferência muda de loja e venda dá baixa.
        </p>
        <p className="text-sm text-slate-600">
          {dados.rodada
            ? `Último registro automático: ${quando(dados.rodada.rodou_em)}, com ${dados.rodada.baixas} ${dados.rodada.baixas === 1 ? 'máquina' : 'máquinas'}.`
            : 'O registro automático ainda não rodou.'}
          {dados.aguardando > 0 &&
            ` ${dados.aguardando} ${dados.aguardando === 1 ? 'máquina espera' : 'máquinas esperam'} o próximo horário.`}
        </p>
        {parado && (
          <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-3">
            {dados.contato
              ? `O e-mail não é lido desde ${quando(dados.contato)}. As notas novas só serão registradas quando a leitura voltar.`
              : 'A leitura do e-mail ainda não foi ligada.'}
          </p>
        )}
      </div>

      {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}

      <h2 className="text-lg font-bold">Para conferir: {dados.totalConferir}</h2>
      {dados.conferir.length === 0 ? (
        <p className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-600">
          Nenhuma dúvida.
        </p>
      ) : (
        dados.conferir.map((i) => {
          const [titulo, ajuda] = MOTIVOS[i.motivo ?? ''] ?? ['Não foi possível registrar', 'O sistema tenta de novo na próxima rodada.'];
          return (
            <article key={i.id} className="rounded-xl border border-l-8 p-4 bg-amber-50 border-amber-500 text-amber-900">
              <p className="text-sm font-bold">{titulo}</p>
              {i.serie && (
                <h3 className="text-lg font-bold">
                  {i.modelo} <span className="tracking-wider">{i.serie}</span>
                </h3>
              )}
              <p className="text-sm break-words">{daNota(i)}</p>
              {i.motivo === 'COSTUMA VOLTAR' && <p className="text-sm">{i.natureza}</p>}
              <p className="mt-2 text-sm">
                {i.detalhe && MOTIVOS[i.motivo ?? ''] && `${i.detalhe}. `}
                {ajuda}
              </p>
              {aberto === i.id ? (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <CampoQuem rotulo="Quem está resolvendo" valor={quem} aoMudar={setQuem} />
                  {i.motivo === 'COSTUMA VOLTAR' && (
                    <button type="button" disabled={ocupado || !quem.trim()} onClick={() => resolver(i.id, true)} className={BOTAO_CLARO}>
                      Registrar {i.operacao.toLowerCase()}
                    </button>
                  )}
                  <button type="button" disabled={ocupado || !quem.trim()} onClick={() => resolver(i.id, false)} className={BOTAO_CLARO}>
                    Tirar da lista sem registrar
                  </button>
                  <button type="button" onClick={() => setAberto('')} className={BOTAO_CLARO}>
                    Voltar
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setAberto(i.id)} className={`mt-3 ${BOTAO_CLARO}`}>
                  Resolver
                </button>
              )}
            </article>
          );
        })
      )}
      {dados.totalConferir > LIMITE && (
        <p className="text-sm text-slate-600 text-center">Mostrando as {LIMITE} mais recentes.</p>
      )}

      {dados.baixas.length > 0 && (
        <>
          <h2 className="text-lg font-bold">Registradas pelo e-mail</h2>
          <ul className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {dados.baixas.map((i) => (
              <li key={i.id} className="px-4 py-3">
                <span className="font-semibold tracking-wider">{i.serie}</span> {i.modelo}
                <span className="block text-sm text-slate-600">
                  {daNota(i)} • Registrada em {quando(i.mudou_em)}
                  {i.motivo === 'CANCELADA E DESFEITA' && (
                    <strong className="block text-amber-900">Nota cancelada: o registro foi desfeito</strong>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
