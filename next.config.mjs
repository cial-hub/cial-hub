/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Endereço antigo da página do cliente, já divulgado; mantém o ?id=
  async redirects() {
    return [{ source: '/pedido', destination: '/solicitar-orcamento', permanent: false }];
  },
};

export default nextConfig;
