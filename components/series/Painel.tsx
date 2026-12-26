'use client';

import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileQuestion,
  Handshake,
  PackageX,
  RefreshCw,
  Replace,
  ShieldQuestion,
  TriangleAlert,
} from 'lucide-react';
import { BOTAO_CLARO, CAMPO, diaDeHoje, formatarData } from '@/components/oficina/comum';
import { LOJAS } from '@/lib/lojas';
import { baixarPlanilha, descreverUnidade } from './comum';
import PainelDaPlanilha, { usePlanilha } from './PainelDaPlanilha';
import TotalDeMaquinas from './TotalDeMaquinas';
import { Coluna, DIAS_PARADA, Dados, PERIODOS, Painel as Resultado, buscarDados, calcular, diasEntre } from './calculoDoPainel';

export type Destino = 'Estoque inicial' | 'Pendências' | 'Loja parceira' | 'Trocas de chassi' | 'Consultar' | 'Relatório';

const MODELOS_VISIVEIS = 12;
const COR_ENTRADA = 'bg-teal-600';
const COR_SAIDA = 'bg-orange-600';
const cartao = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4';
const cabecalho = 'py-2 px-1 sm:px-2 font-medium text-slate-600 text-right';
const celula = 'py-2 px-1 sm:px-2 text-right tabular-nums';

const numero = (n: number) => n.toLocaleString('pt-BR');
const plural = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;
const curta = (data: string) => formatarData(data).slice(0, 5);

