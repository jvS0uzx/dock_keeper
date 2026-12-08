import { describe, expect, it } from 'vitest';

type LeitorDeArquivo = { readFileSync(caminho: URL, codificacao: 'utf8'): string };

const fs = (
  globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): LeitorDeArquivo } }
).process.getBuiltinModule('node:fs');

const ler = (caminho: string) => fs.readFileSync(new URL(caminho, import.meta.url), 'utf8');

const css = ler('./index.css');

const cor = (nome: string): string => {
  const achado = css.match(new RegExp(`--color-${nome}:\\s*(#[0-9a-f]{6});`, 'i'));
  if (!achado) throw new Error(`cor ${nome} sem valor hexadecimal`);
  return achado[1];
};

const luminancia = (hex: string): number => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contraste = (a: string, b: string): number => {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
};

const FUNDOS = ['ink-950', 'ink-900', 'ink-850', 'ink-800', 'ink-750'];
const TEXTOS = ['text-hi', 'text', 'text-mut', 'text-faint', 'accent', 'ok', 'warn', 'high', 'crit', 'info'];

const telas = Object.entries(
  import.meta.glob(['./**/*.tsx', '!./**/*.test.tsx', '!./test/**'], { query: '?raw', import: 'default', eager: true }),
) as [string, string][];

describe('CA06 contraste AA dos tokens', () => {
  it.each(TEXTOS)('%s tem 4,5:1 ou mais sobre toda superfície', (texto) => {
    for (const fundo of FUNDOS) {
      expect(contraste(cor(texto), cor(fundo)), `${texto} sobre ${fundo}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('o texto do botão primário tem 4,5:1 sobre o destaque', () => {
    expect(contraste(cor('on-accent'), cor('accent'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('CA07 sem peso', () => {
  it('nenhuma dependência de execução nova', () => {
    const { dependencies } = JSON.parse(ler('../package.json')) as { dependencies: Record<string, string> };
    expect(Object.keys(dependencies).sort()).toEqual([
      '@fontsource-variable/geist-mono',
      '@fontsource-variable/inter',
      'lucide-react',
      'react',
      'react-dom',
      'recharts',
    ]);
  });

  it('as transições do CSS só tocam transform e opacity', () => {
    const declaradas = [...css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)].map((m) => m[1]);
    const propriedades = declaradas
      .flatMap((valor) => valor.split(/,(?![^(]*\))/))
      .map((parte) => parte.trim().split(/\s+/)[0])
      .filter((p) => p !== 'none');
    expect(propriedades.filter((p) => p !== 'transform' && p !== 'opacity')).toEqual([]);
  });

  it('nenhuma tela transiciona cor, sombra ou tudo', () => {
    const achados = telas.flatMap(([nome, texto]) =>
      /\btransition-(colors|all|shadow)\b|\btransition\b(?!-)|transition:/.test(texto) ? [nome] : [],
    );
    expect(telas.length).toBeGreaterThan(30);
    expect(achados).toEqual([]);
  });

  it('movimento reduzido desliga animação, transição e o fluxo da malha', () => {
    const bloco = css.slice(css.indexOf('prefers-reduced-motion: reduce'));
    expect(bloco).toMatch(/animation:\s*none !important/);
    expect(bloco).toMatch(/transition:\s*none !important/);
    expect(bloco).toMatch(/\.fluxo-da-malha[^}]*display:\s*none/);
  });
});
