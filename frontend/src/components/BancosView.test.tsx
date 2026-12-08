import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { semEspera } from '../test/usuario';

import BancosView from './BancosView';
import type { EsquemaDaBaseRecord, PostgresBaseRecord, PostgresInstanciaRecord } from '../lib/api';
import { SiteScopeContext, type SiteScopeState } from './ui/site-scope-context';
import { erroDaApi } from '../test/erroDaApi';

const { bancos, esquemaDaBase } = vi.hoisted(() => ({ bancos: vi.fn(), esquemaDaBase: vi.fn() }));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api: { bancos, esquemaDaBase },
}));

const OBSERVADO = '2026-09-21T18:00:00Z';

const base = (extra: Partial<PostgresBaseRecord>): PostgresBaseRecord => ({
  nome: 'dockkeeper',
  dono: 'postgres',
  encoding: 'UTF8',
  tamanho_bytes: 41943040,
  conexoes: 3,
  observado_em: OBSERVADO,
  ...extra,
});

const instancia = (extra: Partial<PostgresInstanciaRecord>): PostgresInstanciaRecord => ({
  id: 1,
  server_id: 's1',
  servidor_nome: 'VPS-1',
  site_id: null,
  porta: 5432,
  em_container: true,
  container_nome: 'gestao-ativos-postgres',
  motor: 'postgres',
  versao: '18.0',
  papel: 'primario',
  wal_level: 'replica',
  max_wal_senders: 10,
  archive_mode: 'off',
  estado: 'ativo',
  motivo: '',
  observado_em: OBSERVADO,
  total_bases: 1,
  tamanho_total_bytes: 41943040,
  bases: [base({})],
  ...extra,
});

const outroMotor = (extra: Partial<PostgresInstanciaRecord> = {}): PostgresInstanciaRecord =>
  instancia({
    id: 2,
    server_id: 's2',
    servidor_nome: 'VPS-2',
    motor: 'mysql',
    versao: '8.4',
    porta: 3306,
    em_container: false,
    container_nome: '',
    wal_level: '',
    max_wal_senders: null,
    archive_mode: '',
    estado: 'sem_acesso',
    motivo: 'Sem credencial para o usuário de monitoramento.',
    tamanho_total_bytes: null,
    total_bases: 1,
    bases: [base({ nome: 'loja', dono: 'loja', encoding: 'utf8mb4' })],
    ...extra,
  });

const escopo: SiteScopeState = {
  siteId: 'all',
  numericSiteId: null,
  setSiteId: vi.fn(),
  sites: [],
  siteName: () => '',
  reloadSites: vi.fn(),
};

const renderizar = () =>
  render(
    <SiteScopeContext.Provider value={escopo}>
      <BancosView />
    </SiteScopeContext.Provider>,
  );

const esquema = (extra: Partial<EsquemaDaBaseRecord> = {}): EsquemaDaBaseRecord => ({
  instancia_id: 1,
  base: 'dockkeeper',
  motor: 'postgres',
  coletado_em: OBSERVADO,
  suporta_diagrama: true,
  schemas: ['public'],
  tabelas: [
    {
      schema: 'public',
      nome: 'servers',
      linhas_estimadas: 4,
      tamanho_bytes: 81920,
      colunas_chave: ['id'],
      colunas: [{ nome: 'id', tipo: 'uuid', nulo: false, chave_primaria: true }],
    },
    {
      schema: 'public',
      nome: 'server_addresses',
      linhas_estimadas: 9,
      tamanho_bytes: 40960,
      colunas_chave: ['server_id'],
      colunas: [{ nome: 'server_id', tipo: 'uuid', nulo: false, chave_primaria: false }],
    },
  ],
  relacoes: [
    {
      nome: 'fk_server_addresses_server',
      de_schema: 'public',
      de_tabela: 'server_addresses',
      de_colunas: ['server_id'],
      para_schema: 'public',
      para_tabela: 'servers',
      para_colunas: ['id'],
      ao_apagar: 'CASCADE',
    },
  ],
  truncado: false,
  total_tabelas: 2,
  ...extra,
});

const abrirDetalhe = async (user: UserEvent, identificacao: string) =>
  user.click(await screen.findByRole('button', { name: `Ver detalhe de ${identificacao}` }));

