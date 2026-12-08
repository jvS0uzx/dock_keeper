import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from './api';
import { POLL } from './polling';
import { servirPainel } from '../test/e2';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CA10 TI-16 cliente aceita a unidade', () => {
  it('métricas ao vivo e domínios levam site_id só quando há unidade', async () => {
    const painel = servirPainel();

    await api.liveMetrics(undefined, 3);
    await api.domains(3);
    await api.liveMetrics();
    await api.domains();

    expect(painel.pedidos).toEqual([
      '/api/metrics/live?site_id=3',
      '/api/ssl/domains?site_id=3',
      '/api/metrics/live',
      '/api/ssl/domains',
    ]);
  });

  it('CA06 a Visão geral tem intervalo próprio em lib/polling', () => {
    expect((POLL as Record<string, number>).visaoGeral).toBe(15000);
  });
});