export default function Painel({ irPara }: { irPara: (aba: Destino) => void }) {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [lidoAs, setLidoAs] = useState('');
  const [dias, setDias] = useState(30);
  const [empresa, setEmpresa] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setDados(await buscarDados());
      setLidoAs(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      setErro(false);
    } catch {
      setErro(true);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const p = useMemo(() => dados && calcular(dados, dias, empresa), [dados, dias, empresa]);
  const estoqueGeral = useMemo(() => (dados ? calcular(dados, 30, '').estoque : []), [dados]);
  const planilha = usePlanilha(dados);

  function baixarEstoque() {
    if (!p) return;
    baixarPlanilha(
      `estoque-stihl-${diaDeHoje()}.csv`,
      'Empresa;Modelo;Série;Entrou em;Dias em estoque;NF de entrada;Loja parceira;Modelo confirmado',
      p.estoque.map((m) => [
        m.unidade ?? '',
        m.modelo,
        m.serie,
        m.desde ? formatarData(m.desde) : '',
        m.desde ? String(m.dias) : '',
        m.nf ?? '',
        m.parceiro ?? '',
        m.modelo_confirmado ? 'Sim' : 'Não',
      ])
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm font-medium text-slate-700 flex-1 sm:flex-none sm:w-48">
          Período
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className={CAMPO}>
            {PERIODOS.map((o) => (
              <option key={o.dias} value={o.dias}>
                {o.texto}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700 flex-1 sm:flex-none sm:w-52">
          Empresa
          <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className={CAMPO}>
            <option value="">Todas</option>
            {LOJAS.map((l) => (
              <option key={l.nome}>{l.nome}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={carregar} disabled={carregando} className={BOTAO_CLARO}>
            <RefreshCw className={`w-4 h-4 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          {lidoAs && <span className="text-sm text-slate-600">Dados das {lidoAs}</span>}
        </div>
      </div>

      {erro && (
        <p role="alert" className="text-red-700">
          Não foi possível carregar. Confira a internet e tente de novo.
        </p>
      )}
      {!p ? (
        !erro && <p className="text-slate-500 text-center py-10">Carregando...</p>
      ) : (
        <div className={`space-y-4 ${carregando ? 'opacity-60' : ''}`}>
          {planilha === 'erro' ? (
            <p role="alert" className="text-red-700">
              Não foi possível carregar a planilha importada. Clique em Atualizar.
            </p>
          ) : (
            planilha && (
              <TotalDeMaquinas empresa={empresa} estoque={estoqueGeral} comparacao={planilha.comparacao} />
            )
          )}
          <Resumo p={p} />
          <Atencao p={p} irPara={irPara} />
          {planilha && planilha !== 'erro' && (
            <PainelDaPlanilha empresa={empresa} dados={planilha} aoAbrir={() => irPara('Estoque inicial')} />
          )}
          <Modelos key={empresa} p={p} baixar={baixarEstoque} />
          <div className="grid lg:grid-cols-2 gap-4 items-start">
            <Ritmo colunas={p.ritmo} />
            <Idades p={p} />
          </div>
          <PorEmpresa p={p} empresa={empresa} />
          <div className="grid lg:grid-cols-2 gap-4 items-start">
            <Pessoas p={p} />
            <Ultimas p={p} irPara={irPara} />
          </div>
        </div>
      )}
    </section>
  );
}

function Cartao({ titulo, nota, acao, children }: { titulo: string; nota?: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className={cartao}>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="text-base font-bold">{titulo}</h2>
          {nota && <p className="text-sm text-slate-600">{nota}</p>}
        </div>
        {acao}
      </div>
      {children}
    </section>
  );
}

function Resumo({ p }: { p: Resultado }) {
  const deParceiro = p.aDevolver.length;
  const quadros = [
    {
      titulo: 'Em estoque agora',
      valor: p.estoque.length,
      nota: plural(p.modelos.filter((m) => m.total > 0).length, 'modelo', 'modelos'),
    },
    { titulo: 'Entradas no período', valor: p.entradas.length, nota: `Período anterior: ${numero(p.entradasAntes)}` },
    { titulo: 'Saídas no período', valor: p.saidas.length, nota: `Período anterior: ${numero(p.saidasAntes)}` },
    {
      titulo: 'Diferença de estoque',
      valor: deParceiro,
      nota: deParceiro ? 'Físico a mais que o fiscal, até devolver ao parceiro' : 'Nada a devolver a parceiros',
    },
  ];
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {quadros.map((q) => (
        <div key={q.titulo} className={cartao}>
          <dt className="text-sm text-slate-600">{q.titulo}</dt>
          <dd className="text-3xl font-bold mt-1">{numero(q.valor)}</dd>
          <dd className="text-sm text-slate-600 mt-1">{q.nota}</dd>
        </div>
      ))}
    </dl>
  );
}

function Atencao({ p, irPara }: { p: Resultado; irPara: (aba: Destino) => void }) {
  const maisAntiga = (datas: string[]) => diasEntre(datas.reduce((a, b) => (a < b ? a : b)), p.hoje);
  const acabaram = p.modelos.filter((m) => m.total === 0).map((m) => m.modelo);
  const avisos: { total: number; icone: ReactNode; titulo: string; nota: string; aba: Destino }[] = [
    {
      total: p.divergencias.length,
      icone: <TriangleAlert className="w-5 h-5 text-red-700" />,
      titulo: plural(p.divergencias.length, 'divergência aberta', 'divergências abertas'),
      nota: 'Série, modelo ou estoque não bate. Não mexeu no estoque.',
      aba: 'Pendências',
    },
    {
      total: p.semDados.length,
      icone: <FileQuestion className="w-5 h-5 text-amber-700" />,
      titulo: plural(p.semDados.length, 'registro sem nota ou dados', 'registros sem nota ou dados'),
      nota: 'Falta completar antes da baixa definitiva.',
      aba: 'Pendências',
    },
    {
      total: p.aDevolver.length,
      icone: <Handshake className="w-5 h-5 text-sky-700" />,
      titulo: plural(p.aDevolver.length, 'máquina a devolver a parceiro', 'máquinas a devolver a parceiros'),
      nota: p.aDevolver.length
        ? `A mais antiga chegou há ${plural(maisAntiga(p.aDevolver.map((m) => m.data_movimento)), 'dia', 'dias')}.`
        : '',
      aba: 'Loja parceira',
    },
    {
      total: acabaram.length,
      icone: <PackageX className="w-5 h-5 text-red-700" />,
      titulo: plural(acabaram.length, 'modelo vendido no período acabou', 'modelos vendidos no período acabaram'),
      nota: acabaram.join(', '),
      aba: 'Relatório',
    },
    {
      total: p.paradas.length,
      icone: <Clock className="w-5 h-5 text-amber-700" />,
      titulo: `${plural(p.paradas.length, 'máquina parada', 'máquinas paradas')} há mais de ${DIAS_PARADA} dias`,
      nota: 'Baixe o estoque abaixo para ver série por série.',
      aba: 'Consultar',
    },
    {
      total: p.semModelo.length,
      icone: <ShieldQuestion className="w-5 h-5 text-amber-700" />,
      titulo: `${plural(p.semModelo.length, 'máquina', 'máquinas')} em estoque sem modelo confirmado`,
      nota: 'Falta uma fonte que ligue a série ao modelo.',
      aba: 'Consultar',
    },
    {
      total: p.trocas.length,
      icone: <Replace className="w-5 h-5 text-fuchsia-700" />,
      titulo: `${plural(p.trocas.length, 'troca de chassi', 'trocas de chassi')} no período`,
      nota: 'A plaqueta tem um número diferente da nota.',
      aba: 'Trocas de chassi',
    },
    {
      total: p.porOutraEmpresa.length,
      icone: <Building2 className="w-5 h-5 text-slate-700" />,
      titulo: `${plural(p.porOutraEmpresa.length, 'saída', 'saídas')} por empresa diferente da que tinha a máquina`,
      nota: 'É permitido. Confira o saldo das duas empresas no Infopoint.',
      aba: 'Relatório',
    },
  ];
  const ativos = avisos.filter((a) => a.total > 0);
  return (
    <Cartao titulo="Precisa de atenção">
      {ativos.length === 0 ? (
        <p className="flex items-center gap-2 text-slate-700">
          <CheckCircle2 className="w-5 h-5 text-emerald-700" />
          Tudo em ordem.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 -my-2">
          {ativos.map((a) => (
            <li key={a.titulo}>
              <button
                type="button"
                onClick={() => irPara(a.aba)}
                className="w-full flex items-center gap-3 py-3 text-left hover:bg-orange-50 rounded-lg"
              >
                <span className="shrink-0">{a.icone}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{a.titulo}</span>
                  <span className="block text-sm text-slate-600">{a.nota}</span>
                </span>
                <span className="hidden sm:block text-sm text-slate-600">{a.aba}</span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  );
}

function Modelos({ p, baixar }: { p: Resultado; baixar: () => void }) {
  const [todos, setTodos] = useState(false);
  const maior = Math.max(1, ...p.modelos.map((m) => m.total));
  const visiveis = todos ? p.modelos : p.modelos.slice(0, MODELOS_VISIVEIS);
  return (
    <Cartao
      titulo="Estoque por modelo"
      nota="Quantidade agora, saídas no período e a máquina há mais tempo na loja"
      acao={
        p.estoque.length > 0 && (
          <button type="button" onClick={baixar} className={BOTAO_CLARO}>
            <Download className="w-4 h-4" />
            Baixar estoque
          </button>
        )
      }
    >
      {p.modelos.length === 0 ? (
        <p className="text-slate-600">Nenhuma máquina em estoque aqui.</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-2 font-medium text-slate-600 text-left">Modelo</th>
                <th className="py-2 px-2 font-medium text-slate-600 text-left w-1/2">Em estoque</th>
                <th className={cabecalho}>Saídas</th>
                <th className={cabecalho}>Mais antiga</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((m) => (
                <tr key={m.modelo} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="py-2 pr-2 text-left font-bold whitespace-nowrap">
                    {m.modelo}
                  </th>
                  <td className="py-2 px-2">
                    {m.total === 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                        <TriangleAlert className="w-4 h-4" />
                        Acabou
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span
                          className="h-3 rounded-r bg-slate-600"
                          style={{ width: `calc((100% - 3rem) * ${m.total / maior})` }}
                        />
                        <span className="font-semibold tabular-nums">{numero(m.total)}</span>
                      </span>
                    )}
                  </td>
                  <td className={celula}>{numero(m.saidas)}</td>
                  <td className={`${celula} whitespace-nowrap`}>
                    {m.total === 0 ? '' : m.maisAntiga === 0 ? 'hoje' : plural(m.maisAntiga, 'dia', 'dias')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.modelos.length > MODELOS_VISIVEIS && (
            <button type="button" onClick={() => setTodos(!todos)} className={`${BOTAO_CLARO} mt-3`}>
              {todos ? 'Mostrar menos' : `Mostrar todos os ${p.modelos.length} modelos`}
            </button>
          )}
        </>
      )}
    </Cartao>
  );
}

const Legenda = ({ cor, texto }: { cor: string; texto: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={`w-3 h-3 rounded-sm ${cor}`} />
    {texto}
  </span>
);

function Ritmo({ colunas }: { colunas: Coluna[] }) {
  const [ativa, setAtiva] = useState<number | null>(null);
  const maior = Math.max(...colunas.map((c) => Math.max(c.entradas, c.saidas)));
  // Topo par, para a linha do meio ser um número inteiro
  const topo = Math.max(2, maior + (maior % 2));
  const nome = (c: Coluna) => (c.de === c.ate ? curta(c.de) : `${curta(c.de)} a ${curta(c.ate)}`);
  const c = ativa === null ? null : colunas[ativa];
  const altura = (n: number) => ({ height: `${(n / topo) * 100}%`, minHeight: n ? 3 : 0 });
  return (
    <Cartao titulo="Entradas e saídas">
      {maior === 0 ? (
        <p className="text-slate-600">Nenhuma movimentação aprovada neste período.</p>
      ) : (
        <>
          <p aria-live="polite" className="flex flex-wrap gap-x-4 text-sm text-slate-600 mb-4 min-h-[1.25rem]">
            <Legenda cor={COR_ENTRADA} texto={c ? `${numero(c.entradas)} entradas` : 'Entradas'} />
            <Legenda cor={COR_SAIDA} texto={c ? `${numero(c.saidas)} saídas` : 'Saídas'} />
            {c && <strong className="text-slate-900">{nome(c)}</strong>}
          </p>
          <div className="flex gap-2">
            <div className="flex flex-col justify-between h-40 -my-2 text-xs text-slate-600 text-right tabular-nums">
              <span>{numero(topo)}</span>
              <span>{numero(topo / 2)}</span>
              <span>0</span>
            </div>
            <div className="relative flex-1 h-36" onMouseLeave={() => setAtiva(null)}>
              <div className="absolute inset-x-0 top-0 border-t border-slate-200" />
              <div className="absolute inset-x-0 top-1/2 border-t border-slate-200" />
              <div className="absolute inset-0 flex border-b border-slate-400">
                {colunas.map((col, i) => (
                  <div
                    key={col.de}
                    onMouseEnter={() => setAtiva(i)}
                    onClick={() => setAtiva(i)}
                    className={`flex-1 flex items-end justify-center gap-0.5 px-px ${ativa === i ? 'bg-slate-100' : ''}`}
                  >
                    <span className={`flex-1 max-w-[16px] rounded-t ${COR_ENTRADA}`} style={altura(col.entradas)} />
                    <span className={`flex-1 max-w-[16px] rounded-t ${COR_SAIDA}`} style={altura(col.saidas)} />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="flex justify-between text-xs text-slate-600 mt-2 pl-6">
            <span>{curta(colunas[0].de)}</span>
            <span>{curta(colunas[colunas.length - 1].ate)}</span>
          </p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-slate-700 font-medium">Ver em tabela</summary>
            <table className="w-full mt-2">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className={`${cabecalho} !text-left`}>Data</th>
                  <th className={cabecalho}>Entradas</th>
                  <th className={cabecalho}>Saídas</th>
                </tr>
              </thead>
              <tbody>
                {colunas
                  .filter((col) => col.entradas || col.saidas)
                  .map((col) => (
                    <tr key={col.de} className="border-b border-slate-100">
                      <td className="py-2 px-2">{nome(col)}</td>
                      <td className={celula}>{numero(col.entradas)}</td>
                      <td className={celula}>{numero(col.saidas)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Cartao>
  );
}

function Idades({ p }: { p: Resultado }) {
  const maior = Math.max(1, ...p.idades.map((i) => i.total));
  return (
    <Cartao titulo="Tempo em estoque" nota="Contado da data de entrada registrada, não da data da nota">
      <ul className="space-y-3">
        {p.idades.map((i) => (
          <li key={i.texto} className="flex items-center gap-2 text-sm">
            <span className="w-32 shrink-0">{i.texto}</span>
            <span className="flex-1 flex items-center gap-2">
              <span
                className="h-3 rounded-r bg-slate-600"
                style={{ width: `calc((100% - 3rem) * ${i.total / maior})` }}
              />
              <span className="font-semibold tabular-nums">{numero(i.total)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}

function PorEmpresa({ p, empresa }: { p: Resultado; empresa: string }) {
  const lojas = LOJAS.filter((l) => !empresa || l.nome === empresa);
  return (
    <Cartao titulo="Por empresa" nota="Estoque, pendências e devoluções são de agora; entradas e saídas, do período">
      <div className="overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className={`${cabecalho} !text-left !pl-0`}>Empresa</th>
              <th className={cabecalho}>Estoque</th>
              <th className={cabecalho}>Entradas</th>
              <th className={cabecalho}>Saídas</th>
              <th className={cabecalho}>Pendências</th>
              <th className={cabecalho}>A devolver</th>
            </tr>
          </thead>
          <tbody>
            {lojas.map(({ nome }) => {
              const e = p.porEmpresa(nome);
              return (
                <tr key={nome} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="py-2 pr-2 text-left font-bold">
                    {nome}
                  </th>
                  <td className={`${celula} font-semibold`}>{numero(e.estoque)}</td>
                  <td className={celula}>{numero(e.entradas)}</td>
                  <td className={celula}>{numero(e.saidas)}</td>
                  <td className={celula}>{numero(e.pendencias)}</td>
                  <td className={celula}>{numero(e.aDevolver)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {p.transferencias.length > 0 && (
        <p className="text-sm text-slate-600 mt-2">
          {plural(p.transferencias.length, 'transferência', 'transferências')} entre empresas no período.
        </p>
      )}
    </Cartao>
  );
}

function Pessoas({ p }: { p: Resultado }) {
  return (
    <Cartao titulo="Quem registrou" nota="No período, com o que ainda está pendente">
      {p.pessoas.length === 0 ? (
        <p className="text-slate-600">Nenhum registro neste período.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className={`${cabecalho} !text-left !pl-0`}>Nome</th>
              <th className={cabecalho}>Registros</th>
              <th className={cabecalho}>Pendentes</th>
            </tr>
          </thead>
          <tbody>
            {p.pessoas.map((x) => (
              <tr key={x.nome} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="py-2 pr-2 text-left font-bold break-words">
                  {x.nome}
                </th>
                <td className={celula}>{numero(x.registros)}</td>
                <td className={celula}>{numero(x.pendencias)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Cartao>
  );
}

function Ultimas({ p, irPara }: { p: Resultado; irPara: (aba: Destino) => void }) {
  return (
    <Cartao
      titulo="Últimas movimentações"
      acao={
        <button type="button" onClick={() => irPara('Relatório')} className="text-sm font-medium text-orange-700 hover:underline">
          Ver relatório
        </button>
      }
    >
      {p.ultimas.length === 0 ? (
        <p className="text-slate-600">Nenhuma movimentação aprovada.</p>
      ) : (
        <ul className="divide-y divide-slate-100 -my-2">
          {p.ultimas.map((m) => (
            <li key={m.id} className="py-2 text-sm">
              <span className="flex flex-wrap gap-x-2 font-bold">
                {m.modelo} <span className="tracking-wider break-all">{m.serie}</span>
              </span>
              <span className="text-slate-600">
                {m.operacao} • {descreverUnidade(m)} • {formatarData(m.data_movimento)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  );
}
