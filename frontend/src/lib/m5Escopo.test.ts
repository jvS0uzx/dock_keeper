import { describe, expect, it } from 'vitest';
import { unidadeDaTela } from './menu';

const COM = ['visao', 'alertas', 'dashboard', 'containers', 'bancos', 'ssl', 'logs', 'stations', 'network', 'floorplan', 'devices'];
const SEM = ['alerts', 'sites', 'servers', 'nginx', 'dashboards', 'history', 'security', 'users', 'audit'];

describe('CA04 TI-07 filtro de unidade só vale onde o seletor aparece', () => {
  it.each(COM)('%s filtra pela unidade escolhida', (aba) => {
    expect(unidadeDaTela(aba, '3')).toBe(3);
    expect(unidadeDaTela(aba, 'all')).toBeNull();
  });

  it.each(SEM)('%s não filtra às escondidas', (aba) => {
    expect(unidadeDaTela(aba, '3')).toBeNull();
    expect(unidadeDaTela(aba, 'all')).toBeNull();
  });

  it('sem aba (detalhe) não filtra', () => {
    expect(unidadeDaTela(null, '3')).toBeNull();
  });
});
