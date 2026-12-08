import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

import type { AlertItem, ContainerLiveStat, DomainRecord, ServerLiveStat } from '../lib/api';
import type { SiteAccess } from '../lib/session';
import { DialogContext, type DialogApi } from '../components/ui/dialog-context';
import { NavigationContext } from '../components/ui/navigation-context';
import { SessionContext, type SessionState } from '../components/ui/session-context';
import { SiteScopeContext, type SiteScopeState } from '../components/ui/site-scope-context';

export const alerta = (extra: Partial<AlertItem> = {}): AlertItem => ({
  id: 1,
  key: 'cpu:srv-a',
  severity: 'critical',
  text: 'alerta 1',
  status: 'open',
  server_id: 'srv-a',
  site_id: null,
  rule_id: null,
  created_at: '2026-12-08T12:00:00Z',
  acked_at: null,
  acked_by: null,
  resolved_at: null,
  delivery: 'enviado',
  attempts: 1,
  next_attempt_at: null,
  last_attempt_at: null,
  last_error: '',
  renotify_count: 0,
  last_notified_at: null,
  last_seen_at: null,
  server_name: 'alfa',
  site_name: null,
  alvo_tipo: null,
  alvo_id: null,
  alvo_nome: null,
  metrica: null,
  valor: null,
  limiar: null,
  unidade: null,
  ...extra,
});

export const servidor = (extra: Partial<ServerLiveStat> = {}): ServerLiveStat => ({
  id: 'srv-a',
  host_ip: '203.0.113.10',
  name: 'alfa',
  uptime: 10,
  disk_used: 1,
  disk_total: 2,
  cpu: 1,
  mem_used: 1,
  mem_total: 2,
  load1: 0.1,
  online: true,
  ssh_handshake_ms: null,
  kind: 'ssh',
  site_id: null,
  os: '',
  platform: '',
  arch: '',
  last_user: '',
  agent_version: '',
  temperature_c: null,
  collect_nginx: false,
  addresses: [],
  net_rx_bps: null,
  net_tx_bps: null,
  rtt_ms: null,
  ...extra,
});

export const container = (extra: Partial<ContainerLiveStat> = {}): ContainerLiveStat =>
  ({
    server_id: 'srv-a',
    docker_id: 'd1',
    name: 'web',
    project: 'loja',
    state: 'running',
    status: 'Up',
    cpu: 1,
    mem_used: 1,
    mem_limit: 2,
    ...extra,
  }) as ContainerLiveStat;

export const dominio = (extra: Partial<DomainRecord> = {}): DomainRecord => ({
  id: 1,
  domain: 'perto.lab',
  server_id: 'srv-a',
  valid: true,
  issuer: 'CA do laboratório',
  days_left: 10,
  error_msg: '',
  invalid_reason: '',
  last_check: '2026-12-08T12:00:00Z',
  ...extra,
});

export const ALERTAS = [
  alerta({ id: 1, key: 'container_down:srv-a:web', severity: 'critical', text: 'alerta 1' }),
  alerta({ id: 2, key: 'cpu:srv-a', severity: 'critical', text: 'alerta 2' }),
  alerta({ id: 3, key: 'container_down:srv-a:api', severity: 'high', text: 'alerta 3' }),
  alerta({ id: 4, key: 'ram:srv-a', severity: 'info', text: 'alerta 4' }),
];

export const SERVIDORES = [
  servidor({ id: 'srv-a', name: 'alfa' }),
  servidor({ id: 'srv-b', name: 'beta', host_ip: '203.0.113.11' }),
  servidor({ id: 'srv-c', name: 'gama', host_ip: '203.0.113.12', online: false }),
  servidor({ id: 'est-1', name: 'estacao', host_ip: '203.0.113.13', online: false, kind: 'agent' }),
];

export const CONTAINERS = [
  container({ docker_id: 'd1', name: 'web', state: 'exited', status: 'Exited (1)' }),
  container({ docker_id: 'd2', name: 'job', state: 'exited', status: 'Exited (0)' }),
  container({ docker_id: 'd3', name: 'api', state: 'running' }),
];

