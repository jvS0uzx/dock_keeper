import { describe, expect, it } from 'vitest';

import { linhasDosBancos } from './bancos';
import type { PostgresInstanciaRecord } from './api';

const instancia = (id: number, nomes: string[]) =>
  ({ id, bases: nomes.map((nome) => ({ nome })) }) as unknown as PostgresInstanciaRecord;

describe('CA12 TI-18 uma linha por base', () => {
  it('mantém a ordem das instâncias, ordena as bases e não perde instância sem base', () => {
    const linhas = linhasDosBancos([instancia(2, ['postgres', 'loja', 'estoque']), instancia(1, [])]);

    expect(linhas.map((l) => [l.instancia.id, l.base?.nome ?? null])).toEqual([
      [2, 'estoque'],
      [2, 'loja'],
      [2, 'postgres'],
      [1, null],
    ]);
  });
});
