import { describe, expect, it } from 'vitest';

const fontes = import.meta.glob(['../App.tsx', './*.tsx', '!./*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const app = fontes['../App.tsx'];

const arquivoDe = Object.fromEntries(
  [...app.matchAll(/(?:const (\w+) = lazy\(\(\) => import\('\.\/components\/(\w+)'\)\)|import (\w+) from '\.\/components\/(\w+)')/g)].map(
    (m) => [m[1] ?? m[3], `./${m[2] ?? m[4]}.tsx`],
  ),
);

const telas = [...(app.match(/const VIEWS[^{]*\{([\s\S]*?)\n\};/)?.[1] ?? '').matchAll(/(\w+): (\w+),/g)].map(
  (m) => ({ aba: m[1], arquivo: arquivoDe[m[2]] }),
);

describe('CA04 TI-09 quem lê a unidade é quem mostra o seletor', () => {
  it('as telas que leem numericSiteId são exatamente as abas com unidade', () => {
    expect(telas.length).toBeGreaterThanOrEqual(19);
    const leem = telas.filter((t) => fontes[t.arquivo]?.includes('numericSiteId')).map((t) => t.aba);

    expect(leem.sort()).toEqual(
      ['alertas', 'bancos', 'containers', 'dashboard', 'devices', 'floorplan', 'logs', 'network', 'ssl', 'stations', 'visao'],
    );
  });
});
