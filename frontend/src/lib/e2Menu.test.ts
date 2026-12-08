import { describe, expect, it } from 'vitest';

import { ABAS_COM_UNIDADE, ABAS_DE_ADMIN, ABA_INICIAL, MENU, abaMarcada, itemDaAba, menuVisivel, podeAbrir, type SecaoDoMenu } from './menu';
import { hasGlobalAdmin, type SiteAccess } from './session';

const ids = (accesses: SiteAccess[], menu?: SecaoDoMenu[]) =>
  menuVisivel(accesses, menu).flatMap((s) => s.itens.flatMap((i) => i.abas.map((a) => a.aba)));

const operadorDeUnidade: SiteAccess[] = [{ site_id: 3, role: 'operator' }];
const visualizadorGlobal: SiteAccess[] = [{ site_id: null, role: 'viewer' }];
const adminDeUnidade: SiteAccess[] = [{ site_id: 3, role: 'admin' }];
const adminGlobal: SiteAccess[] = [{ site_id: null, role: 'admin' }];

describe('CA01 TI-01 estrutura do menu', () => {
  it('tem as 4 seções na ordem, com os 17 itens da tabela', () => {
    expect(MENU.map((s) => [s.id, s.rotulo, s.itens.map((i) => i.rotulo)])).toEqual([
      ['operacao', 'Operação', ['Visão geral', 'Alertas', 'Unidades']],
      ['infraestrutura', 'Infraestrutura', ['Monitor', 'Servidores', 'Containers', 'Bancos de Dados', 'Nginx & Tráfego', 'SSL & Domínios']],
      ['investigacao', 'Investigação', ['Gráficos', 'Logs & Segurança']],
      ['administracao', 'Administração', ['Estações', 'Inventário de Rede', 'Planta Baixa', 'Usuários', 'Dispositivos', 'Auditoria']],
    ]);
  });

  it('as abas internas têm os rótulos e ids da tabela', () => {
    const comAbas = MENU.flatMap((s) => s.itens)
      .filter((i) => i.abas.length > 1)
      .map((i) => [i.id, i.abas.map((a) => [a.aba, a.rotulo])]);
    expect(comAbas).toEqual([
      ['alertas', [['alertas', 'Alertas'], ['alerts', 'Regras']]],
      ['graficos', [['dashboards', 'Painéis'], ['history', 'Histórico']]],
      ['logs-seguranca', [['logs', 'Busca de logs'], ['security', 'Portas e acessos']]],
    ]);
  });

  it('cada uma das 20 abas aparece exatamente uma vez', () => {
    const abas = MENU.flatMap((s) => s.itens.flatMap((i) => i.abas.map((a) => a.aba)));
    expect([...abas].sort()).toEqual(
      ['alertas', 'alerts', 'audit', 'bancos', 'containers', 'dashboard', 'dashboards', 'devices', 'floorplan', 'history', 'logs', 'network', 'nginx', 'security', 'servers', 'sites', 'ssl', 'stations', 'users', 'visao'].sort(),
    );
    expect(ABA_INICIAL).toBe('visao');
    expect(itemDaAba('history')?.id).toBe('graficos');
    expect(itemDaAba('nao-existe')).toBeNull();
  });

  it('CA04 o conjunto de abas com unidade é o da arquitetura', () => {
    expect([...ABAS_COM_UNIDADE].sort()).toEqual(
      ['alertas', 'bancos', 'containers', 'dashboard', 'devices', 'floorplan', 'logs', 'network', 'ssl', 'stations', 'visao'],
    );
  });
});

describe('CA02 TI-03 menu por permissão', () => {
  it.each([
    ['operador de unidade', operadorDeUnidade],
    ['visualizador global', visualizadorGlobal],
    ['admin de unidade', adminDeUnidade],
  ])('%s não vê as abas de administração', (_, accesses) => {
    expect(hasGlobalAdmin(accesses)).toBe(false);
    const visiveis = ids(accesses);
    for (const aba of ['servers', 'users', 'devices', 'audit']) {
      expect(visiveis).not.toContain(aba);
      expect(podeAbrir(aba, accesses)).toBe(false);
    }
    expect(visiveis).toHaveLength(16);
    expect(menuVisivel(accesses)).toHaveLength(4);
  });

  it('admin global vê tudo', () => {
    expect([...ABAS_DE_ADMIN].sort()).toEqual(['audit', 'devices', 'servers', 'users']);
    expect(ids(adminGlobal)).toHaveLength(20);
    expect(podeAbrir('users', adminGlobal)).toBe(true);
  });

  it('seção sem item não aparece', () => {
    const sintetico: SecaoDoMenu[] = [
      { id: 'operacao', rotulo: 'Operação', itens: [{ id: 'visao', rotulo: 'Visão geral', abas: [{ aba: 'visao', rotulo: 'Visão geral' }] }] },
      { id: 'administracao', rotulo: 'Administração', itens: [{ id: 'usuarios', rotulo: 'Usuários', abas: [{ aba: 'users', rotulo: 'Usuários' }] }] },
    ];
    expect(menuVisivel(visualizadorGlobal, sintetico).map((s) => s.id)).toEqual(['operacao']);
    expect(menuVisivel(adminGlobal, sintetico).map((s) => s.id)).toEqual(['operacao', 'administracao']);
  });
});

describe('CA03 aba marcada no detalhe', () => {
  it('unidade marca Unidades e máquina marca Estações', () => {
    expect(abaMarcada(null, { kind: 'site', id: 3 })).toBe('sites');
    expect(abaMarcada(null, { kind: 'machine', id: 'srv-a' })).toBe('stations');
    expect(abaMarcada('history', null)).toBe('history');
  });
});
