'use client';

import { useEffect, useState } from 'react';
import { Download, Phone, Printer, Share2 } from 'lucide-react';
import { useLoja } from '@/lib/lojas';
import type { ExibicaoDePreco } from '@/lib/orcamento';
import { BOTAO, BOTAO_CLARO, Item, Ordem } from './comum';

// A mesma escolha vale para o orçamento de venda
const CHAVE_EXIBICAO = 'cial-exibicao-preco';

type Gerador = typeof import('./ordemPdf');

export default function EnviarOrdem({ ordem, itens }: { ordem: Ordem; itens: Item[] }) {
  const unidade = useLoja() ?? '';
  const [gerador, setGerador] = useState<Gerador | null>(null);
  const [exibicao, setExibicao] = useState<ExibicaoDePreco>('por_peca');
  const [podeCompartilhar, setPodeCompartilhar] = useState(false);
  const [aviso, setAviso] = useState('');

  // Carrega antes do clique: o navegador só deixa compartilhar e abrir janela na hora do toque
  useEffect(() => {
    import('./ordemPdf').then(setGerador, () =>
      setAviso('Não foi possível preparar o PDF. Abra a página de novo.')
    );
    if (localStorage.getItem(CHAVE_EXIBICAO) === 'so_total') setExibicao('so_total');
    const teste = new File([''], 'teste.pdf', { type: 'application/pdf' });
    // No computador a janela de compartilhar não alcança o WhatsApp Web
    const celular = window.matchMedia('(pointer: coarse)').matches;
    setPodeCompartilhar(celular && Boolean(navigator.canShare?.({ files: [teste] })));
  }, []);

  const gerar = () => gerador!.gerarPdfDaOrdem(ordem, itens, unidade, exibicao);

  function imprimir() {
    const doc = gerar();
    doc.autoPrint();
    window.open(URL.createObjectURL(doc.output('blob')), '_blank');
  }

  async function compartilhar() {
    const arquivo = new File([gerar().output('blob')], gerador!.nomeDoPdf(ordem), {
      type: 'application/pdf',
    });
    try {
      await navigator.share({ files: [arquivo], title: `OS nº ${ordem.numero}` });
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        setAviso('Não foi possível compartilhar. Use Baixar PDF.');
    }
  }

  // Sem número: o próprio WhatsApp pergunta para quem mandar
  function abrirWhatsApp() {
    const texto = gerador!.textoDaOrdem(ordem, itens, unidade, exibicao);
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
      <h3 className="font-bold">Imprimir ou enviar ao cliente</h3>
      <p className="text-sm text-slate-600 mt-1">
        Confira o estoque físico antes de enviar. O cliente vê só o código interno
        {ordem.observacoes && ' e também o defeito anotado na OS'}.
      </p>
      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-slate-700">Mostrar</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
          {(
            [
              ['por_peca', 'Preço de cada item e total'],
              ['so_total', 'Só o preço total'],
            ] as const
          ).map(([valor, texto]) => (
            <label key={valor} className="inline-flex items-center gap-2 text-sm py-1.5">
              <input
                type="radio"
                name="exibicao"
                checked={exibicao === valor}
                onChange={() => {
                  setExibicao(valor);
                  localStorage.setItem(CHAVE_EXIBICAO, valor);
                }}
                className="w-4 h-4 accent-orange-600"
              />
              {texto}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" disabled={!gerador} onClick={imprimir} className={BOTAO_CLARO}>
          <Printer className="w-4 h-4" />
          Imprimir
        </button>
        {podeCompartilhar && (
          <button type="button" disabled={!gerador} onClick={compartilhar} className={BOTAO}>
            <Share2 className="w-4 h-4" />
            Enviar PDF
          </button>
        )}
        <button
          type="button"
          disabled={!gerador}
          onClick={() => gerar().save(gerador!.nomeDoPdf(ordem))}
          className={BOTAO_CLARO}
        >
          <Download className="w-4 h-4" />
          Baixar PDF
        </button>
        <button type="button" disabled={!gerador} onClick={abrirWhatsApp} className={BOTAO_CLARO}>
          <Phone className="w-4 h-4" />
          Abrir WhatsApp
        </button>
      </div>
      <p className="text-sm text-slate-600 mt-3">
        {podeCompartilhar
          ? 'Toque em Enviar PDF e escolha o WhatsApp e o cliente.'
          : `No WhatsApp, escolha o cliente. Para mandar o PDF junto, clique antes em Baixar PDF e anexe o arquivo os-cial-${ordem.numero}.pdf na conversa.`}
      </p>
      {aviso && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {aviso}
        </p>
      )}
    </section>
  );
}
