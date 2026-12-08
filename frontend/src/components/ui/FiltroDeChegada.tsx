import { Filter, X } from 'lucide-react';

interface FiltroDeChegadaProps {
  rotulo: string;
  contagem: number;
  aoLimpar: () => void;
}

const FiltroDeChegada = ({ rotulo, contagem, aoLimpar }: FiltroDeChegadaProps) => (
  <div
    data-testid="filtro-de-chegada"
    className="mb-4 flex flex-wrap items-center gap-3 rounded-full border border-accent/40 bg-accent/10 py-1.5 pl-4 pr-1.5 text-xs text-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
  >
    <Filter size={14} strokeWidth={1.75} className="shrink-0" />
    <span className="font-medium">{rotulo}</span>
    <span className="badge badge-muted mono-data">{contagem}</span>
    <button type="button" onClick={aoLimpar} className="btn btn-ghost btn-sm ml-auto">
      <X size={13} strokeWidth={1.75} />
      Mostrar todos
    </button>
  </div>
);

export default FiltroDeChegada;
