import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CIAL — Séries STIHL',
  description: 'Conferência e movimentação de máquinas STIHL pelo número de série',
  // As séries têm entrada própria: o atalho delas não se chama "CIAL Peças"
  manifest: null,
  appleWebApp: null,
};

export default function SeriesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
