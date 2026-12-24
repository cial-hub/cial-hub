// Pedaço do desenho explodido com a peça no centro, para reconhecer a peça sem abrir a máquina.
// O translate em % usa o tamanho da própria imagem, então vale para qualquer proporção.
export default function RecorteDoDesenho({
  url,
  x,
  y,
}: {
  url: string | null;
  x: number | null;
  y: number | null;
}) {
  return (
    <span className="relative block w-24 h-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
      {url && x !== null && y !== null ? (
        <>
          <img
            src={url}
            alt=""
            loading="lazy"
            className="absolute left-1/2 top-1/2 w-[600%] max-w-none"
            style={{ transform: `translate(-${x}%, -${y}%)` }}
          />
          <span className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-orange-600" />
        </>
      ) : (
        <span className="flex h-full items-center justify-center text-xs text-slate-500">
          Sem desenho
        </span>
      )}
    </span>
  );
}
