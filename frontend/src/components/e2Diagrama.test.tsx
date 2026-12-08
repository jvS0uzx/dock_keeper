import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import EsquemaDiagrama from './EsquemaDiagrama';
import { calcularLayout, type EsquemaDaBase } from '../lib/erd';
import { semEspera } from '../test/usuario';

const nomeDe = (n: number) => `t${String(n).padStart(2, '0')}`;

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

const AREA = { largura: 1000, altura: 500 };

beforeEach(() => {
  const retangulo = { x: 0, y: 0, top: 0, left: 0, right: AREA.largura, bottom: AREA.altura, width: AREA.largura, height: AREA.altura };
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(AREA.largura);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(AREA.altura);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ ...retangulo, toJSON: () => retangulo } as DOMRect);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      aviso: ResizeObserverCallback;
      constructor(aviso: ResizeObserverCallback) {
        this.aviso = aviso;
      }
      observe(alvo: Element) {
        const entrada = { target: alvo, contentRect: retangulo, contentBoxSize: [{ inlineSize: AREA.largura, blockSize: AREA.altura }] };
        this.aviso([entrada as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  Object.assign(Element.prototype, {
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    hasPointerCapture: () => false,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const tela = () => screen.getByTestId('tela-do-diagrama');

const vista = () => {
  const [x, y, largura, altura] = (tela().getAttribute('viewBox') ?? '').split(' ').map(Number);
  return { x, y, largura, altura };
};

const enquadrada = (raiz: string | null = null) => {
  const { largura, altura } = calcularLayout(esquema, { schema: 'public', raiz });
  const escala = Math.min(AREA.largura / largura, AREA.altura / altura, 1);
  const l = AREA.largura / escala;
  const a = AREA.altura / escala;
  return { x: (largura - l) / 2, y: (altura - a) / 2, largura: l, altura: a };
};

const esperarVista = (esperada: ReturnType<typeof vista>) => {
  const atual = vista();
  for (const campo of ['x', 'y', 'largura', 'altura'] as const) expect(atual[campo]).toBeCloseTo(esperada[campo], 3);
};

const botao = (nome: string) => semEspera().click(screen.getByRole('button', { name: nome }));

const roda = (deltaY: number, clientX = 500, clientY = 250) => {
  const evento = new WheelEvent('wheel', { deltaY, clientX, clientY, bubbles: true, cancelable: true });
  act(() => {
    tela().dispatchEvent(evento);
  });
  return evento;
};

const arrastar = (alvo: Element, dx: number) => {
  const ponteiro = { pointerId: 1, button: 0, isPrimary: true, clientY: 100 };
  fireEvent.pointerDown(alvo, { ...ponteiro, buttons: 1, clientX: 100 });
  fireEvent.pointerMove(alvo, { ...ponteiro, buttons: 1, clientX: 100 + dx });
  fireEvent.pointerUp(alvo, { ...ponteiro, buttons: 0, clientX: 100 + dx });
};

const nos = () => screen.getAllByTestId('no-do-diagrama');

describe('CA14 TI-20 o desenho inteiro cabe na área', () => {
  it('40 tabelas: o svg ocupa a área e Ver tudo enquadra tudo no viewBox', async () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    await botao('Ver tudo');

    expect(nos()).toHaveLength(40);
    expect(screen.getByTestId('area-do-diagrama').contains(tela())).toBe(true);
    expect(tela().getAttribute('width')).toBe('100%');
    expect(tela().getAttribute('height')).toBe('100%');
    esperarVista(enquadrada());
  });
});

describe('CA15 TI-22 aproximar, afastar, arrastar e ajustar', () => {
  it('botões Aproximar, Afastar, Tamanho de leitura e Ver tudo', async () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    const inicial = vista();

    await botao('Aproximar');
    expect(vista().largura).toBeCloseTo(inicial.largura / 1.25, 3);
    await botao('Afastar');
    await botao('Afastar');
    expect(vista().largura).toBeGreaterThan(inicial.largura);
    await botao('Tamanho de leitura');
    esperarVista(inicial);
    await botao('Ver tudo');
    esperarVista(enquadrada());
  });

  it('a roda aproxima e afasta no ponto do cursor sem rolar a página', () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    const antes = vista();
    const sobOCursor = (v: ReturnType<typeof vista>) => ({
      x: v.x + (250 / AREA.largura) * v.largura,
      y: v.y + (100 / AREA.altura) * v.altura,
    });

    const aproximou = roda(-100, 250, 100);

    expect(aproximou.defaultPrevented).toBe(true);
    expect(vista().largura).toBeCloseTo(antes.largura / 1.25, 3);
    expect(sobOCursor(vista()).x).toBeCloseTo(sobOCursor(antes).x, 3);
    expect(sobOCursor(vista()).y).toBeCloseTo(sobOCursor(antes).y, 3);

    expect(roda(100, 250, 100).defaultPrevented).toBe(true);
    esperarVista(antes);
  });

  it('arrastar o fundo desloca a vista, e duplo clique volta ao ajuste', () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    const inicial = vista();

    arrastar(tela(), 50);

    expect(vista().x).toBeCloseTo(inicial.x - (50 * inicial.largura) / AREA.largura, 3);
    expect(vista().y).toBeCloseTo(inicial.y, 3);
    expect(vista().largura).toBeCloseTo(inicial.largura, 3);

    fireEvent.doubleClick(tela());
    esperarVista(inicial);
  });

  it('arrasto que termina num nó não muda o foco, e clique simples muda e reenquadra', () => {
    render(<EsquemaDiagrama esquema={esquema} />);
    const inicial = vista();
    const no = screen.getByRole('button', { name: 'Ver a vizinhança de t02' });

    arrastar(no, 50);
    fireEvent.click(no);

    expect(nos()).toHaveLength(40);
    expect(vista().x).not.toBeCloseTo(inicial.x, 3);

    fireEvent.pointerDown(no, { pointerId: 1, button: 0, buttons: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(no, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.click(no);

    expect(nos()).toHaveLength(4);
    esperarVista(enquadrada('public.t02'));
  });
});
