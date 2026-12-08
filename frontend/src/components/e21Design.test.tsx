import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import Dashboard from './Dashboard';
import EsquemaDiagrama from './EsquemaDiagrama';
import Sidebar from './Sidebar';
import SslView from './SslView';
import VisaoGeralView from './VisaoGeralView';
import { SessionContext, type SessionState } from './ui/session-context';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';
import { calcularLayout, type EsquemaDaBase } from '../lib/erd';
import { renderNoPainel, servidor, servirPainel } from '../test/e2';
import { semEspera } from '../test/usuario';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

const nomeDe = (n: number) => `tabela_${String(n).padStart(2, '0')}`;

const esquema: EsquemaDaBase = {
  instancia_id: 1,
  base: 'loja',
  motor: 'postgres',
  coletado_em: '2026-12-08T12:00:00Z',
  suporta_diagrama: true,
  schemas: ['public'],
  tabelas: Array.from({ length: 40 }, (_, i) => ({
    schema: 'public',
    nome: nomeDe(i + 1),
    linhas_estimadas: 1,
    tamanho_bytes: 8192,
    colunas_chave: ['id'],
    colunas: [{ nome: 'id', tipo: 'bigint', nulo: false, chave_primaria: true }],
  })),
  relacoes: Array.from({ length: 39 }, (_, i) => ({
    nome: `fk_${i + 2}`,
    de_schema: 'public',
    de_tabela: nomeDe(i + 2),
    de_colunas: ['pai_id'],
    para_schema: 'public',
    para_tabela: nomeDe(Math.floor((i + 2) / 2)),
    para_colunas: ['id'],
    ao_apagar: 'CASCADE',
  })),
  truncado: false,
  total_tabelas: 40,
};

const AREA = { largura: 900, altura: 430 };

describe('CA01 diagrama legível ao abrir e Ver tudo', () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(AREA.largura);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(AREA.altura);
  });

  const vista = () => {
    const [x, y, largura, altura] = (screen.getByTestId('tela-do-diagrama').getAttribute('viewBox') ?? '')
      .split(' ')
      .map(Number);
    return { x, y, largura, altura };
  };

  const menorTexto = () => {
    const { largura } = vista();
    const tamanhos = screen
      .getAllByTestId('no-do-diagrama')
      .flatMap((no) => [...no.querySelectorAll('text')])
      .map((t) => Number(t.getAttribute('font-size')));
    return Math.min(...tamanhos) * (AREA.largura / largura);
  };

  const botao = (nome: string) => semEspera().click(screen.getByRole('button', { name: nome }));

  it('abre com o texto das tabelas em 11 px ou mais, a partir do começo do desenho', () => {
    render(<EsquemaDiagrama esquema={esquema} />);

    expect(menorTexto()).toBeGreaterThanOrEqual(11);
    expect(vista().x).toBe(0);
    expect(vista().y).toBe(0);
  });

  it('Ver tudo enquadra o desenho inteiro e Tamanho de leitura volta', async () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    const aoAbrir = vista();
    const { largura, altura } = calcularLayout(esquema, { schema: 'public' });

    await botao('Ver tudo');

    const tudo = vista();
    expect(tudo.x).toBeLessThanOrEqual(0);
    expect(tudo.y).toBeLessThanOrEqual(0);
    expect(tudo.x + tudo.largura).toBeGreaterThanOrEqual(largura);
    expect(tudo.y + tudo.altura).toBeGreaterThanOrEqual(altura);

    await botao('Afastar');
    expect(vista().largura).toBeGreaterThan(tudo.largura);

    await botao('Tamanho de leitura');
    expect(vista()).toEqual(aoAbrir);
  });
});

const numeroDe = (testid: string) => screen.getByTestId(testid).querySelector('.stat-value')?.textContent;

describe('CA02 servidores e estações contados à parte', () => {
  const frota = [
    servidor({ id: 'srv-a', name: 'alfa' }),
    servidor({ id: 'srv-c', name: 'gama', host_ip: '203.0.113.12', online: false }),
    servidor({ id: 'est-1', name: 'estacao-1', host_ip: '203.0.113.13', online: false, kind: 'agent' }),
    servidor({ id: 'est-2', name: 'estacao-2', host_ip: '203.0.113.14', online: false, kind: 'agent' }),
    servidor({ id: 'est-3', name: 'estacao-3', host_ip: '203.0.113.15', kind: 'agent' }),
  ];

  it('a Visão geral conta 1 servidor e mostra as 2 estações com o próprio nome', async () => {
    servirPainel({ servidores: frota });
    renderNoPainel(<VisaoGeralView />);

    await screen.findByTestId('numero-servidores');
    expect(numeroDe('numero-servidores')).toBe('1');
    expect(numeroDe('numero-estacoes')).toBe('2');
    expect(screen.getByTestId('numero-estacoes').textContent).toContain('estações sem coleta');
  });

  it('o Monitor dá os mesmos números, e servidores online não conta estação', async () => {
    servirPainel({ servidores: frota });
    window.history.replaceState({}, '', '/dashboard');
    renderNoPainel(<Dashboard />);

    await vi.waitFor(() => expect(numeroDe('monitor-servidores-sem-coleta')).toBe('1'));
    expect(screen.getByTestId('monitor-servidores-sem-coleta').textContent).toContain('servidor sem coleta');
    expect(numeroDe('monitor-estacoes-sem-coleta')).toBe('2');
    expect(screen.getByTestId('monitor-estacoes-sem-coleta').textContent).toContain('estações sem coleta');
    expect(numeroDe('monitor-servidores-online')).toBe('1');
    expect(screen.queryByText('hosts offline')).toBeNull();
  });

  it('sem estação cadastrada, o Monitor não mostra a conta delas', async () => {
    servirPainel({ servidores: [servidor()] });
    renderNoPainel(<Dashboard />);

    await vi.waitFor(() => expect(numeroDe('monitor-servidores-online')).toBe('1'));
    expect(screen.queryByTestId('monitor-estacoes-sem-coleta')).toBeNull();
  });
});

