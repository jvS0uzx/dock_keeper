import { describe, expect, it } from 'vitest';

import {
  FILTRO_PARADOS_COM_ALERTA,
  FILTRO_SEM_COLETA,
  FILTRO_VENCEM_EM_30_DIAS,
  JANELA_DE_VENCIMENTO_DIAS,
  alertasPorSeveridade,
  certificadosAVencer,
  chaveDeQueda,
  containersParadosComAlerta,
  nadaForaDoNormal,
  servidoresSemColeta,
} from './visaoGeral';
import { SEVERIDADES, ehSeveridade, seloDaSeveridade } from './severidade';
import { ALERTAS, DOMINIOS, SERVIDORES, alerta, container, dominio } from '../test/e2';

describe('CA06 CA07 TI-10 contas da Visão geral', () => {
  it('conta por severidade, e a desconhecida entra só no total', () => {
    expect(alertasPorSeveridade([...ALERTAS, alerta({ id: 9, severity: 'x' })])).toEqual({
      critical: 2,
      high: 1,
      warning: 0,
      info: 1,
      total: 5,
    });
  });

  it('servidores sem coleta não conta estação', () => {
    expect(servidoresSemColeta(SERVIDORES).map((s) => s.id)).toEqual(['srv-c']);
  });

  it('containers parados com alerta aberto da mesma chave', () => {
    expect(chaveDeQueda({ server_id: 'srv-a', name: 'web' })).toBe('container_down:srv-a:web');
    const containers = [
      container({ docker_id: '1', name: 'parado', state: 'exited' }),
      container({ docker_id: '2', name: 'volta', state: 'restarting' }),
      container({ docker_id: '3', name: 'job', state: 'exited' }),
      container({ docker_id: '4', name: 'visto', state: 'exited' }),
      container({ docker_id: '5', name: 'outro', state: 'exited', server_id: 'srv-b' }),
      container({ docker_id: '6', name: 'semestado', state: '' }),
      container({ docker_id: '7', name: 'rodando', state: 'running' }),
    ];
    const abertos = ['parado', 'volta', 'outro', 'semestado', 'rodando'].map((nome, i) =>
      alerta({ id: i, key: `container_down:srv-a:${nome}` }),
    );
    const reconhecido = alerta({ id: 20, key: 'container_down:srv-a:visto', status: 'acked' });

    expect(containersParadosComAlerta(containers, [...abertos, reconhecido]).map((c) => c.name)).toEqual([
      'parado',
      'volta',
    ]);
  });

  it('certificados a vencer: 30 conta, 31 não, inválido e pendente não', () => {
    expect(JANELA_DE_VENCIMENTO_DIAS).toBe(30);
    const nomes = certificadosAVencer([
      dominio({ id: 1, domain: 'trinta', days_left: 30 }),
      dominio({ id: 2, domain: 'trintaeum', days_left: 31 }),
      dominio({ id: 3, domain: 'invalido', days_left: 2, valid: false }),
      dominio({ id: 4, domain: 'pendente', days_left: 0, last_check: null }),
    ]).map((d) => d.domain);
    expect(nomes).toEqual(['trinta']);
    expect(certificadosAVencer(DOMINIOS).map((d) => d.domain)).toEqual(['perto.lab', 'vence.lab']);
  });

  it('CA08 TI-14 nada fora do normal exige leituras boas, zeros e prontidão sem degradação', () => {
    const limpo = { leiturasOk: true, alertas: 0, servidores: 0, containers: 0, certificados: 0, degradado: [] as string[] | null };
    expect(nadaForaDoNormal(limpo)).toBe(true);
    expect(nadaForaDoNormal({ ...limpo, leiturasOk: false })).toBe(false);
    expect(nadaForaDoNormal({ ...limpo, degradado: ['x'] })).toBe(false);
    expect(nadaForaDoNormal({ ...limpo, degradado: null })).toBe(false);
    for (const campo of ['alertas', 'servidores', 'containers', 'certificados'] as const) {
      expect(nadaForaDoNormal({ ...limpo, [campo]: 1 })).toBe(false);
    }
  });

  it('CA07 os filtros de chegada e as severidades têm nome fixo', () => {
    expect([FILTRO_SEM_COLETA, FILTRO_PARADOS_COM_ALERTA, FILTRO_VENCEM_EM_30_DIAS]).toEqual([
      'sem-coleta',
      'parados-com-alerta',
      'vencem-em-30-dias',
    ]);
    expect(SEVERIDADES).toEqual(['critical', 'high', 'warning', 'info']);
    expect(ehSeveridade('high')).toBe(true);
    expect(ehSeveridade('x')).toBe(false);
    expect(seloDaSeveridade('critical').rotulo).toBe('Crítica');
  });
});