const filtrar = async (user: UserEvent, filtro: string, opcao: string) => {
  await user.click(screen.getByRole('combobox', { name: filtro }));
  await user.click(await screen.findByRole('option', { name: opcao }));
};

const falhaDoPainel = () => erroDaApi('painel fora do ar');

beforeEach(() => {
  bancos.mockReset();
  bancos.mockResolvedValue([instancia({})]);
  esquemaDaBase.mockReset();
  esquemaDaBase.mockResolvedValue(esquema());
});

describe('BancosView — faixa de resumo', () => {
  it('conta instâncias, motores distintos, tamanho somado e quantas estão fora de ativo', async () => {
    bancos.mockResolvedValue([
      instancia({}),
      outroMotor(),
      instancia({ id: 3, servidor_nome: 'VPS-3', versao: '16.2', estado: 'inativo', motivo: 'Não responde.', total_bases: 2 }),
    ]);
    renderizar();

    await screen.findAllByTestId('linha-de-base');
    expect(screen.getByTestId('resumo-instancias').textContent).toBe('3');
    expect(screen.getByTestId('resumo-motores').textContent).toBe('2');
    expect(screen.getByTestId('resumo-tamanho').textContent).toBe('80 MB');
    expect(screen.getByTestId('resumo-fora-de-ativo').textContent).toBe('2');
  });

  it('sem nenhum tamanho medido o somado é travessão, nunca 0 B', async () => {
    bancos.mockResolvedValue([instancia({ tamanho_total_bytes: null })]);
    renderizar();

    await screen.findByTestId('linha-de-base');
    expect(screen.getByTestId('resumo-tamanho').textContent).toBe('—');
    expect(screen.queryByText('0 B')).toBeNull();
  });
});

describe('CA12 TI-18 BancosView — uma linha por base', () => {
  const tresBases = () =>
    instancia({
      total_bases: 3,
      bases: [
        base({ nome: 'postgres', tamanho_bytes: 8388608 }),
        base({ nome: 'loja', tamanho_bytes: 41943040 }),
        base({ nome: 'estoque', tamanho_bytes: null }),
      ],
    });
  const celulas = (testid: string) => screen.getAllByTestId(testid).map((c) => c.textContent);

  it('instância com 3 bases vira 3 linhas com base, motor, instância, papel, estado e tamanho', async () => {
    bancos.mockResolvedValue([tresBases()]);
    renderizar();

    expect(await screen.findAllByTestId('linha-de-base')).toHaveLength(3);
    expect(celulas('linha-base')).toEqual(['estoque', 'loja', 'postgres']);
    expect(celulas('linha-tamanho')).toEqual(['—', '40 MB', '8 MB']);
    expect(celulas('linha-motor')).toEqual(Array(3).fill('PostgreSQL 18.0'));
    expect(celulas('linha-papel')).toEqual(Array(3).fill('Primário'));
    for (const texto of celulas('linha-instancia')) {
      expect(texto).toContain('VPS-1');
      expect(texto).toContain('gestao-ativos-postgres · :5432');
    }
    for (const texto of celulas('linha-estado')) expect(texto).toBe('Ativo');
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Base',
      'Motor',
      'Instância',
      'Papel',
      'Estado',
      'Tamanho',
    ]);
    expect(screen.getByTestId('resumo-instancias').textContent).toBe('1');
  });

  it('instância sem base vira 1 linha com travessão, sem sumir', async () => {
    bancos.mockResolvedValue([instancia({ total_bases: 0, bases: [] })]);
    renderizar();

    const linha = within(await screen.findByTestId('linha-de-base'));
    expect(linha.getByTestId('linha-base').textContent).toBe('—');
    expect(linha.getByTestId('linha-tamanho').textContent).toBe('—');
  });

  it('versão ausente deixa só o nome do motor, e fora de container o endereço é o servidor', async () => {
    bancos.mockResolvedValue([instancia({ versao: '', em_container: false, container_nome: '' })]);
    renderizar();

    const linha = within(await screen.findByTestId('linha-de-base'));
    expect(linha.getByTestId('linha-motor').textContent).toBe('PostgreSQL');
    expect(linha.getByTestId('linha-instancia').textContent).toContain('VPS-1 · :5432');
  });

  it('instância fora de ativo mostra o motivo junto do estado', async () => {
    bancos.mockResolvedValue([outroMotor()]);
    renderizar();

    const estado = await screen.findByTestId('linha-estado');
    expect(estado.textContent).toContain('Sem acesso');
    expect(estado.textContent).toContain('Sem credencial para o usuário de monitoramento.');
  });

  it('clique em qualquer linha da instância abre o detalhe dela', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([tresBases()]);
    renderizar();

    await user.click((await screen.findAllByTestId('linha-de-base'))[2]);

    expect(screen.getByRole('dialog', { name: 'Detalhe da instância VPS-1:5432' })).toBeTruthy();
  });

  it('filtro por servidor, motor e estado vale sobre as linhas', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([tresBases(), outroMotor()]);
    renderizar();
    expect(await screen.findAllByTestId('linha-de-base')).toHaveLength(4);

    await filtrar(user, 'Motor', 'PostgreSQL');
    await filtrar(user, 'Estado', 'Ativo');
    expect(screen.getAllByTestId('linha-de-base')).toHaveLength(3);

    await filtrar(user, 'Motor', 'Todos');
    await filtrar(user, 'Estado', 'Todos');
    await filtrar(user, 'Servidor', 'VPS-2');
    expect(celulas('linha-base')).toEqual(['loja']);
  });
});

