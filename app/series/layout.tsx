import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CIAL — Séries STIHL',
  description: 'Conferência e movimentação de máquinas STIHL pelo número de série',
  // Ícone e nome próprios na tela inicial do celular, diferentes dos do catálogo
  manifest: '/series/manifest.webmanifest',
  appleWebApp: { title: 'CIAL SERIE' },
};

export default function SeriesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
