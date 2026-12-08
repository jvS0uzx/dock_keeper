import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';

import AlertsView from './AlertsView';
import DegradacaoAviso from './DegradacaoAviso';
import SitesView from './SitesView';
import UsersView from './UsersView';
import * as apiLib from '../lib/api';
import { avancar, semEspera } from '../test/usuario';
import { DialogContext, type DialogApi } from './ui/dialog-context';
import { NavigationContext } from './ui/navigation-context';
import { SessionContext, type SessionState } from './ui/session-context';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';

const dialogo: DialogApi = { confirm: vi.fn(), prompt: vi.fn(), notify: vi.fn() };

const sessao: SessionState = {
  username: 'adm1',
  role: 'admin',
  accesses: [{ site_id: null, role: 'admin' }],
  isToken: false,
  logout: vi.fn(),
};

const escopo: SiteScopeState = {
  siteId: 'all',
  numericSiteId: null,
  setSiteId: vi.fn(),
  sites: [],
  siteName: () => '',
  reloadSites: vi.fn(),
  sitesError: null,
};

const renderizar = (tela: React.ReactElement) =>
  render(
    <SessionContext.Provider value={sessao}>
      <SiteScopeContext.Provider value={escopo}>
        <NavigationContext.Provider value={{ openSite: vi.fn(), openMachine: vi.fn(), goBack: vi.fn(), abrir: vi.fn() }}>
          <DialogContext.Provider value={dialogo}>{tela}</DialogContext.Provider>
        </NavigationContext.Provider>
      </SiteScopeContext.Provider>
    </SessionContext.Provider>,
  );

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

type Rota = (url: string, metodo: string) => Response;

const servir = (rota: Rota) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => rota(String(entrada), init?.method ?? 'GET')),
  );

const alerta = {
  id: 1,
  key: 'container_down:srv:web',
  severity: 'high',
  text: 'Container web parado',
  status: 'open',
  server_id: 'srv',
  site_id: null,
  rule_id: null,
  created_at: '2026-12-07T12:00:00Z',
  acked_at: null,
  acked_by: null,
  resolved_at: null,
  delivery: 'sem_canal',
  attempts: 0,
  next_attempt_at: null,
  last_attempt_at: null,
  last_error: '',
};

const critico = { ...alerta, id: 2, key: 'host:srv', severity: 'critical', text: 'VPS fora do ar' };

const evento = () => (apiLib as unknown as { PRONTIDAO_MUDOU?: string }).PRONTIDAO_MUDOU;

beforeEach(() => {
  (dialogo.confirm as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(true);
  (dialogo.notify as ReturnType<typeof vi.fn>).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CA07 TI-14 severidade alta na tela de alertas', () => {
  beforeEach(() => servir(() => json(200, [alerta, critico])));

  it('mostra o rótulo Alta com a classe própria', async () => {
    renderizar(<AlertsView />);

    const item = (await screen.findByText('Container web parado')).closest('li') as HTMLElement;
    const selo = within(item).getByText('Alta');

    expect(selo.className).toContain('badge-high');
  });

  it('filtra por Alta', async () => {
    const usuario = semEspera();
    renderizar(<AlertsView />);
    await screen.findByText('VPS fora do ar');

    await usuario.click(screen.getByLabelText('Severidade'));
    const opcoes = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(opcoes).toEqual(['Todas', 'Crítica', 'Alta', 'Atenção', 'Informativa']);
    await usuario.click(screen.getByRole('option', { name: 'Alta' }));

    expect(screen.getByText('Container web parado')).toBeTruthy();
    expect(screen.queryByText('VPS fora do ar')).toBeNull();
  });
});

describe('CA06 TI-13 aviso de degradação', () => {
  it.each(['Reconhecer', 'Resolver'])('%s com sucesso avisa que a prontidão mudou', async (acao) => {
    servir((_, metodo) => (metodo === 'POST' ? json(200, alerta) : json(200, [alerta])));
    const ouvinte = vi.fn();
    const nome = evento();
    expect(nome).toBeTruthy();
    window.addEventListener(nome as string, ouvinte);
    const usuario = semEspera();
    renderizar(<AlertsView />);

    await usuario.click(await screen.findByRole('button', { name: acao }));

    await vi.waitFor(() => expect(ouvinte).toHaveBeenCalled());
    window.removeEventListener(nome as string, ouvinte);
  });

  it('relê na hora no evento, a cada 5 s com motivo e a cada 30 s sem motivo', async () => {
    const comMotivo = { status: 'degradado', db: 'ok', alertas_sem_canal: 1, degradado: ['alerta preso sem canal'] };
    const semMotivo = { status: 'ok', db: 'ok', degradado: [] };
    let atual: unknown = comMotivo;
    const readiness = vi.spyOn(apiLib.api, 'readiness').mockImplementation(async () => atual as apiLib.Readiness);
    vi.useFakeTimers();
    render(<DegradacaoAviso irParaAlertas={vi.fn()} />);
    await avancar(0);
    expect(readiness).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new CustomEvent(evento() ?? 'evento-inexistente'));
    });
    expect(readiness).toHaveBeenCalledTimes(2);

    await avancar(5000);
    expect(readiness).toHaveBeenCalledTimes(3);

    atual = semMotivo;
    await avancar(5000);
    expect(readiness).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole('status')).toBeNull();

    await avancar(29000);
    expect(readiness).toHaveBeenCalledTimes(4);
    await avancar(1000);
    expect(readiness).toHaveBeenCalledTimes(5);
  });
});

