import type { AbaDoMenu } from '../../lib/menu';

interface AbasInternasProps {
  rotulo: string;
  abas: AbaDoMenu[];
  ativa: string;
  abrir: (aba: string) => void;
}

const AbasInternas = ({ rotulo, abas, ativa, abrir }: AbasInternasProps) => (
  <div className="px-4 pt-4 md:px-8">
    <div role="tablist" aria-label={rotulo} className="sunken inline-flex gap-1 rounded-full p-1">
      {abas.map(({ aba, rotulo: nome }) => (
        <button
          key={aba}
          type="button"
          role="tab"
          aria-selected={aba === ativa}
          onClick={() => abrir(aba)}
          className="segmento rounded-full px-4 py-1.5 text-xs font-semibold"
        >
          {nome}
        </button>
      ))}
    </div>
  </div>
);

export default AbasInternas;