describe('CA03 SSL chama de expirando o mesmo que a Visão geral conta', () => {
  it('15 a 30 dias entram em Expirando, e 31 não', async () => {
    servirPainel();
    renderNoPainel(<SslView />);
    await screen.findByText('vence.lab');

    expect(numeroDe('resumo-expirando')).toBe('2');
    expect(numeroDe('resumo-validos')).toBe('1');
    const linha = screen.getByText('vence.lab').closest('tr') as HTMLElement;
    expect(within(linha).getByText('Expirando')).toBeTruthy();
    const longe = screen.getByText('longe.lab').closest('tr') as HTMLElement;
    expect(within(longe).getByText('Válido')).toBeTruthy();
  });
});

const escopo: SiteScopeState = {
  siteId: 'all',
  numericSiteId: null,
  setSiteId: vi.fn(),
  sites: [{ id: 3, name: 'Filial Norte', code: 'norte' }] as SiteScopeState['sites'],
  siteName: () => 'Filial Norte',
  reloadSites: vi.fn(),
};

const sessao: SessionState = {
  username: 'p',
  role: 'admin',
  accesses: [{ site_id: null, role: 'admin' }],
  isToken: false,
  logout: vi.fn(),
};

const menuEm = (abaAtiva: string | null) => (
  <SessionContext.Provider value={sessao}>
    <SiteScopeContext.Provider value={escopo}>
      <Sidebar abaAtiva={abaAtiva} abrirAba={vi.fn()} />
    </SiteScopeContext.Provider>
  </SessionContext.Provider>
);

describe('CA04 o menu não muda de altura ao trocar de tela', () => {
  beforeEach(() => servirPainel());

  it('o espaço da unidade fica reservado nas telas com e sem filtro', () => {
    const { rerender } = render(menuEm('dashboard'));
    const comFiltro = screen.getByTestId('espaco-da-unidade').className;
    expect(document.getElementById('sidebar-site')).toBeTruthy();
    expect(comFiltro.split(' ').some((c) => c.startsWith('min-h-'))).toBe(true);

    for (const aba of ['audit', 'users', 'history', null]) {
      rerender(menuEm(aba));
      expect(screen.getByTestId('espaco-da-unidade').className).toBe(comFiltro);
      expect(document.getElementById('sidebar-site')).toBeNull();
    }
  });
});

const cabecalho = (nome: string) => screen.getByRole('button', { name: new RegExp(`^${nome}`) });
const aberta = (nome: string) => cabecalho(nome).getAttribute('aria-expanded') === 'true';
const escondido = (id: string) => document.querySelector(`[data-item="${id}"]`)?.closest('[hidden]') !== null;

describe('CA05 seções do menu abrem e fecham', () => {
  beforeEach(() => servirPainel());

  it('começam abertas; fechar esconde os itens e abrir traz de volta', async () => {
    render(menuEm('dashboard'));
    for (const nome of ['Operação', 'Infraestrutura', 'Investigação', 'Administração']) {
      expect(aberta(nome)).toBe(true);
    }

    await semEspera().click(cabecalho('Administração'));
    expect(aberta('Administração')).toBe(false);
    expect(escondido('auditoria')).toBe(true);
    expect(escondido('monitor')).toBe(false);

    await semEspera().click(cabecalho('Administração'));
    expect(escondido('auditoria')).toBe(false);
  });

  it('a seção da tela atual fica aberta', async () => {
    render(menuEm('audit'));

    await semEspera().click(cabecalho('Administração'));

    expect(aberta('Administração')).toBe(true);
    expect(escondido('auditoria')).toBe(false);
  });

  it('o estado se mantém ao recarregar, e a seção da tela aberta aparece mesmo se estava fechada', async () => {
    const primeiro = render(menuEm('dashboard'));
    await semEspera().click(cabecalho('Investigação'));
    await semEspera().click(cabecalho('Administração'));
    primeiro.unmount();

    const segundo = render(menuEm('dashboard'));
    expect(aberta('Investigação')).toBe(false);
    expect(aberta('Administração')).toBe(false);
    segundo.unmount();

    render(menuEm('audit'));
    expect(aberta('Administração')).toBe(true);
    expect(aberta('Investigação')).toBe(false);
  });

  it('preferência ilegível no navegador não quebra o menu', () => {
    localStorage.setItem('dockkeeper.menu.fechadas', '{nada');
    render(menuEm('dashboard'));

    expect(aberta('Administração')).toBe(true);
  });
});