const conta = (id: number, username: string) => ({
  id,
  username,
  nome: username,
  email: '',
  role: 'admin',
  active: true,
  last_login: null,
  created_at: '',
  accesses: [],
});

describe('CA10 TI-19 a própria conta não é oferecida para desativar nem remover', () => {
  it('esconde as duas ações só na linha de quem está logado', async () => {
    servir((url) => (url.includes('/api/users') ? json(200, [conta(1, 'adm1'), conta(2, 'adm2')]) : json(200, [])));
    renderizar(<UsersView />);

    const minha = (await screen.findByText('(você)')).closest('tr') as HTMLElement;
    const outra = screen.getByText('adm2', { selector: '.mono-data' }).closest('tr') as HTMLElement;

    expect(within(outra).getByTitle('Remover conta')).toBeTruthy();
    expect(within(outra).getByText('Ativa').closest('button')).toBeTruthy();
    expect(within(minha).queryByTitle('Remover conta')).toBeNull();
    expect(within(minha).getByText('Ativa').closest('button')).toBeNull();
  });
});

const semJsonNaTela = (texto: string) => {
  expect(document.body.textContent).not.toContain('{"');
  expect(dialogo.notify).toHaveBeenCalledWith(texto, 'error');
};

describe('CA18 TI-34 telas mostram a mensagem sem JSON', () => {
  it('SitesView ao remover unidade com dispositivo', async () => {
    servir((url, metodo) => {
      if (metodo === 'DELETE') return json(409, { error: 'a unidade ainda tem 1 dispositivo(s)' });
      if (url.includes('/api/sites')) return json(200, [{ id: 3, name: 'Filial Norte', code: 'norte' }]);
      if (url.includes('/api/metrics/live')) return json(200, { servers: [], containers: [], load_balancing: [] });
      return json(200, { hosts: [] });
    });
    const usuario = semEspera();
    renderizar(<SitesView />);

    await usuario.click(await screen.findByTitle('Remover Filial Norte'));

    await vi.waitFor(() => expect(dialogo.notify).toHaveBeenCalled());
    semJsonNaTela('a unidade ainda tem 1 dispositivo(s)');
  });

  it('UsersView ao criar conta com e-mail inválido', async () => {
    servir((_, metodo) => (metodo === 'POST' ? json(400, { error: 'e-mail inválido' }) : json(200, [])));
    const usuario = semEspera();
    renderizar(<UsersView />);

    await usuario.type(await screen.findByLabelText('Usuário'), 'bob');
    await usuario.type(screen.getByLabelText('Senha'), 'senha-de-teste-1234');
    await usuario.click(screen.getByRole('button', { name: 'Criar conta' }));

    await vi.waitFor(() => expect(dialogo.notify).toHaveBeenCalled());
    semJsonNaTela('e-mail inválido');
  });
});
