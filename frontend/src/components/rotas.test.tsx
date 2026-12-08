import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { semEspera } from '../test/usuario';

import App from '../App';
import { saveSession, clearSession, type SessionInfo } from '../lib/session';

vi.mock('../config', () => ({
  API_TOKEN: 'token-de-teste',
  apiBase: () => '',
  loadRuntimeConfig: () => Promise.resolve(),
}));

vi.mock('./Dashboard', () => ({ default: () => <div>tela do dashboard</div> }));
vi.mock('./ServersView', () => ({ default: () => <div>tela de servidores</div> }));
vi.mock('./AlertsView', () => ({ default: () => <div>tela de alertas</div> }));
vi.mock('./UsersView', () => ({ default: () => <div>tela de usuarios</div> }));
vi.mock('./StationsView', () => ({ default: () => <div>tela de estacoes</div> }));
vi.mock('./MachineDetailView', () => ({ default: () => <div>detalhe da maquina</div> }));
vi.mock('./MetricsHistoryView', () => ({ default: () => <div>tela de historico</div> }));
vi.mock('./DashboardsView', () => ({ default: () => <div>tela de paineis</div> }));
vi.mock('./ContainersView', () => ({ default: () => <div>tela de containers</div> }));
vi.mock('./BancosView', () => ({ default: () => <div>tela de bancos</div> }));
vi.mock('./NginxView', () => ({ default: () => <div>tela de nginx</div> }));
vi.mock('./SslView', () => ({ default: () => <div>tela de ssl</div> }));
vi.mock('./SecurityView', () => ({ default: () => <div>tela de seguranca</div> }));
vi.mock('./LogsView', () => ({ default: () => <div>tela de logs</div> }));
vi.mock('./AlertRulesView', () => ({ default: () => <div>tela de regras</div> }));
vi.mock('./AuditView', () => ({ default: () => <div>tela de auditoria</div> }));
vi.mock('./NetworkView', () => ({ default: () => <div>tela de inventario</div> }));
vi.mock('./FloorPlanView', () => ({ default: () => <div>tela de planta</div> }));
vi.mock('./SitesView', () => ({ default: () => <div>tela de unidades</div> }));
vi.mock('./DevicesView', () => ({ default: () => <div>tela de dispositivos</div> }));
vi.mock('./SiteDetailView', () => ({ default: () => <div>detalhe da unidade</div> }));
vi.mock('./VisaoGeralView', async () => {
  const { useNavigation } = await import('./ui/navigation-context');
  const VisaoGeralFalsa = () => {
    const navegacao = useNavigation() as unknown as { abrir: (destino: string) => void };
    return <button onClick={() => navegacao.abrir('/alertas?severidade=high')}>tela da visao geral</button>;
  };
  return { default: VisaoGeralFalsa };
});

const api = vi.hoisted(() => ({
  sites: vi.fn(),
  alertsSummary: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  readiness: vi.fn(),
}));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api,
}));

const sessaoAdmin: SessionInfo = {
  token: 'tok',
  user_id: 1,
  username: 'joaosouza@exemplo.com.br',
  role: 'admin',
  expires_at: new Date(Date.now() + 3600_000).toISOString(),
  accesses: [{ site_id: null, role: 'admin' }],
};

const sessaoViewer: SessionInfo = { ...sessaoAdmin, role: 'viewer', accesses: [{ site_id: null, role: 'viewer' }] };

const irPara = (caminho: string) => window.history.replaceState({}, '', caminho);

beforeEach(() => {
  localStorage.clear();
  irPara('/dashboard');
  api.sites.mockReset().mockResolvedValue([]);
  api.alertsSummary.mockReset().mockResolvedValue({ open: 0, acked: 0, falhou: 0 });
  api.logout.mockReset().mockResolvedValue(undefined);
  api.readiness.mockReset().mockResolvedValue({ status: 'ok' });
  api.login.mockReset().mockResolvedValue(sessaoAdmin);
});

