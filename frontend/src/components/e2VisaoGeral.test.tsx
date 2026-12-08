import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

import VisaoGeralView from './VisaoGeralView';
import { renderNoPainel, servidor, servirPainel } from '../test/e2';
import { avancar, comRelogioFalso, semEspera } from '../test/usuario';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  window.history.replaceState({}, '', '/visao-geral');
});

const numero = async (nome: string) => (await screen.findByTestId(`numero-${nome}`)).textContent ?? '';

const LIMPO = {
  alertas: [],
  containers: [],
  dominios: [],
  servidores: [servidor(), servidor({ id: 'est-1', name: 'estacao', kind: 'agent', online: false })],
};

describe('CA06 TI-11 números da Visão geral', () => {
  it('mostra alertas por severidade, servidores sem coleta, containers e certificados', async () => {
    servirPainel();
    renderNoPainel(<VisaoGeralView />);

    expect(await numero('alertas-total')).toMatch(/(?<!\d)4(?!\d)/);
    expect(await numero('alertas-critical')).toMatch(/(?<!\d)2(?!\d)/);
    expect(await numero('alertas-high')).toMatch(/(?<!\d)1(?!\d)/);
    expect(await numero('alertas-info')).toMatch(/(?<!\d)1(?!\d)/);
    expect(screen.queryByTestId('numero-alertas-warning')).toBeNull();
    expect(await numero('servidores')).toMatch(/(?<!\d)1(?!\d)/);
    expect(await numero('containers')).toMatch(/(?<!\d)1(?!\d)/);
    expect(await numero('certificados')).toMatch(/(?<!\d)2(?!\d)/);
    expect(screen.queryByTestId('nada-fora-do-normal')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Visão geral' })).toBeTruthy();
  });

  it('pede só os alertas abertos', async () => {
    const painel = servirPainel();
    renderNoPainel(<VisaoGeralView />);
    await screen.findByTestId('numero-alertas-total');

    expect(painel.de('/api/alerts')).toContain('/api/alerts?status=open');
  });
});

describe('CA07 TI-12 cada número abre a tela correspondente', () => {
  it.each([
    ['alertas-critical', '/alertas?severidade=critical'],
    ['alertas-high', '/alertas?severidade=high'],
    ['alertas-total', '/alertas'],
    ['servidores', '/dashboard?filtro=sem-coleta'],
    ['containers', '/containers?filtro=parados-com-alerta'],
    ['certificados', '/ssl?filtro=vencem-em-30-dias'],
  ])('numero-%s abre %s', async (nome, destino) => {
    servirPainel();
    const usuario = semEspera();
    const { abrir } = renderNoPainel(<VisaoGeralView />);

    await usuario.click(await screen.findByTestId(`numero-${nome}`));

    expect(abrir).toHaveBeenCalledWith(destino);
  });
});

describe('CA08 TI-14 nada está errado', () => {
  it('diz isso em um bloco só, sem número, mesmo com estação desligada', async () => {
    servirPainel(LIMPO);
    renderNoPainel(<VisaoGeralView />);

    expect(await screen.findByTestId('nada-fora-do-normal')).toBeTruthy();
    expect(screen.queryAllByTestId(/^numero-/)).toHaveLength(0);
  });

  it.each([
    ['prontidão degradada', { prontidao: { status: 'degradado', degradado: ['x'] } }],
    ['prontidão sem resposta', { foraDoAr: ['prontidao' as const] }],
  ])('com %s a mensagem não aparece', async (_, extra) => {
    comRelogioFalso();
    const painel = servirPainel({ ...LIMPO, ...extra });
    renderNoPainel(<VisaoGeralView />);
    await avancar(100);

    expect(painel.de('/api/readyz').length).toBeGreaterThan(0);
    expect(screen.getByTestId('bloco-alertas')).toBeTruthy();
    expect(screen.queryByTestId('nada-fora-do-normal')).toBeNull();
    expect(screen.queryAllByTestId(/^numero-/).map((el) => el.dataset.testid)).toEqual(['numero-estacoes']);
  });
});

describe('CA09 TI-15 uma fonte fora do ar derruba só o bloco dela', () => {
  const BLOCOS = ['alertas', 'servidores', 'containers', 'certificados'];
  const NUMERO: Record<string, string> = { alertas: 'alertas-total', servidores: 'servidores', containers: 'containers', certificados: 'certificados' };

  it.each([
    ['alertas' as const, ['alertas', 'containers']],
    ['metricas' as const, ['servidores', 'containers']],
    ['dominios' as const, ['certificados']],
  ])('%s fora do ar', async (fonte, comErro) => {
    servirPainel({ foraDoAr: [fonte] });
    renderNoPainel(<VisaoGeralView />);

    for (const bloco of BLOCOS) {
      if (comErro.includes(bloco)) {
        const alvo = within(await screen.findByTestId(`bloco-${bloco}`));
        expect(await alvo.findByRole('alert')).toBeTruthy();
        expect(screen.queryByTestId(`numero-${NUMERO[bloco]}`)).toBeNull();
      } else {
        expect(await screen.findByTestId(`numero-${NUMERO[bloco]}`)).toBeTruthy();
        expect(within(screen.getByTestId(`bloco-${bloco}`)).queryByRole('alert')).toBeNull();
      }
    }
  });

  it('fonte que falha depois de ler bem mantém o número e mostra o erro', async () => {
    comRelogioFalso();
    const painel = servirPainel();
    renderNoPainel(<VisaoGeralView />);
    await avancar(100);
    expect(screen.getByTestId('numero-certificados').textContent).toMatch(/2/);

    painel.estado.foraDoAr = ['dominios'];
    await avancar(15000);

    const bloco = within(screen.getByTestId('bloco-certificados'));
    expect(bloco.getByRole('alert')).toBeTruthy();
    expect(bloco.getByTestId('numero-certificados').textContent).toMatch(/2/);
  });
});

describe('CA10 TI-16 números só da unidade escolhida', () => {
  const FONTES = ['/api/alerts', '/api/metrics/live', '/api/ssl/domains'];

  it('com unidade, as três leituras levam site_id e a tela cita o nome dela', async () => {
    const painel = servirPainel();
    renderNoPainel(<VisaoGeralView />, { unidade: 3 });
    await screen.findByTestId('numero-certificados');

    for (const fonte of FONTES) {
      expect(painel.de(fonte).length).toBeGreaterThan(0);
      expect(painel.de(fonte).every((p) => p.includes('site_id=3'))).toBe(true);
    }
    expect(screen.getByText(/Filial Norte/)).toBeTruthy();
  });

  it('sem unidade, nenhuma leva site_id', async () => {
    const painel = servirPainel();
    renderNoPainel(<VisaoGeralView />);
    await screen.findByTestId('numero-certificados');

    expect(painel.pedidos.filter((p) => p.includes('site_id'))).toEqual([]);
  });
});
