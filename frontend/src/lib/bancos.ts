import type { PostgresBaseRecord, PostgresInstanciaRecord } from './api';

export interface LinhaDeBanco {
  instancia: PostgresInstanciaRecord;
  base: PostgresBaseRecord | null;
}

export const linhasDosBancos = (instancias: PostgresInstanciaRecord[]): LinhaDeBanco[] =>
  instancias.flatMap((instancia): LinhaDeBanco[] => {
    const bases = [...(instancia.bases ?? [])].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    if (bases.length === 0) return [{ instancia, base: null }];
    return bases.map((base) => ({ instancia, base }));
  });
