import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  CAMINHOS,
  CAMINHO_LOGIN,
  abaDoCaminho,
  caminhoComFiltro,
  caminhoDaAba,
  caminhoDoDetalhe,
  detalheDoCaminho,
  filtroDaURL,
  normalizarCaminho,
  tirarFiltroDaURL,
  useRota,
} from './rotas';

const ANTIGOS: [string, string][] = [
  ['dashboard', '/dashboard'],
  ['history', '/historico'],
  ['dashboards', '/paineis'],
  ['containers', '/containers'],
  ['bancos', '/bancos'],
  ['nginx', '/nginx'],
  ['ssl', '/ssl'],
  ['security', '/seguranca'],
  ['logs', '/logs'],
  ['alertas', '/alertas'],
  ['alerts', '/regras'],
  ['servers', '/servidores'],
  ['users', '/usuarios'],
  ['audit', '/auditoria'],
  ['stations', '/estacoes'],
  ['network', '/inventario'],
  ['floorplan', '/planta'],
  ['sites', '/unidades'],
  ['devices', '/dispositivos'],
];

describe('mapa de caminhos', () => {
  it.each(ANTIGOS)('CA03 TI-04 %s continua em %s', (aba, caminho) => {
    expect(abaDoCaminho(caminho)).toBe(aba);
    expect(caminhoDaAba(aba)).toBe(caminho);
  });

  it('CA06 a Visão geral tem caminho próprio, sem repetir nenhum', () => {
    expect(CAMINHOS.visao).toBe('/visao-geral');
    expect(abaDoCaminho('/visao-geral')).toBe('visao');
    const caminhos = Object.values(CAMINHOS);
    expect(caminhos).toHaveLength(20);
    expect(new Set(caminhos).size).toBe(caminhos.length);
  });

  it('CA03 aba desconhecida leva à Visão geral', () => {
    expect(caminhoDaAba('nao-existe')).toBe('/visao-geral');
  });

  it('ignora barra final e caminho desconhecido', () => {
    expect(abaDoCaminho('/servidores/')).toBe('servers');
    expect(abaDoCaminho('/nao-existe')).toBeNull();
    expect(abaDoCaminho(CAMINHO_LOGIN)).toBeNull();
    expect(normalizarCaminho('/planta/')).toBe('/planta');
    expect(normalizarCaminho('/')).toBe('/');
  });
});

describe('detalhe na URL', () => {
  it('lê unidade e máquina do caminho', () => {
    expect(detalheDoCaminho('/unidades/7')).toEqual({ kind: 'site', id: 7 });
    expect(detalheDoCaminho('/maquinas/srv-1')).toEqual({ kind: 'machine', id: 'srv-1' });
  });

  it('a lista de unidades não é detalhe', () => {
    expect(detalheDoCaminho('/unidades')).toBeNull();
    expect(detalheDoCaminho('/unidades/abc')).toBeNull();
  });

  it('escreve o caminho do detalhe', () => {
    expect(caminhoDoDetalhe({ kind: 'site', id: 7 })).toBe('/unidades/7');
    expect(caminhoDoDetalhe({ kind: 'machine', id: 'srv-1' })).toBe('/maquinas/srv-1');
  });
});

describe('CA07 TI-06 filtro de chegada na URL', () => {
  beforeEach(() => window.history.replaceState({}, '', '/visao-geral'));

  it('monta o caminho com o filtro', () => {
    expect(caminhoComFiltro('alertas', { severidade: 'critical' })).toBe('/alertas?severidade=critical');
  });

  it('navegar grava a busca, o estado fica só com o caminho, e voltar e avançar funcionam', async () => {
    const { result } = renderHook(() => useRota());

    act(() => result.current.navegar('/alertas?severidade=high'));
    expect(window.location.pathname).toBe('/alertas');
    expect(window.location.search).toBe('?severidade=high');
    expect(result.current.caminho).toBe('/alertas');
    expect(filtroDaURL('severidade')).toBe('high');
    expect(filtroDaURL('filtro')).toBeNull();

    act(() => window.history.back());
    await waitFor(() => expect(result.current.caminho).toBe('/visao-geral'));
    act(() => window.history.forward());
    await waitFor(() => expect(result.current.caminho).toBe('/alertas'));
    expect(window.location.search).toBe('?severidade=high');
  });

  it('mesmo caminho com a mesma busca não empilha, e tirar o filtro substitui', () => {
    const { result } = renderHook(() => useRota());
    act(() => result.current.navegar('/containers?filtro=parados-com-alerta'));
    const empilhar = vi.spyOn(window.history, 'pushState');

    act(() => result.current.navegar('/containers?filtro=parados-com-alerta'));
    tirarFiltroDaURL();

    expect(empilhar).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/containers');
    expect(window.location.search).toBe('');
  });
});
