import { hasGlobalAdmin, type SiteAccess } from './session';
import type { Detalhe } from './rotas';

export type IdDaSecao = 'operacao' | 'infraestrutura' | 'investigacao' | 'administracao';

export interface AbaDoMenu {
  aba: string;
  rotulo: string;
}

export interface ItemDoMenu {
  id: string;
  rotulo: string;
  abas: AbaDoMenu[];
}

export interface SecaoDoMenu {
  id: IdDaSecao;
  rotulo: string;
  itens: ItemDoMenu[];
}

const itemSimples = (id: string, rotulo: string, aba: string): ItemDoMenu => ({
  id,
  rotulo,
  abas: [{ aba, rotulo }],
});

export const MENU: SecaoDoMenu[] = [
  {
    id: 'operacao',
    rotulo: 'Operação',
    itens: [
      itemSimples('visao', 'Visão geral', 'visao'),
      {
        id: 'alertas',
        rotulo: 'Alertas',
        abas: [
          { aba: 'alertas', rotulo: 'Alertas' },
          { aba: 'alerts', rotulo: 'Regras' },
        ],
      },
      itemSimples('unidades', 'Unidades', 'sites'),
    ],
  },
  {
    id: 'infraestrutura',
    rotulo: 'Infraestrutura',
    itens: [
      itemSimples('monitor', 'Monitor', 'dashboard'),
      itemSimples('servidores', 'Servidores', 'servers'),
      itemSimples('containers', 'Containers', 'containers'),
      itemSimples('bancos', 'Bancos de Dados', 'bancos'),
      itemSimples('nginx', 'Nginx & Tráfego', 'nginx'),
      itemSimples('ssl', 'SSL & Domínios', 'ssl'),
    ],
  },
  {
    id: 'investigacao',
    rotulo: 'Investigação',
    itens: [
      {
        id: 'graficos',
        rotulo: 'Gráficos',
        abas: [
          { aba: 'dashboards', rotulo: 'Painéis' },
          { aba: 'history', rotulo: 'Histórico' },
        ],
      },
      {
        id: 'logs-seguranca',
        rotulo: 'Logs & Segurança',
        abas: [
          { aba: 'logs', rotulo: 'Busca de logs' },
          { aba: 'security', rotulo: 'Portas e acessos' },
        ],
      },
    ],
  },
  {
    id: 'administracao',
    rotulo: 'Administração',
    itens: [
      itemSimples('estacoes', 'Estações', 'stations'),
      itemSimples('inventario', 'Inventário de Rede', 'network'),
      itemSimples('planta', 'Planta Baixa', 'floorplan'),
      itemSimples('usuarios', 'Usuários', 'users'),
      itemSimples('dispositivos', 'Dispositivos', 'devices'),
      itemSimples('auditoria', 'Auditoria', 'audit'),
    ],
  },
];

export const ABA_INICIAL = 'visao';

export const ABAS_DE_ADMIN: ReadonlySet<string> = new Set(['servers', 'users', 'audit', 'devices']);

export const ABAS_COM_UNIDADE: ReadonlySet<string> = new Set([
  'visao',
  'alertas',
  'dashboard',
  'containers',
  'bancos',
  'ssl',
  'logs',
  'stations',
  'network',
  'floorplan',
  'devices',
]);

const TODAS_AS_UNIDADES = 'all';

export const podeAbrir = (aba: string, accesses: SiteAccess[]): boolean =>
  !ABAS_DE_ADMIN.has(aba) || hasGlobalAdmin(accesses);

export const menuVisivel = (accesses: SiteAccess[], menu: SecaoDoMenu[] = MENU): SecaoDoMenu[] =>
  menu
    .map((secao) => ({
      ...secao,
      itens: secao.itens
        .map((item) => ({ ...item, abas: item.abas.filter((a) => podeAbrir(a.aba, accesses)) }))
        .filter((item) => item.abas.length > 0),
    }))
    .filter((secao) => secao.itens.length > 0);

const ITEM_POR_ABA = new Map<string, ItemDoMenu>(
  MENU.flatMap((secao) => secao.itens.flatMap((item) => item.abas.map((a) => [a.aba, item] as const))),
);

export const itemDaAba = (aba: string): ItemDoMenu | null => ITEM_POR_ABA.get(aba) ?? null;

export const abaMarcada = (aba: string | null, detalhe: Detalhe | null): string | null => {
  if (detalhe?.kind === 'site') return 'sites';
  if (detalhe?.kind === 'machine') return 'stations';
  return aba;
};

const CHAVE_DAS_FECHADAS = 'dockkeeper.menu.fechadas';

export const carregarSecoesFechadas = (): IdDaSecao[] => {
  try {
    const salvo: unknown = JSON.parse(localStorage.getItem(CHAVE_DAS_FECHADAS) ?? '[]');
    return Array.isArray(salvo) ? MENU.map((s) => s.id).filter((id) => salvo.includes(id)) : [];
  } catch {
    return [];
  }
};

export const salvarSecoesFechadas = (fechadas: IdDaSecao[]): void => {
  try {
    localStorage.setItem(CHAVE_DAS_FECHADAS, JSON.stringify(fechadas));
  } catch {
    return;
  }
};

export const unidadeDaTela = (aba: string | null, siteId: string): number | null =>
  aba !== null && ABAS_COM_UNIDADE.has(aba) && siteId !== TODAS_AS_UNIDADES ? Number(siteId) : null;
