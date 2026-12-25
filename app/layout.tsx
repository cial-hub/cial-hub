import type { Metadata } from 'next';
import Acesso from '@/components/Acesso';

export const metadata: Metadata = {
  title: 'CIAL — Catálogo de Peças',
  description: 'Catálogo de peças, vista explodida e pré-OS da CIAL',
  // Nome e ícone do atalho no celular. O arquivo não traz start_url de propósito:
  // assim o atalho abre a página em que foi criado (ex.: /pedidos-de-pecas).
  manifest: '/cial-pecas.webmanifest',
  appleWebApp: { title: 'CIAL Peças', capable: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <head>
        <script src="https://cdn.tailwindcss.com" async></script>
      </head>
      <body>
        <Acesso>{children}</Acesso>
      </body>
    </html>
  );
}
