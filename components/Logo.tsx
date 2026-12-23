// A logo tem letras pretas e verdes: precisa do fundo branco para aparecer na faixa laranja
export default function Logo({ className = 'h-14' }: { className?: string }) {
  return (
    <span className="inline-flex shrink-0 rounded-lg bg-white px-2.5 py-1.5">
      <img
        src="/logo-cial.svg"
        alt="CIAL Central Implementos Agrícolas"
        className={`${className} w-auto`}
      />
    </span>
  );
}