describe('rotas do painel', () => {
  it('clicar na barra lateral muda a URL', async () => {
    saveSession(sessaoAdmin);
    render(<App />);

    await semEspera().click(await screen.findByText('Servidores'));

    expect(window.location.pathname).toBe('/servidores');
    expect(await screen.findByText('tela de servidores')).toBeTruthy();
  });

  it('recarregar em um caminho abre a tela daquele caminho', async () => {
    saveSession(sessaoAdmin);
    irPara('/alertas');
    render(<App />);

    expect(await screen.findByText('tela de alertas')).toBeTruthy();
  });

  it('voltar e avançar do navegador funcionam', async () => {
    saveSession(sessaoAdmin);
    render(<App />);
    await screen.findByText('tela do dashboard');

    await semEspera().click(screen.getByText('Servidores'));
    await screen.findByText('tela de servidores');

    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    expect(await screen.findByText('tela do dashboard')).toBeTruthy();

    window.history.forward();
    await waitFor(() => expect(window.location.pathname).toBe('/servidores'));
    expect(await screen.findByText('tela de servidores')).toBeTruthy();
  });

  it.each(['/', '/nao-existe', '/login'])('CA03 TI-05 %s com sessão cai na Visão geral', async (caminho) => {
    saveSession(sessaoAdmin);
    irPara(caminho);
    render(<App />);

    expect(await screen.findByText('tela da visao geral')).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/visao-geral'));
  });

  it.each(['/servidores', '/usuarios', '/dispositivos', '/auditoria'])(
    'CA02 CA03 TI-05 %s sem permissão cai na Visão geral',
    async (caminho) => {
      saveSession(sessaoViewer);
      irPara(caminho);
      render(<App />);

      expect(await screen.findByText('tela da visao geral')).toBeTruthy();
      await waitFor(() => expect(window.location.pathname).toBe('/visao-geral'));
    },
  );

  it('CA06 TI-05 login sem destino abre a Visão geral', async () => {
    clearSession();
    irPara('/login');
    render(<App />);

    await semEspera().type(screen.getByLabelText('Usuário ou e-mail'), 'joao');
    await semEspera().type(screen.getByLabelText('Senha'), 'senha-de-teste-1234');
    await semEspera().click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('tela da visao geral')).toBeTruthy();
    expect(window.location.pathname).toBe('/visao-geral');
  });

  it('CA07 abrir leva o filtro na URL e marca a tela de destino', async () => {
    saveSession(sessaoAdmin);
    irPara('/visao-geral');
    render(<App />);

    await semEspera().click(await screen.findByText('tela da visao geral'));

    expect(await screen.findByText('tela de alertas')).toBeTruthy();
    expect(window.location.pathname).toBe('/alertas');
    expect(window.location.search).toBe('?severidade=high');
  });

  it('sem sessão vai para /login e volta ao destino depois de entrar', async () => {
    clearSession();
    irPara('/paineis');
    render(<App />);

    await waitFor(() => expect(window.location.pathname).toBe('/login'));

    await semEspera().type(screen.getByLabelText('Usuário ou e-mail'), 'joao');
    await semEspera().type(screen.getByLabelText('Senha'), 'senha-de-teste-1234');
    await semEspera().click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(window.location.pathname).toBe('/paineis'));
  });

  it('desvio do Sênior: o destino guardado antes do login mantém a busca', async () => {
    clearSession();
    irPara('/alertas?severidade=high');
    render(<App />);

    await waitFor(() => expect(window.location.pathname).toBe('/login'));

    await semEspera().type(screen.getByLabelText('Usuário ou e-mail'), 'joao');
    await semEspera().type(screen.getByLabelText('Senha'), 'senha-de-teste-1234');
    await semEspera().click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(window.location.pathname).toBe('/alertas'));
    expect(window.location.search).toBe('?severidade=high');
  });

  it.each([
    ['/maquinas/srv-1', 'detalhe-maquina'],
    ['/unidades/3', 'detalhe-unidade'],
  ])('desvio do Sênior: CA04 sem seletor de unidade em %s', async (caminho, tela) => {
    saveSession(sessaoAdmin);
    irPara(caminho);
    render(<App />);

    await waitFor(() => expect(document.querySelector(`[data-tela="${tela}"]`)).toBeTruthy());
    expect(document.getElementById('sidebar-site')).toBeNull();
  });

  it('controle do CA04: Estações, que o detalhe de máquina marca, tem o seletor', async () => {
    saveSession(sessaoAdmin);
    irPara('/estacoes');
    render(<App />);

    await waitFor(() => expect(document.querySelector('[data-tela="stations"]')).toBeTruthy());
    expect(document.getElementById('sidebar-site')).toBeTruthy();
  });

  it('detalhe de máquina tem caminho próprio', async () => {
    saveSession(sessaoAdmin);
    irPara('/maquinas/srv-1');
    render(<App />);

    expect(await screen.findByText('detalhe da maquina')).toBeTruthy();
  });
});

