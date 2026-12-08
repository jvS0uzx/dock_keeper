import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

import MetricChart from './charts/MetricChart';
import * as format from '../lib/format';

const eixos = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock('recharts', async (importOriginal) => {
  const { comLarguraFixa } = await import('../test/recharts');
  return {
    ...comLarguraFixa(await importOriginal<typeof import('recharts')>()),
    XAxis: (props: Record<string, unknown>) => {
      eixos.push(props);
      return null;
    },
  };
});

type Eixo = { ticks?: number[]; interval?: number | string; tickFormatter: (ms: number) => string };

const hora = 60 * 60 * 1000;
const dia = 24 * hora;
const inicio = new Date(2026, 11, 2, 10, 0).getTime();

const eixoDe = (duracao: number) => {
  eixos.length = 0;
  const pontos = Array.from({ length: duracao / hora + 1 }, (_, i) => ({
    ts: new Date(inicio + i * hora).toISOString(),
    value: 1,
  }));
  render(<MetricChart points={pontos} unidade="%" label="CPU" />);
  return eixos.at(-1) as unknown as Eixo;
};

const meiasNoites = (dias: number[]) => dias.map((d) => new Date(2026, 11, d).getTime());

describe('CA22 TI-38 uma marca por dia no eixo', () => {
  it('marcasDiarias devolve a meia-noite local de cada dia do intervalo', () => {
    const marcasDiarias = (format as unknown as { marcasDiarias: (i: number, f: number) => number[] }).marcasDiarias;

    expect(marcasDiarias(inicio, inicio + 5 * dia)).toEqual(meiasNoites([3, 4, 5, 6, 7]));
  });

  it.each([5, 7])('em %i dias o eixo recebe as marcas diárias e não repete data', (dias) => {
    const eixo = eixoDe(dias * dia);

    expect(eixo.interval).toBe(0);
    expect(eixo.ticks).toHaveLength(dias);
    const rotulos = (eixo.ticks ?? []).map(eixo.tickFormatter);
    expect(new Set(rotulos).size).toBe(dias);
  });

  it('em até 3 dias as marcas continuam com o Recharts', () => {
    const eixo = eixoDe(3 * dia);

    expect(eixo.ticks).toBeUndefined();
  });
});
