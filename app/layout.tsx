import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CIAL — Catálogo de Peças',
  description: 'Catálogo de peças, vista explodida e pré-OS da CIAL',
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
      <body>{children}</body>
    </html>
  );
}
