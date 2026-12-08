import { afterEach, describe, expect, it, vi } from 'vitest';

import * as apiLib from './api';
import * as format from './format';
import { arestasDaMalha, nosDaMalha, type UpstreamNode } from './upstream';

type ErroEsperado = Error & { status: number };

const resposta = (status: number, corpo: string) => new Response(corpo, { status });

const comFetch = (status: number, corpo: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => resposta(status, corpo)));

const falhaDe = async (promessa: Promise<unknown>) => {
  try {
    await promessa;
  } catch (err) {
    return err as ErroEsperado;
  }
  throw new Error('a chamada deveria ter falhado');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CA18 TI-33 erro da API chega como mensagem', () => {
  it.each([
    [409, '{"error":"msg"}', 'msg'],
    [502, '<html><body>Bad Gateway</body></html>', 'Falha na API (HTTP 502)'],
    [400, 'corpo curto e legível', 'corpo curto e legível'],
    [500, '{"outro":1}', 'Falha na API (HTTP 500)'],
    [500, 'x'.repeat(301), 'Falha na API (HTTP 500)'],
  ])('request com %i', async (status, corpo, mensagem) => {
    comFetch(status, corpo);

    const err = await falhaDe(apiLib.api.sites());

    expect(err.message).toBe(mensagem);
    expect(err.status).toBe(status);
    expect(err).toBeInstanceOf(apiLib.ErroDaApi);
    expect(apiLib.apiErrorMessage(err, 'reserva')).toBe(mensagem);
  });

  it('upload da planta com 413', async () => {
    comFetch(413, '{"error":"imagem grande demais"}');

    const err = await falhaDe(apiLib.api.uploadFloorPlan('p', new File(['a'], 'a.png')));

    expect(err.message).toBe('imagem grande demais');
    expect(err.status).toBe(413);
  });

  it('imagem da planta com 404', async () => {
    comFetch(404, '{"error":"planta não encontrada"}');

    const err = await falhaDe(apiLib.api.floorPlanImageUrl(1));

    expect(err.message).toBe('planta não encontrada');
    expect(err.status).toBe(404);
  });

  it('erro que não veio da API fica com o texto reserva', () => {
    expect(apiLib.apiErrorMessage(new Error('qualquer'), 'reserva')).toBe('reserva');
  });
});

describe('CA17 TI-32 malha sem servidor fora do balanceador', () => {
  const servidor = (id: string, ip: string, extra: Record<string, unknown> = {}) => ({
    id,
    name: id,
    host_ip: ip,
    addresses: [ip],
    ...extra,
  });
  const lb = servidor('lb', '203.0.113.1', { nginx_papel: 'principal', nginx_estado: 'candidato' });
  const s2 = servidor('s2', '203.0.113.2', { behind_lb: false });
  const s3 = servidor('s3', '203.0.113.3', { behind_lb: true });
  const s4 = servidor('s4', '203.0.113.4');
  const servidores = [lb, s2, s3, s4];
  const destinos = ['203.0.113.2:80', '203.0.113.3:80', '203.0.113.4:80', '198.51.100.9:80'];
  const upstreams: UpstreamNode[] = destinos.map((addr) => ({ addr, host: addr.split(':')[0], reqs: 5 }));

  it('não cria nó para quem está marcado fora', () => {
    const ids = nosDaMalha(servidores, upstreams).map((n) => n.id).sort();

    expect(ids).toEqual(['addr:198.51.100.9:80', 'srv:s3', 'srv:s4']);
  });

  it('não cria aresta para quem está marcado fora, na topologia nem no tráfego', () => {
    const topologia = destinos.slice(0, 2).map((destino) => ({
      server_id: 'lb',
      bloco: 'api',
      destino,
      observado_em: '2026-12-07T10:00:00Z',
    }));
    const stats = destinos.map((upstream_addr) => ({
      upstream_addr,
      server_name: 'app',
      status: '200',
      requests_count: 5,
      server_id: 'lb',
    })) as unknown as Parameters<typeof arestasDaMalha>[2];

    const alvos = arestasDaMalha(topologia, servidores, stats).map((a) => a.destino).sort();

    expect(alvos).toEqual(['198.51.100.9:80', '203.0.113.3:80', '203.0.113.4:80']);
  });

  it('nó e aresta tratam igual o balanceador reconhecido só pelo LB_IP', () => {
    const pelaVariavel = servidor('lb2', '203.0.113.5', { behind_lb: false });
    const todos = [...servidores, pelaVariavel];
    const destino = '203.0.113.5:80';
    const topologia = [{ server_id: 'lb', bloco: 'api', destino, observado_em: '2026-12-07T10:00:00Z' }];
    const stats = [
      { upstream_addr: destino, server_name: 'app', status: '200', requests_count: 5, server_id: 'lb' },
    ] as unknown as Parameters<typeof arestasDaMalha>[2];

    const nos = nosDaMalha(todos, [{ addr: destino, host: '203.0.113.5', reqs: 5 }], '203.0.113.5');
    const arestas = arestasDaMalha(topologia, todos, stats, '203.0.113.5');

    expect(nos.map((n) => n.id)).toContain('srv:lb2');
    expect(arestas.map((a) => a.destino)).toEqual([destino]);
  });
});

