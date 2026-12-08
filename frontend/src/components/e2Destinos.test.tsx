import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

import AlertsView from './AlertsView';
import ContainersView from './ContainersView';
import Dashboard from './Dashboard';
import SslView from './SslView';
import { renderNoPainel, servirPainel } from '../test/e2';
import { semEspera } from '../test/usuario';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

const chegar = (url: string) => window.history.replaceState({}, '', url);

const contagemDaEtiqueta = (n: number) =>
  expect(screen.getByTestId('filtro-de-chegada').textContent).toMatch(new RegExp(`(?<!\\d)${n}(?!\\d)`));

const mostrarTodos = () => semEspera().click(screen.getByRole('button', { name: 'Mostrar todos' }));

describe('CA07 TI-13 Alertas abre na severidade clicada', () => {
  it('em Abertos e Crítica, com 2 linhas', async () => {
    servirPainel();
    chegar('/alertas?severidade=critical');
    renderNoPainel(<AlertsView />);

    await screen.findByText('alerta 1');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(document.getElementById('alerta-severidade')?.textContent).toContain('Crítica');
    expect(document.getElementById('alerta-estado')?.textContent).toContain('Abertos');
  });

  it('valor desconhecido abre em Todas', async () => {
    servirPainel();
    chegar('/alertas?severidade=x');
    renderNoPainel(<AlertsView />);

    await screen.findByText('alerta 1');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(document.getElementById('alerta-severidade')?.textContent).toContain('Todas');
  });
});

describe('CA07 TI-13 Monitor abre filtrado nos servidores sem coleta', () => {
  const offline = () =>
    screen.getByTestId('monitor-servidores-sem-coleta').querySelector('.stat-value')?.textContent;

  it('conta 1, sem a estação, antes e depois de Mostrar todos', async () => {
    servirPainel();
    chegar('/dashboard?filtro=sem-coleta');
    renderNoPainel(<Dashboard />);

    expect(await screen.findByTestId('filtro-de-chegada')).toBeTruthy();
    await vi.waitFor(() => expect(offline()).toBe('1'));
    contagemDaEtiqueta(1);

    await mostrarTodos();

    expect(screen.queryByTestId('filtro-de-chegada')).toBeNull();
    expect(offline()).toBe('1');
    expect(window.location.search).toBe('');
  });

  it('CA10 pede as métricas só da unidade', async () => {
    const painel = servirPainel();
    chegar('/dashboard');
    renderNoPainel(<Dashboard />, { unidade: 3 });

    await vi.waitFor(() => expect(painel.de('/api/metrics/live').length).toBeGreaterThan(0));
    expect(painel.de('/api/metrics/live').every((p) => p.includes('site_id=3'))).toBe(true);
  });
});

describe('CA07 TI-13 Containers abre nos parados com alerta', () => {
  const nomes = () => screen.queryAllByTestId('container-nome').map((el) => el.textContent);

  it('mostra 1 linha mesmo com Ocultar parados ligado', async () => {
    localStorage.setItem('dockkeeper.containers', JSON.stringify({ hideStopped: true }));
    servirPainel();
    chegar('/containers?filtro=parados-com-alerta');
    renderNoPainel(<ContainersView />);

    await vi.waitFor(() => expect(nomes()).toEqual(['web']));
    contagemDaEtiqueta(1);
  });

  it('Mostrar todos volta a 3 linhas e limpa a busca', async () => {
    servirPainel();
    chegar('/containers?filtro=parados-com-alerta');
    renderNoPainel(<ContainersView />);
    await vi.waitFor(() => expect(nomes()).toEqual(['web']));

    await mostrarTodos();

    expect(nomes()).toHaveLength(3);
    expect(screen.queryByTestId('filtro-de-chegada')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('CA10 com unidade, métricas e alertas abertos levam site_id', async () => {
    const painel = servirPainel();
    chegar('/containers?filtro=parados-com-alerta');
    renderNoPainel(<ContainersView />, { unidade: 3 });

    await vi.waitFor(() => expect(nomes()).toEqual(['web']));
    expect(painel.de('/api/metrics/live').every((p) => p.includes('site_id=3'))).toBe(true);
    expect(painel.de('/api/alerts').length).toBeGreaterThan(0);
    expect(painel.de('/api/alerts').every((p) => p.includes('status=open') && p.includes('site_id=3'))).toBe(true);
  });
});

describe('CA07 TI-13 SSL abre nos que vencem em 30 dias', () => {
  const linhas = () => within(screen.getByRole('table')).queryAllByText(/\.lab$/).map((el) => el.textContent);

  it('mostra 2 linhas, etiqueta com 2, e Mostrar todos volta a 5', async () => {
    servirPainel();
    chegar('/ssl?filtro=vencem-em-30-dias');
    renderNoPainel(<SslView />);

    await screen.findByText('perto.lab');
    expect(linhas().sort()).toEqual(['perto.lab', 'vence.lab']);
    contagemDaEtiqueta(2);

    await mostrarTodos();

    expect(linhas()).toHaveLength(5);
    expect(screen.queryByTestId('filtro-de-chegada')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('CA10 com unidade, os domínios levam site_id', async () => {
    const painel = servirPainel();
    chegar('/ssl');
    renderNoPainel(<SslView />, { unidade: 3 });

    await screen.findByText('perto.lab');
    expect(painel.de('/api/ssl/domains').every((p) => p.includes('site_id=3'))).toBe(true);
  });
});