describe('BancosView — filtros', () => {
  const tres = () => [
    instancia({}),
    outroMotor(),
    instancia({ id: 3, servidor_nome: 'VPS-3', estado: 'inativo', motivo: 'Não responde.' }),
  ];

  it('o filtro de servidor reduz a lista', async () => {
    const user = semEspera();
    bancos.mockResolvedValue(tres());
    renderizar();
    expect(await screen.findAllByTestId('linha-de-base')).toHaveLength(3);

    await filtrar(user, 'Servidor', 'VPS-2');

    const linhas = screen.getAllByTestId('linha-de-base');
    expect(linhas).toHaveLength(1);
    expect(within(linhas[0]).getByText('VPS-2')).toBeTruthy();
  });

  it('o filtro de motor reduz a lista', async () => {
    const user = semEspera();
    bancos.mockResolvedValue(tres());
    renderizar();
    await screen.findAllByTestId('linha-de-base');

    await filtrar(user, 'Motor', 'MySQL');

    const linhas = screen.getAllByTestId('linha-de-base');
    expect(linhas).toHaveLength(1);
    expect(within(linhas[0]).getByTestId('linha-motor').textContent).toBe('MySQL 8.4');
    expect(screen.getByTestId('resumo-instancias').textContent).toBe('1');
  });

  it('o filtro de estado reduz a lista', async () => {
    const user = semEspera();
    bancos.mockResolvedValue(tres());
    renderizar();
    await screen.findAllByTestId('linha-de-base');

    await filtrar(user, 'Estado', 'Ativo');

    expect(screen.getAllByTestId('linha-de-base')).toHaveLength(1);
    expect(screen.getByTestId('resumo-fora-de-ativo').textContent).toBe('0');
  });

  it('cruzamento sem resultado não se confunde com lista vazia', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([instancia({}), outroMotor()]);
    renderizar();
    await screen.findAllByTestId('linha-de-base');

    await filtrar(user, 'Servidor', 'VPS-2');
    await filtrar(user, 'Motor', 'PostgreSQL');

    expect(screen.queryAllByTestId('linha-de-base')).toHaveLength(0);
    expect(screen.getByText('Nenhuma instância corresponde aos filtros.')).toBeTruthy();
    expect(screen.queryByText('Nenhuma instância de banco descoberta.')).toBeNull();
  });
});

