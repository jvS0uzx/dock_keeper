import { describe, expect, it } from 'vitest';

import { PASSO_DO_ZOOM, ZOOM_MAXIMO, ZOOM_MINIMO, aproximar, deslocar, pontoNoDesenho, vistaInteira } from './erd';

const area = { largura: 1000, altura: 500 };
const inicial = { x: 0, y: -400, largura: 4000, altura: 2000 };

describe('CA14 TI-20 vista inicial', () => {
  it('desenho grande cabe inteiro, na proporção da área', () => {
    expect(vistaInteira({ largura: 4000, altura: 1200 }, area)).toEqual(inicial);
  });

  it('desenho pequeno fica centrado, sem ampliar', () => {
    expect(vistaInteira({ largura: 300, altura: 200 }, area)).toEqual({ x: -350, y: -150, largura: 1000, altura: 500 });
  });

  it('área sem medida devolve o desenho', () => {
    expect(vistaInteira({ largura: 4000, altura: 1200 }, { largura: 0, altura: 0 })).toEqual({ x: 0, y: 0, largura: 4000, altura: 1200 });
  });
});

describe('CA15 TI-21 aproximar e deslocar', () => {
  it('o foco fica na mesma posição relativa', () => {
    expect([PASSO_DO_ZOOM, ZOOM_MAXIMO, ZOOM_MINIMO]).toEqual([1.25, 8, 0.5]);
    const foco = { x: 1000, y: 200 };

    expect(aproximar(inicial, 1.25, foco, inicial)).toEqual({ x: 200, y: -280, largura: 3200, altura: 1600 });
    expect(aproximar(inicial, 0.8, foco, inicial)).toEqual({ x: -250, y: -550, largura: 5000, altura: 2500 });
  });

  it('respeita os limites de zoom', () => {
    const repetir = (fator: number) =>
      Array.from({ length: 30 }).reduce<typeof inicial>((v) => aproximar(v, fator, { x: 0, y: 0 }, inicial), inicial);

    expect(repetir(1.25).largura).toBeCloseTo(500, 6);
    expect(repetir(0.8).largura).toBeCloseTo(8000, 6);
    expect(repetir(1.25).altura).toBeCloseTo(250, 6);
  });

  it('deslocar soma em x e y, e o pixel vira ponto do desenho', () => {
    expect(deslocar(inicial, 50, -20)).toEqual({ x: 50, y: -420, largura: 4000, altura: 2000 });
    expect(pontoNoDesenho(inicial, area, 500, 250)).toEqual({ x: 2000, y: 600 });
  });
});
