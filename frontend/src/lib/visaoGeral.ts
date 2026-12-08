import type { AlertItem, ContainerLiveStat, DomainRecord, ServerLiveStat } from './api';
import { SEVERIDADES, ehSeveridade, type Severidade } from './severidade';

export const JANELA_DE_VENCIMENTO_DIAS = 30;
export const FILTRO_SEM_COLETA = 'sem-coleta';
export const FILTRO_PARADOS_COM_ALERTA = 'parados-com-alerta';
export const FILTRO_VENCEM_EM_30_DIAS = 'vencem-em-30-dias';

export type ContagemPorSeveridade = Record<Severidade, number> & { total: number };

export const alertasPorSeveridade = (alertas: AlertItem[]): ContagemPorSeveridade => {
  const contagem = Object.fromEntries(SEVERIDADES.map((s) => [s, 0])) as Record<Severidade, number>;
  for (const alerta of alertas) {
    if (ehSeveridade(alerta.severity)) contagem[alerta.severity] += 1;
  }
  return { ...contagem, total: alertas.length };
};

export const servidoresSemColeta = (servers: ServerLiveStat[]): ServerLiveStat[] =>
  servers.filter((s) => !s.online && s.kind !== 'agent');

export const chaveDeQueda = (c: { server_id: string; name: string }): string =>
  `container_down:${c.server_id}:${c.name}`;

export const containersParadosComAlerta = (
  containers: ContainerLiveStat[],
  alertas: AlertItem[],
): ContainerLiveStat[] => {
  const abertas = new Set(alertas.filter((a) => a.status === 'open').map((a) => a.key));
  return containers.filter(
    (c) => c.state !== 'running' && c.state !== '' && abertas.has(chaveDeQueda(c)),
  );
};

export const certificadosAVencer = (
  domains: DomainRecord[],
  dias: number = JANELA_DE_VENCIMENTO_DIAS,
): DomainRecord[] => domains.filter((d) => d.last_check !== null && d.valid && d.days_left <= dias);

export const nadaForaDoNormal = (e: {
  leiturasOk: boolean;
  alertas: number;
  servidores: number;
  containers: number;
  certificados: number;
  degradado: string[] | null;
}): boolean =>
  e.leiturasOk &&
  e.degradado !== null &&
  e.degradado.length === 0 &&
  e.alertas === 0 &&
  e.servidores === 0 &&
  e.containers === 0 &&
  e.certificados === 0;