describe('BancosView — painel lateral', () => {
  it('abre ao clicar na linha, traz as três seções e fecha pelo botão', async () => {
    const user = semEspera();
    renderizar();

    expect(screen.queryByTestId('painel-detalhe')).toBeNull();
    await abrirDetalhe(user, 'VPS-1:5432');

    const painel = within(screen.getByTestId('painel-detalhe'));
    expect(painel.getByRole('heading', { name: 'Identificação' })).toBeTruthy();
    expect(painel.getByRole('heading', { name: 'Configuração' })).toBeTruthy();
    expect(painel.getByRole('heading', { name: 'Bases' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Detalhe da instância VPS-1:5432' })).toBeTruthy();
    const linha = screen.getByRole('button', { name: 'Ver detalhe de VPS-1:5432' });
    expect(linha.getAttribute('aria-expanded')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Fechar detalhe' }));
    expect(screen.queryByTestId('painel-detalhe')).toBeNull();
  });

  it('fecha com Esc', async () => {
    const user = semEspera();
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');
    expect(screen.getByTestId('painel-detalhe')).toBeTruthy();

    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('painel-detalhe')).toBeNull();
  });

  it('a identificação traz servidor, endereço, porta, container e a coleta', async () => {
    const user = semEspera();
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');

    const identificacao = within(screen.getByTestId('identificacao'));
    expect(identificacao.getByText('Servidor')).toBeTruthy();
    expect(identificacao.getByText('VPS-1')).toBeTruthy();
    expect(identificacao.getByText('gestao-ativos-postgres · :5432')).toBeTruthy();
    expect(identificacao.getByText('5432')).toBeTruthy();
    expect(identificacao.getByText('gestao-ativos-postgres')).toBeTruthy();
    expect(identificacao.getByText('Coletado')).toBeTruthy();
  });

  it('a configuração lista os pares presentes e omite os ausentes', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([instancia({ archive_mode: '', max_wal_senders: null })]);
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');

    const configuracao = within(screen.getByTestId('configuracao'));
    expect(configuracao.getByText('wal_level')).toBeTruthy();
    expect(configuracao.getByText('replica')).toBeTruthy();
    expect(configuracao.queryByText('archive_mode')).toBeNull();
    expect(configuracao.queryByText('max_wal_senders')).toBeNull();
    expect(configuracao.queryByText('—')).toBeNull();
  });

  it('motor sem parâmetros conhecidos diz isso em vez de inventar campos', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([outroMotor()]);
    renderizar();
    await abrirDetalhe(user, 'VPS-2:3306');

    expect(screen.queryByTestId('configuracao')).toBeNull();
    expect(screen.getByTestId('configuracao-vazia').textContent).toContain('MySQL');
  });

  it('base sem medida aparece como travessão, nunca como 0 B', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([
      instancia({ bases: [base({ nome: 'sem_medida', tamanho_bytes: null, conexoes: null })] }),
    ]);
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');

    const cartao = within(screen.getByTestId('base'));
    expect(cartao.getByTestId('base-tamanho').textContent).toBe('—');
    expect(cartao.getByTestId('base-conexoes').textContent).toBe('—');
    expect(screen.queryByText('0 B')).toBeNull();
  });

  it('instância sem base visível diz isso', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([instancia({ total_bases: 0, bases: [] })]);
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');

    expect(
      screen.getByText('Nenhuma base visível ao usuário de monitoramento nesta instância.'),
    ).toBeTruthy();
  });
});

describe('BancosView — esquema da base', () => {
  it('clicar numa base busca o esquema dela e desenha o diagrama', async () => {
    const user = semEspera();
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');

    expect(screen.queryByTestId('painel-esquema')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ver o esquema da base dockkeeper' }));

    expect(esquemaDaBase).toHaveBeenCalledWith(1, 'dockkeeper', expect.anything());
    expect(await screen.findByTestId('esquema-diagrama')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Esquema da base dockkeeper' })).toBeTruthy();
  });

  it('o diagrama fecha por Esc sem fechar o painel lateral', async () => {
    const user = semEspera();
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');
    await user.click(screen.getByRole('button', { name: 'Ver o esquema da base dockkeeper' }));
    await screen.findByTestId('esquema-diagrama');

    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('painel-esquema')).toBeNull();
    expect(screen.getByTestId('painel-detalhe')).toBeTruthy();
  });

  it('falha ao ler o esquema aparece como erro, não como diagrama vazio', async () => {
    const user = semEspera();
    esquemaDaBase.mockRejectedValue(erroDaApi('catálogo inacessível'));
    renderizar();
    await abrirDetalhe(user, 'VPS-1:5432');
    await user.click(screen.getByRole('button', { name: 'Ver o esquema da base dockkeeper' }));

    expect(await screen.findByText(/catálogo inacessível/)).toBeTruthy();
    expect(screen.queryByTestId('esquema-diagrama')).toBeNull();
  });

  it('base de motor sem diagrama não é clicável e diz o porquê', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([outroMotor()]);
    renderizar();
    await abrirDetalhe(user, 'VPS-2:3306');

    expect(screen.getByTestId('base-nome').textContent).toBe('loja');
    expect(screen.queryByRole('button', { name: 'Ver o esquema da base loja' })).toBeNull();
    expect(screen.getByTestId('base-sem-diagrama').textContent).toContain(
      'O diagrama ainda não está disponível para MySQL',
    );
    expect(esquemaDaBase).not.toHaveBeenCalled();
  });
});

