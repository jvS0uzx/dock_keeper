import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';

import App from '../App';
import AlertsView from './AlertsView';
import ContainersView from './ContainersView';
import ServersView from './ServersView';
import Sidebar from './Sidebar';
import SslView from './SslView';
import { saveSession } from '../lib/session';
import { ADMIN_GLOBAL, dominio, renderNoPainel, servirPainel } from '../test/e2';
import { semEspera } from '../test/usuario';
import { DialogContext } from './ui/dialog-context';
import { NavigationContext } from './ui/navigation-context';
import { SessionContext, type SessionState } from './ui/session-context';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

const chegar = (url: string) => window.history.replaceState({}, '', url);
const item = (id: string) => document.querySelector(`[data-item="${id}"]`) as HTMLElement;
const tela = (id: string) => document.querySelector(`[data-tela="${id}"]`) as HTMLElement | null;

const json = (corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status: 200, headers: { 'Content-Type': 'application/json' } });

const sessao: SessionState = {
  username: 'p',
  role: 'admin',
  accesses: ADMIN_GLOBAL,
  isToken: false,
  logout: vi.fn(),
};

const escopo = (unidade: number | null): SiteScopeState => ({
  siteId: unidade === null ? 'all' : String(unidade),
  numericSiteId: unidade,
  setSiteId: vi.fn(),
  sites: [{ id: 3, name: 'Filial Norte', code: 'norte' }] as SiteScopeState['sites'],
  siteName: (id) => (id === 3 ? 'Filial Norte' : '—'),
  reloadSites: vi.fn(),
});

const comProvedores = (unidade: number | null, conteudo: ReactElement) => (
  <SessionContext.Provider value={sessao}>
    <SiteScopeContext.Provider value={escopo(unidade)}>
      <NavigationContext.Provider value={{ openSite: vi.fn(), openMachine: vi.fn(), goBack: vi.fn(), abrir: vi.fn() }}>
        <DialogContext.Provider value={{ confirm: vi.fn(), prompt: vi.fn(), notify: vi.fn() }}>{conteudo}</DialogContext.Provider>
      </NavigationContext.Provider>
    </SiteScopeContext.Provider>
  </SessionContext.Provider>
);

const entrarComoAdmin = () =>
  saveSession({
    token: 'tok',
    user_id: 1,
    username: 'adm',
    role: 'admin',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    accesses: [{ site_id: null, role: 'admin' }],
  });

describe('SSL na troca de unidade', () => {
  it('a resposta atrasada da unidade anterior é abortada e não sobrescreve a lista', async () => {
    let atrasado: { signal: AbortSignal | null | undefined; responder: () => void } | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((entrada: RequestInfo | URL, init?: RequestInit) => {
        const { pathname, search } = new URL(String(entrada), 'http://painel.teste');
        if (pathname === '/api/ssl/domains' && search === '?site_id=3') {
          return new Promise<Response>((resolver) => {
            atrasado = {
              signal: init?.signal,
              responder: () => resolver(json([dominio({ id: 7, domain: 'velho.lab' })])),
            };
          });
        }
        if (pathname === '/api/ssl/domains') return Promise.resolve(json([dominio({ id: 9, domain: 'novo.lab' })]));
        return Promise.resolve(json([]));
      }),
    );
    chegar('/ssl');
    const { rerender } = render(comProvedores(3, <SslView />));
    await vi.waitFor(() => expect(atrasado).not.toBeNull());

    rerender(comProvedores(null, <SslView />));
    await screen.findByText('novo.lab');
    await act(async () => {
      atrasado?.responder();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(atrasado!.signal?.aborted).toBe(true);
    expect(screen.queryByText('velho.lab')).toBeNull();
    expect(screen.getByText('novo.lab')).toBeTruthy();
    expect(screen.queryByText(/Falha ao listar os domínios/)).toBeNull();
  });
});

describe('Alertas: trocar a severidade no seletor tira o filtro de chegada da URL', () => {
  it('na tela sozinha', async () => {
    servirPainel();
    chegar('/alertas?severidade=critical');
    renderNoPainel(<AlertsView />);
    await screen.findByText('alerta 1');

    await semEspera().click(document.getElementById('alerta-severidade') as HTMLElement);
    await semEspera().click(await screen.findByRole('option', { name: 'Alta' }));

    expect(window.location.pathname).toBe('/alertas');
    expect(window.location.search).toBe('');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('alerta 3')]);
  });

  it('dentro do painel, a tela não é remontada e continua em Alta', async () => {
    servirPainel();
    entrarComoAdmin();
    chegar('/alertas?severidade=critical');
    render(<App />);
    await screen.findByText('alerta 1');
    const antes = tela('alertas');

    await semEspera().click(document.getElementById('alerta-severidade') as HTMLElement);
    await semEspera().click(await screen.findByRole('option', { name: 'Alta' }));

    expect(window.location.search).toBe('');
    expect(tela('alertas')).toBe(antes);
    expect(document.getElementById('alerta-severidade')?.textContent).toContain('Alta');
  });
});

