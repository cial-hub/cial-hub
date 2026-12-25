/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Endereço antigo da página do cliente, já divulgado; mantém o ?id=
  async redirects() {
    return [
      { source: '/pedido', destination: '/solicitar-orcamento', permanent: false },
      // Endereço próprio das séries (ex.: cial-series.vercel.app): abre direto nelas
      {
        source: '/',
        has: [{ type: 'host', value: '.*serie.*' }],
        destination: '/series',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
