import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import App from '../App';
import { saveSession } from '../lib/session';
import { servirPainel } from '../test/e2';
import { semEspera } from '../test/usuario';

vi.mock('./DashboardsView', () => ({ default: () => <div>tela de paineis</div> }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const item = (id: string) => document.querySelector(`[data-item="${id}"]`) as HTMLElement;
const seletor = () => document.getElementById('sidebar-site');

describe('CA04 TI-08 a escolha da unidade se mantém ao trocar de tela', () => {
  it('Alertas, Containers, Histórico e Bancos', async () => {
    const painel = servirPainel();
    saveSession({
      token: 'tok',
      user_id: 1,
      username: 'adm',
      role: 'admin',
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      accesses: [{ site_id: null, role: 'admin' }],
    });
    window.history.replaceState({}, '', '/alertas');
    const usuario = semEspera();
    render(<App />);

    await vi.waitFor(() => expect(seletor()).toBeTruthy());
    await usuario.click(seletor() as HTMLElement);
    await usuario.click(await screen.findByRole('option', { name: 'Filial Norte' }));

    await usuario.click(item('containers'));
    await vi.waitFor(() => expect(painel.pedidos).toContain('/api/metrics/live?site_id=3'));
    expect(seletor()?.textContent).toContain('Filial Norte');

    const antes = painel.pedidos.length;
    await usuario.click(item('graficos'));
    await usuario.click(await screen.findByRole('tab', { name: 'Histórico' }));
    await vi.waitFor(() => expect(window.location.pathname).toBe('/historico'));
    await vi.waitFor(() => expect(painel.pedidos.slice(antes)).toContain('/api/metrics/live'));
    expect(seletor()).toBeNull();
    expect(
      painel.pedidos.slice(antes).filter((p) => p.includes('site_id') && !p.startsWith('/api/alerts/summary')),
    ).toEqual([]);

    await usuario.click(item('bancos'));
    await vi.waitFor(() => expect(painel.pedidos).toContain('/api/bancos?site_id=3'));
    expect(seletor()?.textContent).toContain('Filial Norte');
  });
});
