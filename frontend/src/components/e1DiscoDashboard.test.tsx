import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

import Dashboard from './Dashboard';
import { semEspera } from '../test/usuario';
import { DialogContext, type DialogApi } from './ui/dialog-context';
import { NavigationContext } from './ui/navigation-context';
import { SessionContext, type SessionState } from './ui/session-context';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';

const eixos = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock('recharts', async (importOriginal) => {
  const { comLarguraFixa } = await import('../test/recharts');
  return {
    ...comLarguraFixa(await importOriginal<typeof import('recharts')>()),
    XAxis: (props: Record<string, unknown>) => {
      eixos.push(props);
      return null;
    },
  };
});

const api = vi.hoisted(() => ({
  liveMetrics: vi.fn(),
  servers: vi.fn(),
  history: vi.fn(),
  annotations: vi.fn(),
}));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api,
  openStream: () => Promise.reject(new Error('sem stream no teste')),
}));

const servidor = {
  id: 'v1',
  name: 'VPS-1',
  host_ip: '203.0.113.25',
  addresses: ['203.0.113.25'],
  uptime: 10,
  disk_used: 1,
  disk_total: 2,
  mem_used: 1,
  mem_total: 2,
  cpu: 1,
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
  net_rx_bps: null,
  net_tx_bps: null,
  rtt_ms: null,
};

const dialogo: DialogApi = { confirm: vi.fn(), prompt: vi.fn(), notify: vi.fn() };
const sessao: SessionState = {
  username: 'p',
  role: 'admin',
  accesses: [{ site_id: null, role: 'admin' }],
  isToken: false,
  logout: vi.fn(),
};
const escopo: SiteScopeState = {
  siteId: 'all',
  setSiteId: vi.fn(),
  numericSiteId: null,
  sites: [],
  siteName: () => '',
  reloadSites: vi.fn(),
  sitesError: null,
};

const dia = 24 * 60 * 60 * 1000;
const fim = new Date(2026, 11, 7, 12, 0).getTime();
const pontos = Array.from({ length: 8 }, (_, i) => ({ ts: new Date(fim - (7 - i) * dia).toISOString(), value: 40 + i }));

describe('CA20 TI-36 gráfico de disco em 7 dias', () => {
  it('usa eixo de tempo numérico e mostra a data', async () => {
    api.liveMetrics.mockResolvedValue({ servers: [servidor], containers: [], load_balancing: [], lb_window_sec: 5, nginx_topologia: [] });
    api.servers.mockResolvedValue([]);
    api.annotations.mockResolvedValue([]);
    api.history.mockResolvedValue(pontos);
    const usuario = semEspera();
    const tela = render(
      <SessionContext.Provider value={sessao}>
        <SiteScopeContext.Provider value={escopo}>
          <NavigationContext.Provider value={{ openSite: vi.fn(), openMachine: vi.fn(), goBack: vi.fn(), abrir: vi.fn() }}>
            <DialogContext.Provider value={dialogo}>
              <Dashboard />
            </DialogContext.Provider>
          </NavigationContext.Provider>
        </SiteScopeContext.Provider>
      </SessionContext.Provider>,
    );

    await usuario.click(await tela.findByRole('combobox', { name: 'Filtrar por IP' }));
    await usuario.click(await tela.findByRole('option', { name: /VPS-1|203\.0\.113\.25/ }));
    await usuario.click(tela.getByRole('combobox', { name: 'Janela do histórico de disco' }));
    await usuario.click(await tela.findByRole('option', { name: /7 dias|7d/i }));
    await vi.waitFor(() => expect(api.history).toHaveBeenCalledWith('v1', 'disk', '7d', expect.anything()));

    await vi.waitFor(() => {
      const eixo = eixos.at(-1) as { type?: string; tickFormatter?: (ms: number) => string };
      expect(eixo.type).toBe('number');
      expect(eixo.tickFormatter?.(fim)).toBe('07/12');
    });
  });
});
