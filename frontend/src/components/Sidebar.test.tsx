import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { semEspera } from '../test/usuario';

import Sidebar from './Sidebar';
import { SessionContext, type SessionState } from './ui/session-context';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';
import type { Role, SiteAccess } from '../lib/session';

const api = vi.hoisted(() => ({ alertsSummary: vi.fn() }));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api,
}));

const escopoVazio: SiteScopeState = {
  siteId: 'all',
  numericSiteId: null,
  setSiteId: vi.fn(),
  sites: [{ id: 3, name: 'Filial Norte', code: 'norte' }] as SiteScopeState['sites'],
  siteName: (id) => (id === 3 ? 'Filial Norte' : ''),
  reloadSites: vi.fn(),
};

const renderComSessao = (
  role: Role,
  accesses: SiteAccess[],
  { abaAtiva = 'dashboard', escopo = {} as Partial<SiteScopeState>, abrirAba = vi.fn() } = {},
) => {
  const sessao: SessionState = {
    username: 'pessoa-de-teste',
    role,
    accesses,
    isToken: false,
    logout: vi.fn(),
  };

  return render(
    <SessionContext.Provider value={sessao}>
      <SiteScopeContext.Provider value={{ ...escopoVazio, ...escopo }}>
        <Sidebar abaAtiva={abaAtiva} abrirAba={abrirAba} />
      </SiteScopeContext.Provider>
    </SessionContext.Provider>,
  );
};

const itens = () => [...document.querySelectorAll('[data-item]')].map((el) => el.getAttribute('data-item'));
const secoes = () => [...document.querySelectorAll('[data-secao]')].map((el) => el.getAttribute('data-secao'));
const item = (id: string) => document.querySelector(`[data-item="${id}"]`) as HTMLElement;

const DE_ADMIN = ['servidores', 'usuarios', 'dispositivos', 'auditoria'];

beforeEach(() => {
  api.alertsSummary.mockReset().mockResolvedValue({ open: 0, acked: 0, falhou: 0 });
});

describe('CA01 TI-02 menu em seções', () => {
  it('admin global vê 4 seções com título e 17 itens, sem alternância de painel', () => {
    renderComSessao('admin', [{ site_id: null, role: 'admin' }]);

    expect(secoes()).toEqual(['operacao', 'infraestrutura', 'investigacao', 'administracao']);
    expect(itens()).toHaveLength(17);
    for (const titulo of ['Operação', 'Infraestrutura', 'Investigação', 'Administração']) {
      expect(screen.getByText(titulo)).toBeTruthy();
    }
    expect(item('monitor').textContent).toBe('Monitor');
    expect(item('auditoria').textContent).toBe('Auditoria');
    expect(screen.queryByText('Infra / Dev')).toBeNull();
    expect(screen.queryByText('Suporte TI')).toBeNull();
  });

  it('CA03 marca o item que contém a aba ativa', () => {
    renderComSessao('viewer', [{ site_id: null, role: 'viewer' }], { abaAtiva: 'history' });

    expect(item('graficos').getAttribute('aria-current')).toBe('page');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('o item abre a primeira aba dele', async () => {
    const abrirAba = vi.fn();
    renderComSessao('viewer', [{ site_id: null, role: 'viewer' }], { abrirAba });

    await semEspera().click(item('logs-seguranca'));

    expect(abrirAba).toHaveBeenCalledWith('logs');
  });
});

describe('CA02 TI-03 gate de papel', () => {
  it.each([
    ['admin de uma unidade', 'admin' as Role, [{ site_id: 7, role: 'admin' as Role }]],
    ['visualizador global', 'viewer' as Role, [{ site_id: null, role: 'viewer' as Role }]],
    ['operador global', 'operator' as Role, [{ site_id: null, role: 'operator' as Role }]],
    ['operador global com admin de unidade', 'viewer' as Role, [{ site_id: null, role: 'operator' as Role }, { site_id: 3, role: 'admin' as Role }]],
  ])('%s não vê os itens de administração', (_, role, accesses) => {
    renderComSessao(role, accesses);

    for (const id of DE_ADMIN) expect(item(id)).toBeNull();
    expect(itens()).toHaveLength(13);
    expect(secoes()).toHaveLength(4);
  });

  it('mostra o rótulo do papel em português ao lado do usuário', () => {
    renderComSessao('operator', [{ site_id: null, role: 'operator' }]);

    const rodape = screen.getByText('pessoa-de-teste').parentElement;
    expect(rodape?.textContent).toContain('Suporte TI');
    expect(rodape?.textContent).not.toContain('operator');
  });
});

describe('CA04 seletor de unidade e contador', () => {
  const viewer: SiteAccess[] = [{ site_id: null, role: 'viewer' }];

  it.each(['visao', 'alertas', 'dashboard', 'containers', 'ssl'])('aparece em %s', (abaAtiva) => {
    renderComSessao('viewer', viewer, { abaAtiva });
    expect(document.getElementById('sidebar-site')).toBeTruthy();
  });

  it.each(['history', 'sites', 'alerts', 'nginx'])('não aparece em %s', (abaAtiva) => {
    renderComSessao('viewer', viewer, { abaAtiva });
    expect(item('monitor')).toBeTruthy();
    expect(document.getElementById('sidebar-site')).toBeNull();
  });

  it('falha ao listar unidades aparece sob o seletor', () => {
    renderComSessao('viewer', viewer, { abaAtiva: 'alertas', escopo: { sitesError: 'unidades indisponíveis' } });

    expect(screen.getByRole('alert').textContent).toBe('unidades indisponíveis');
  });

  it('o contador usa a unidade escolhida mesmo em tela sem filtro, e diz qual é', async () => {
    api.alertsSummary.mockResolvedValue({ open: 2, acked: 0, falhou: 0 });
    renderComSessao('viewer', viewer, { abaAtiva: 'history', escopo: { siteId: '3', numericSiteId: null } });

    expect(await screen.findByTitle('2 alerta(s) em aberto em Filial Norte')).toBeTruthy();
    expect(api.alertsSummary).toHaveBeenCalledWith(3);
  });
});