describe('BancosView — MySQL e MariaDB', () => {
  const mariadb = () =>
    outroMotor({
      id: 4,
      server_id: 's4',
      servidor_nome: 'VPS-4',
      motor: 'mariadb',
      versao: '10.11.6',
      porta: 3307,
      em_container: true,
      container_nome: 'loja-mariadb',
      estado: 'ativo',
      motivo: '',
      tamanho_total_bytes: 2048,
      bases: [base({ nome: 'loja', dono: '', encoding: 'utf8mb4', tamanho_bytes: 2048, conexoes: 2 })],
    });

  const tresMotores = () => [instancia({}), outroMotor(), mariadb()];

  it('rotula MySQL e MariaDB junto da versão', async () => {
    bancos.mockResolvedValue(tresMotores());
    renderizar();

    const motores = (await screen.findAllByTestId('linha-motor')).map((celula) => celula.textContent);
    expect(motores).toEqual(['PostgreSQL 18.0', 'MySQL 8.4', 'MariaDB 10.11.6']);
    expect(screen.getByTestId('resumo-motores').textContent).toBe('3');
  });

  it('o filtro de motor oferece os três motores e isola o MariaDB', async () => {
    const user = semEspera();
    bancos.mockResolvedValue(tresMotores());
    renderizar();
    await screen.findAllByTestId('linha-de-base');

    await user.click(screen.getByRole('combobox', { name: 'Motor' }));
    const opcoes = (await screen.findAllByRole('option')).map((opcao) => opcao.textContent);
    expect(opcoes).toEqual(expect.arrayContaining(['Todos', 'PostgreSQL', 'MySQL', 'MariaDB']));
    await user.click(screen.getByRole('option', { name: 'MariaDB' }));

    const linhas = screen.getAllByTestId('linha-de-base');
    expect(linhas).toHaveLength(1);
    expect(within(linhas[0]).getByTestId('linha-motor').textContent).toBe('MariaDB 10.11.6');
  });

  it('os filtros de servidor e estado combinam com o motor novo', async () => {
    const user = semEspera();
    bancos.mockResolvedValue(tresMotores());
    renderizar();
    await screen.findAllByTestId('linha-de-base');

    await filtrar(user, 'Estado', 'Ativo');
    expect(screen.getAllByTestId('linha-de-base')).toHaveLength(2);

    await filtrar(user, 'Servidor', 'VPS-4');
    const linhas = screen.getAllByTestId('linha-de-base');
    expect(linhas).toHaveLength(1);
    expect(within(linhas[0]).getByTestId('linha-motor').textContent).toBe('MariaDB 10.11.6');
  });

  it('o painel lateral do MariaDB não mostra linha de WAL vazia', async () => {
    const user = semEspera();
    bancos.mockResolvedValue([mariadb()]);
    renderizar();
    await abrirDetalhe(user, 'VPS-4:3307');

    expect(screen.queryByTestId('configuracao')).toBeNull();
    expect(screen.queryByText('wal_level')).toBeNull();
    expect(screen.queryByText('max_wal_senders')).toBeNull();
    expect(screen.queryByText('archive_mode')).toBeNull();
    expect(screen.getByTestId('configuracao-vazia').textContent).toContain('MariaDB');
    expect(screen.getByTestId('base-encoding').textContent).toBe('utf8mb4');
    expect(screen.getByTestId('base-dono').textContent).toBe('—');
    expect(screen.queryByRole('button', { name: 'Ver o esquema da base loja' })).toBeNull();
  });
});

describe('BancosView — vazio não é falha', () => {
  it('lista vazia mostra o estado vazio', async () => {
    bancos.mockResolvedValue([]);
    renderizar();

    expect(await screen.findByText('Nenhuma instância de banco descoberta.')).toBeTruthy();
  });

  it('falha na primeira leitura mostra a mensagem, não o estado vazio', async () => {
    bancos.mockRejectedValue(falhaDoPainel());
    renderizar();

    expect(await screen.findByText(/painel fora do ar/)).toBeTruthy();
    expect(screen.queryByText('Nenhuma instância de banco descoberta.')).toBeNull();
  });
});