export const DOMINIOS = [
  dominio({ id: 1, domain: 'perto.lab', days_left: 10 }),
  dominio({ id: 2, domain: 'vence.lab', days_left: 20 }),
  dominio({ id: 3, domain: 'longe.lab', days_left: 200 }),
  dominio({ id: 4, domain: 'invalido.lab', days_left: 5, valid: false, invalid_reason: 'autoassinado' }),
  dominio({ id: 5, domain: 'pendente.lab', days_left: 0, last_check: null }),
];

export interface Painel {
  alertas?: unknown;
  servidores?: unknown;
  containers?: unknown;
  dominios?: unknown;
  prontidao?: unknown;
  bancos?: unknown;
  foraDoAr?: ('alertas' | 'metricas' | 'dominios' | 'prontidao')[];
}

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

export const servirPainel = (painel: Painel = {}) => {
  const pedidos: string[] = [];
  const estado: Painel = {
    alertas: ALERTAS,
    servidores: SERVIDORES,
    containers: CONTAINERS,
    dominios: DOMINIOS,
    prontidao: { status: 'ok' },
    bancos: [],
    foraDoAr: [],
    ...painel,
  };
  const fonte = (nome: 'alertas' | 'metricas' | 'dominios' | 'prontidao', corpo: unknown) =>
    estado.foraDoAr?.includes(nome) ? json(503, { error: `${nome} fora do ar` }) : json(200, corpo);

  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: RequestInfo | URL) => {
      const { pathname, search } = new URL(String(entrada), 'http://painel.teste');
      pedidos.push(`${pathname}${search}`);
      if (pathname === '/api/alerts') return fonte('alertas', estado.alertas);
      if (pathname === '/api/alerts/summary') return json(200, { open: 0, acked: 0, falhou: 0 });
      if (pathname === '/api/metrics/live') {
        return fonte('metricas', { servers: estado.servidores, containers: estado.containers, load_balancing: [] });
      }
      if (pathname === '/api/ssl/domains') return fonte('dominios', estado.dominios);
      if (pathname === '/api/readyz') return fonte('prontidao', estado.prontidao);
      if (pathname === '/api/bancos') return json(200, estado.bancos);
      if (pathname === '/api/sites') return json(200, [{ id: 3, name: 'Filial Norte', code: 'norte' }]);
      return json(200, []);
    }),
  );

  const de = (caminho: string) => pedidos.filter((p) => p.split('?')[0] === caminho);
  return { pedidos, estado, de };
};

export const ADMIN_GLOBAL: SiteAccess[] = [{ site_id: null, role: 'admin' }];

export const renderNoPainel = (tela: ReactElement, { unidade = null as number | null } = {}) => {
  const abrir = vi.fn();
  const sessao: SessionState = {
    username: 'p',
    role: 'admin',
    accesses: ADMIN_GLOBAL,
    isToken: false,
    logout: vi.fn(),
  };
  const escopo: SiteScopeState = {
    siteId: unidade === null ? 'all' : String(unidade),
    numericSiteId: unidade,
    setSiteId: vi.fn(),
    sites: [{ id: 3, name: 'Filial Norte', code: 'norte' }] as SiteScopeState['sites'],
    siteName: (id) => (id === 3 ? 'Filial Norte' : '—'),
    reloadSites: vi.fn(),
  };
  const dialogo: DialogApi = { confirm: vi.fn(), prompt: vi.fn(), notify: vi.fn() };
  const navegacao = { openSite: vi.fn(), openMachine: vi.fn(), goBack: vi.fn(), abrir };

  const resultado = render(
    <SessionContext.Provider value={sessao}>
      <SiteScopeContext.Provider value={escopo}>
        <NavigationContext.Provider value={navegacao}>
          <DialogContext.Provider value={dialogo}>{tela}</DialogContext.Provider>
        </NavigationContext.Provider>
      </SiteScopeContext.Provider>
    </SessionContext.Provider>,
  );
  return { ...resultado, abrir };
};
