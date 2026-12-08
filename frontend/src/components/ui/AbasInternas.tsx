import type { AbaDoMenu } from '../../lib/menu';

interface AbasInternasProps {
  rotulo: string;
  abas: AbaDoMenu[];
  ativa: string;
  abrir: (aba: string) => void;
}

const AbasInternas = ({ rotulo, abas, ativa, abrir }: AbasInternasProps) => (
  <div role="tablist" aria-label={rotulo} className="flex gap-1 border-b border-line px-4 py-3 md:px-8">
    {abas.map(({ aba, rotulo: nome }) => (
      <button
        key={aba}
        type="button"
        role="tab"
        aria-selected={aba === ativa}
        onClick={() => abrir(aba)}
        className={`btn text-xs ${
          aba === ativa ? 'border border-accent/50 bg-accent/10 text-accent' : 'btn-ghost text-text-mut'
        }`}
      >
        {nome}
      </button>
    ))}
  </div>
);

export default AbasInternas;