describe('CA19 TI-35 versão do rodapé', () => {
  const rotulo = (bruta: string) =>
    (format as unknown as { rotuloDaVersao: (b: string) => string }).rotuloDaVersao(bruta);

  it.each([
    ['1.4.0', 'v1.4.0'],
    ['v1.4.0', 'v1.4.0'],
    ['1.4.0-ts', 'v1.4.0-ts'],
    ['dev', 'dev'],
  ])('%s vira %s', (bruta, esperado) => {
    expect(rotulo(bruta)).toBe(esperado);
  });

  const versaoNoBuild = (versao: string) => {
    const processo = (
      globalThis as unknown as {
        process: {
          env: Record<string, string>;
          execPath: string;
          getBuiltinModule(id: 'node:child_process'): {
            execFileSync(bin: string, args: string[], opcoes: object): string;
          };
        };
      }
    ).process;
    const programa =
      "import('vite').then((v) => v.loadConfigFromFile({ command: 'build', mode: 'production' }, 'vite.config.ts'))" +
      '.then((r) => process.stdout.write(JSON.parse(r.config.define.__APP_VERSION__)))';
    return processo
      .getBuiltinModule('node:child_process')
      .execFileSync(processo.execPath, ['-e', programa], {
        env: { ...processo.env, VERSAO: versao },
        encoding: 'utf8',
      });
  };

  it('o build usa VERSAO quando definida', () => {
    expect(versaoNoBuild('9.9.9-e1')).toBe('9.9.9-e1');
  });

  it('sem VERSAO o build usa o package.json', () => {
    expect(versaoNoBuild('')).toBe('1.0.0');
  });

  it('o estágio de build do Dockerfile declara VERSAO antes do build', () => {
    const fs = (
      globalThis as unknown as {
        process: { getBuiltinModule(id: 'node:fs'): { readFileSync(c: string, e: 'utf8'): string }; cwd(): string };
      }
    ).process;
    const dockerfile = fs.getBuiltinModule('node:fs').readFileSync(`${fs.cwd()}/Dockerfile`, 'utf8');
    const estagio = dockerfile.split(/^FROM /m)[1];
    const antesDoBuild = estagio.split('RUN npm run build')[0];

    expect(estagio).toContain('RUN npm run build');
    expect(antesDoBuild).toMatch(/^ARG VERSAO/m);
    expect(antesDoBuild).toMatch(/^ENV VERSAO=\$\{?VERSAO\}?/m);
  });
});

describe('CA20 TI-36 rótulo do eixo de tempo', () => {
  const rotulo = (span: number) =>
    (format as unknown as { rotuloDeTempo: (s: number) => (ms: number) => string }).rotuloDeTempo(span);
  const dia = 24 * 60 * 60 * 1000;
  const instante = new Date(2026, 11, 7, 14, 30).getTime();

  it('7 dias mostra só a data', () => {
    expect(rotulo(7 * dia)(instante)).toBe('07/12');
  });

  it('1 hora mostra só a hora', () => {
    expect(rotulo(dia / 24)(instante)).toBe('14:30');
  });

  it('2 dias mostra data e hora', () => {
    expect(rotulo(2 * dia)(instante)).toMatch(/07\/12.*14:30/);
  });
});

describe('CA07 TI-14 cor própria para severidade alta', () => {
  it('index.css declara a cor e o selo', () => {
    const fs = (
      globalThis as unknown as {
        process: { getBuiltinModule(id: 'node:fs'): { readFileSync(c: string, e: 'utf8'): string }; cwd(): string };
      }
    ).process;
    const css = fs.getBuiltinModule('node:fs').readFileSync(`${fs.cwd()}/src/index.css`, 'utf8');

    expect(css).toMatch(/--color-high:\s*#fb923c/i);
    expect(css).toMatch(/\.badge-high\b/);
  });
});
