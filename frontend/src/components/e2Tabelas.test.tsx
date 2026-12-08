import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

import ContainersView from './ContainersView';
import ServersView from './ServersView';
import { container, renderNoPainel, servidor, servirPainel } from '../test/e2';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CA11 TI-17 containers de mesmo nome mostram o servidor', () => {
  it('duas linhas web, uma em cada servidor, na coluna depois de Nome', async () => {
    servirPainel({
      servidores: [servidor({ id: 'srv-a', name: 'alfa' }), servidor({ id: 'srv-b', name: 'beta' })],
      containers: [
        container({ server_id: 'srv-a', docker_id: '1' }),
        container({ server_id: 'srv-b', docker_id: '2' }),
        container({ server_id: 'srv-sem-nome', docker_id: '3', name: 'solto' }),
      ],
    });
    renderNoPainel(<ContainersView />);

    await screen.findByText('solto');
    const servidores = screen
      .getAllByTestId('container-nome')
      .map((nome) => {
        const linha = within(nome.closest('tr') as HTMLElement);
        return `${nome.textContent}@${linha.getByTestId('container-servidor').textContent}`;
      })
      .sort();
    expect(servidores).toEqual(['solto@srv-sem-nome', 'web@alfa', 'web@beta']);

    const colunas = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(colunas.indexOf('Servidor')).toBe(colunas.indexOf('Nome') + 1);
  });
});

describe('CA13 TI-19 o nome do servidor fica fixo na rolagem lateral', () => {
  it('Nome é a 1ª coluna, fixa e opaca, e Status a 2ª', async () => {
    const registro = (id: string, name: string) => ({ id, name, host_ip: '203.0.113.10', user: 'root' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (entrada: RequestInfo | URL) => {
        const { pathname } = new URL(String(entrada), 'http://painel.teste');
        const corpo = pathname === '/api/servers'
          ? [registro('srv-a', 'alfa'), registro('srv-b', 'beta')]
          : { servers: [], containers: [], load_balancing: [] };
        return new Response(JSON.stringify(corpo), { status: 200 });
      }),
    );
    renderNoPainel(<ServersView />);

    await screen.findByText('alfa');
    const colunas = screen.getAllByRole('columnheader');
    expect(colunas.slice(0, 2).map((th) => th.textContent)).toEqual(['Nome', 'Status']);

    const celulas = screen.getAllByTestId('servidor-nome');
    expect(celulas.map((c) => c.textContent)).toEqual(['alfa', 'beta']);
    expect(celulas.map((c) => (c as HTMLTableCellElement).cellIndex)).toEqual([0, 0]);
    for (const fixa of [colunas[0], ...celulas]) {
      expect(fixa.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'left-0', 'bg-ink-900']));
    }
  });
});