const ENDERECOS: [string, string, string, string | null][] = [
  ['/dashboard', 'dashboard', 'monitor', null],
  ['/historico', 'history', 'graficos', 'Histórico'],
  ['/paineis', 'dashboards', 'graficos', 'Painéis'],
  ['/containers', 'containers', 'containers', null],
  ['/bancos', 'bancos', 'bancos', null],
  ['/nginx', 'nginx', 'nginx', null],
  ['/ssl', 'ssl', 'ssl', null],
  ['/seguranca', 'security', 'logs-seguranca', 'Portas e acessos'],
  ['/logs', 'logs', 'logs-seguranca', 'Busca de logs'],
  ['/alertas', 'alertas', 'alertas', 'Alertas'],
  ['/regras', 'alerts', 'alertas', 'Regras'],
  ['/servidores', 'servers', 'servidores', null],
  ['/usuarios', 'users', 'usuarios', null],
  ['/auditoria', 'audit', 'auditoria', null],
  ['/estacoes', 'stations', 'estacoes', null],
  ['/inventario', 'network', 'inventario', null],
  ['/planta', 'floorplan', 'planta', null],
  ['/unidades', 'sites', 'unidades', null],
  ['/dispositivos', 'devices', 'dispositivos', null],
  ['/unidades/3', 'detalhe-unidade', 'unidades', null],
  ['/maquinas/srv-1', 'detalhe-maquina', 'estacoes', null],
];

describe('CA03 TI-04 endereço aberto direto leva à mesma tela, marcada', () => {
  it.each(ENDERECOS)('%s', async (caminho, tela, itemMarcado, aba) => {
    saveSession(sessaoAdmin);
    irPara(caminho);
    render(<App />);

    await waitFor(() => expect(document.querySelector(`[data-tela="${tela}"]`)).toBeTruthy());
    expect(window.location.pathname).toBe(caminho);
    const marcados = [...document.querySelectorAll('[aria-current="page"]')].map((el) => el.getAttribute('data-item'));
    expect(marcados).toEqual([itemMarcado]);
    if (aba === null) {
      expect(screen.queryByRole('tablist')).toBeNull();
    } else {
      expect(screen.getByRole('tab', { selected: true }).textContent).toBe(aba);
      expect(screen.getAllByRole('tab')).toHaveLength(2);
    }
  });
});

describe('modo token', () => {
  it('não entra sozinho: mostra o login com o botão de token', async () => {
    clearSession();
    irPara('/dashboard');
    render(<App />);

    expect(await screen.findByLabelText('Usuário ou e-mail')).toBeTruthy();
    expect(screen.queryByText('tela do dashboard')).toBeNull();
    expect(screen.getByRole('button', { name: /token \(dev\)/i })).toBeTruthy();
  });

  it('entra só depois do clique, e o rodapé avisa que é máquina', async () => {
    clearSession();
    irPara('/dashboard');
    render(<App />);

    await semEspera().click(await screen.findByRole('button', { name: /token \(dev\)/i }));

    expect(await screen.findByText('tela do dashboard')).toBeTruthy();
    expect(screen.getByText('api-token (dev)')).toBeTruthy();
  });
});
