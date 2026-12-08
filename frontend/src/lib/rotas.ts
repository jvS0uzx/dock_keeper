import { useCallback, useEffect, useState } from 'react';

export type Detalhe = { kind: 'site'; id: number } | { kind: 'machine'; id: string };

export const CAMINHO_LOGIN = '/login';

export const CAMINHOS: Record<string, string> = {
  visao: '/visao-geral',
  dashboard: '/dashboard',
  history: '/historico',
  dashboards: '/paineis',
  containers: '/containers',
  bancos: '/bancos',
  nginx: '/nginx',
  ssl: '/ssl',
  security: '/seguranca',
  logs: '/logs',
  alertas: '/alertas',
  alerts: '/regras',
  servers: '/servidores',
  users: '/usuarios',
  audit: '/auditoria',
  stations: '/estacoes',
  network: '/inventario',
  floorplan: '/planta',
  sites: '/unidades',
  devices: '/dispositivos',
};

const ABA_POR_CAMINHO: Record<string, string> = Object.fromEntries(
  Object.entries(CAMINHOS).map(([aba, caminho]) => [caminho, aba]),
);

export const normalizarCaminho = (caminho: string): string => {
  const limpo = caminho.split('?')[0].split('#')[0];
  if (limpo === '' || limpo === '/') return '/';
  return limpo.endsWith('/') ? limpo.slice(0, -1) : limpo;
};

const buscaDe = (destino: string): string => {
  const semAncora = destino.split('#')[0];
  const inicio = semAncora.indexOf('?');
  return inicio < 0 || inicio === semAncora.length - 1 ? '' : semAncora.slice(inicio);
};

export const caminhoDaAba = (aba: string): string => CAMINHOS[aba] ?? CAMINHOS.visao;

export const caminhoComFiltro = (aba: string, filtro: Record<string, string>): string => {
  const busca = new URLSearchParams(filtro).toString();
  return busca === '' ? caminhoDaAba(aba) : `${caminhoDaAba(aba)}?${busca}`;
};

export const filtroDaURL = (nome: string): string | null =>
  new URLSearchParams(window.location.search).get(nome);

const FILTRO_SAIU = 'dockkeeper:filtro-saiu';

export const tirarFiltroDaURL = (): void => {
  window.history.replaceState(window.history.state, '', window.location.pathname);
  window.dispatchEvent(new Event(FILTRO_SAIU));
};

export const abaDoCaminho = (caminho: string): string | null =>
  ABA_POR_CAMINHO[normalizarCaminho(caminho)] ?? null;

export const detalheDoCaminho = (caminho: string): Detalhe | null => {
  const partes = normalizarCaminho(caminho).split('/').filter(Boolean);
  if (partes.length !== 2) return null;

  const [raiz, id] = partes;
  if (raiz === 'unidades') {
    return /^\d+$/.test(id) ? { kind: 'site', id: Number(id) } : null;
  }
  if (raiz === 'maquinas' && id !== '') {
    try {
      return { kind: 'machine', id: decodeURIComponent(id) };
    } catch {
      return null;
    }
  }
  return null;
};

export const caminhoDoDetalhe = (detalhe: Detalhe): string =>
  detalhe.kind === 'site'
    ? `/unidades/${detalhe.id}`
    : `/maquinas/${encodeURIComponent(detalhe.id)}`;

export const useRota = () => {
  const [caminho, setCaminho] = useState(() => normalizarCaminho(window.location.pathname));
  const [busca, setBusca] = useState(() => window.location.search);
  const [chegada, setChegada] = useState(0);

  useEffect(() => {
    const aoVoltar = () => {
      setCaminho(normalizarCaminho(window.location.pathname));
      setBusca(window.location.search);
      setChegada((n) => n + 1);
    };
    const aoTirarFiltro = () => setBusca(window.location.search);
    window.addEventListener('popstate', aoVoltar);
    window.addEventListener(FILTRO_SAIU, aoTirarFiltro);
    return () => {
      window.removeEventListener('popstate', aoVoltar);
      window.removeEventListener(FILTRO_SAIU, aoTirarFiltro);
    };
  }, []);

  const navegar = useCallback((destino: string, opcoes: { substituir?: boolean } = {}) => {
    const alvo = normalizarCaminho(destino);
    const novaBusca = buscaDe(destino);
    const caminhoAtual = normalizarCaminho(window.location.pathname);
    if (`${alvo}${novaBusca}` !== `${caminhoAtual}${window.location.search}`) {
      if (opcoes.substituir) window.history.replaceState({}, '', `${alvo}${novaBusca}`);
      else window.history.pushState({}, '', `${alvo}${novaBusca}`);
      if (alvo === caminhoAtual) setChegada((n) => n + 1);
    }
    setCaminho(alvo);
    setBusca(novaBusca);
  }, []);

  return { caminho, busca, chegada, navegar };
};