describe('desvio do Sênior: clicar em Alertas no menu limpa o filtro', () => {
  it('em /alertas?severidade=critical volta a Todas, com 4 alertas, e a URL fica sem busca', async () => {
    servirPainel();
    entrarComoAdmin();
    chegar('/alertas?severidade=critical');
    render(<App />);
    await screen.findByText('alerta 1');
    expect(within(tela('alertas') as HTMLElement).getAllByRole('listitem')).toHaveLength(2);

    await semEspera().click(item('alertas'));

    await vi.waitFor(() => expect(within(tela('alertas') as HTMLElement).getAllByRole('listitem')).toHaveLength(4));
    expect(window.location.pathname).toBe('/alertas');
    expect(window.location.search).toBe('');
    expect(document.getElementById('alerta-severidade')?.textContent).toContain('Todas');
  });
});

describe('Mostrar todos passa pelo roteador', () => {
  const nomes = () => screen.queryAllByTestId('container-nome').map((el) => el.textContent);

  it('depois de Mostrar todos, clicar em Containers no menu não remonta a tela', async () => {
    servirPainel();
    entrarComoAdmin();
    chegar('/containers?filtro=parados-com-alerta');
    render(<App />);
    await vi.waitFor(() => expect(nomes()).toEqual(['web']));
    const antes = tela('containers');

    await semEspera().click(screen.getByRole('button', { name: 'Mostrar todos' }));
    await vi.waitFor(() => expect(nomes()).toHaveLength(3));
    expect(window.location.search).toBe('');

    await semEspera().click(item('containers'));

    expect(window.location.pathname).toBe('/containers');
    expect(tela('containers')).toBe(antes);
    expect(antes?.isConnected).toBe(true);
    expect(nomes()).toHaveLength(3);
  });
});

describe('Containers: o cabeçalho conta o que a tabela mostra', () => {
  const cabecalho = () => screen.getByText(/Projetos e containers/).textContent;

  it('filtrado mostra 1, e Mostrar todos volta a 3', async () => {
    servirPainel();
    chegar('/containers?filtro=parados-com-alerta');
    renderNoPainel(<ContainersView />);
    await vi.waitFor(() => expect(screen.queryAllByTestId('container-nome')).toHaveLength(1));

    expect(cabecalho()).toBe('Projetos e containers · 1');

    await semEspera().click(screen.getByRole('button', { name: 'Mostrar todos' }));

    expect(cabecalho()).toBe('Projetos e containers · 3');
  });
});

describe('menu: o item marcado entra na área visível', () => {
  it('ao abrir direto e ao trocar de tela, rola até o item marcado', async () => {
    servirPainel();
    const rolar = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { rerender } = render(comProvedores(null, <Sidebar abaAtiva="audit" abrirAba={vi.fn()} />));

    expect(rolar.mock.contexts).toContain(item('auditoria'));
    expect(rolar).toHaveBeenLastCalledWith({ block: 'nearest' });

    rerender(comProvedores(null, <Sidebar abaAtiva="users" abrirAba={vi.fn()} />));

    expect(rolar.mock.contexts.at(-1)).toBe(item('usuarios'));
  });
});

describe('Servidores: a coluna fixa Nome', () => {
  it('tem divisória e acompanha o realce da linha', async () => {
    const registro = (id: string, name: string) => ({ id, name, host_ip: '203.0.113.10', user: 'root' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (entrada: RequestInfo | URL) => {
        const { pathname } = new URL(String(entrada), 'http://painel.teste');
        return json(pathname === '/api/servers' ? [registro('srv-a', 'alfa')] : { servers: [], containers: [], load_balancing: [] });
      }),
    );
    renderNoPainel(<ServersView />);
    await screen.findByText('alfa');

    const cabecalho = screen.getAllByRole('columnheader')[0];
    const celula = screen.getByTestId('servidor-nome');
    for (const fixa of [cabecalho, celula]) {
      expect(fixa.className.split(' ').some((c) => c.startsWith('shadow-'))).toBe(true);
    }
    expect((celula.parentElement as HTMLElement).className.split(' ')).toContain('group');
    expect(celula.className.split(' ')).toContain('group-hover:bg-ink-850');
  });
});
