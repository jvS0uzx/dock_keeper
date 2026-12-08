import { afterEach, describe, expect, it, vi } from 'vitest';

import dockerfile from '../../Dockerfile?raw';
import configPublico from '../../public/config.json?raw';

const configServidoPelaImagem = (): string => {
  const gravado = dockerfile.match(/printf '(.*?)(?:\\n)?' > \S*config\.json/);
  return gravado ? gravado[1] : configPublico;
};

describe('configuração da imagem do painel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('não duplica o prefixo /api nas chamadas', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.resetModules();
    vi.stubGlobal('fetch', async () => new Response(configServidoPelaImagem()));

    const { apiBase, loadRuntimeConfig } = await import('../config');
    await loadRuntimeConfig();

    expect(`${apiBase()}/api/auth/login`).toBe('/api/auth/login');
  });
});
