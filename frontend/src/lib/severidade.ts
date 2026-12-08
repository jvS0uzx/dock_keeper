export type Severidade = 'critical' | 'high' | 'warning' | 'info';

export const SEVERIDADES: readonly Severidade[] = ['critical', 'high', 'warning', 'info'];

export const SEVERIDADE: Record<Severidade, { rotulo: string; classe: string }> = {
  critical: { rotulo: 'Crítica', classe: 'badge badge-crit' },
  high: { rotulo: 'Alta', classe: 'badge badge-high' },
  warning: { rotulo: 'Atenção', classe: 'badge badge-warn' },
  info: { rotulo: 'Informativa', classe: 'badge' },
};

export const ehSeveridade = (valor: string): valor is Severidade =>
  (SEVERIDADES as readonly string[]).includes(valor);

export const seloDaSeveridade = (valor: string): { rotulo: string; classe: string } =>
  ehSeveridade(valor) ? SEVERIDADE[valor] : { rotulo: valor, classe: 'badge' };
