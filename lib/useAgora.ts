import { useEffect, useState } from 'react';

// Hora atual, renovada a cada minuto: os avisos de prazo mudam com a página aberta
export function useAgora() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), 60_000);
    return () => clearInterval(relogio);
  }, []);
  return agora;
}
