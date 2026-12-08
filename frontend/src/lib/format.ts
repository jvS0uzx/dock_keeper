const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 B';
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), BYTE_UNITS.length - 1);
  return `${parseFloat((bytes / 1024 ** i).toFixed(2))} ${BYTE_UNITS[i]}`;
};

export const formatGB = (bytes: number): string => (bytes / 1024 ** 3).toFixed(1);

export const relativeTime = (iso: string | null): string => {
  if (!iso) return 'nunca';
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  return `há ${Math.floor(hours / 24)}d`;
};

export const formatDateTime = (iso: string): string => {
  const date = new Date(iso);
  return isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR');
};

export const formatRate = (bytesPerSecond: number | null): string =>
  bytesPerSecond === null ? '—' : `${formatBytes(bytesPerSecond)}/s`;

export const formatPercent = (valor: number | null, casas = 0): string =>
  valor === null ? '—' : `${valor.toFixed(casas)}%`;

export const formatLoad = (valor: number | null): string =>
  valor === null ? '—' : valor.toFixed(2);

export const formatLatency = (ms: number | null): string => {
  if (ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
};

const UNIDADES_DE_BIT = ['bps', 'kbps', 'Mbps', 'Gbps', 'Tbps'];

const numeroCurto = (valor: number): string =>
  valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export const formatBps = (bps: number | null | undefined): string => {
  if (bps === null || bps === undefined) return '—';
  if (bps < 1000) return `${Math.round(bps)} bps`;
  const escala = Math.min(Math.floor(Math.log10(bps) / 3), UNIDADES_DE_BIT.length - 1);
  return `${numeroCurto(bps / 1000 ** escala)} ${UNIDADES_DE_BIT[escala]}`;
};

export const formatVelocidade = (mbps: number | null | undefined): string => {
  if (mbps === null || mbps === undefined) return '—';
  if (mbps >= 1000) return `${numeroCurto(mbps / 1000)} Gbps`;
  return `${numeroCurto(mbps)} Mbps`;
};

export const formatUptime = (segundos: number | null | undefined): string => {
  if (segundos === null || segundos === undefined) return '—';
  const dias = Math.floor(segundos / 86400);
  const horas = Math.floor((segundos % 86400) / 3600);
  const minutos = Math.floor((segundos % 3600) / 60);
  if (dias > 0) return `${dias}d ${horas}h`;
  if (horas > 0) return `${horas}h ${minutos}min`;
  return `${minutos}min`;
};

export const formatContador = (valor: number | null | undefined): string =>
  valor === null || valor === undefined ? '—' : valor.toLocaleString('pt-BR');

export const rotuloDaVersao = (bruta: string): string => {
  const versao = bruta.trim().replace(/^v/i, '');
  return /^\d/.test(versao) ? `v${versao}` : versao;
};

const DIA_MS = 24 * 60 * 60 * 1000;

const LIMITE_DE_DIAS_SEM_MARCA_FIXA = 3;

const MAXIMO_DE_MARCAS_DIARIAS = 12;

export const rotuloDeTempo = (spanMs: number) => (ms: number): string => {
  const d = new Date(ms);
  if (spanMs > LIMITE_DE_DIAS_SEM_MARCA_FIXA * DIA_MS) {
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }
  if (spanMs > DIA_MS) {
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

const diaSeguinte = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

export const marcasDiarias = (inicioMs: number, fimMs: number): number[] => {
  const inicio = new Date(inicioMs);
  let dia = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
  if (dia.getTime() < inicioMs) dia = diaSeguinte(dia);
  const marcas: number[] = [];
  while (dia.getTime() <= fimMs) {
    marcas.push(dia.getTime());
    dia = diaSeguinte(dia);
  }
  return marcas;
};

export const marcasDoEixoDeTempo = (inicioMs: number, fimMs: number): number[] | undefined => {
  if (fimMs - inicioMs <= LIMITE_DE_DIAS_SEM_MARCA_FIXA * DIA_MS) return undefined;
  const marcas = marcasDiarias(inicioMs, fimMs);
  const passo = Math.max(1, Math.ceil(marcas.length / MAXIMO_DE_MARCAS_DIARIAS));
  return marcas.filter((_, i) => i % passo === 0);
};
