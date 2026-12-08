import {
  Activity, LayoutDashboard, LayoutGrid, Box, Globe, Lock, Server, BellRing,
  ScrollText, Network, Map, MonitorSmartphone, Building2, Users, LogOut, KeyRound,
  FileClock, FingerprintPattern, Database, ChevronDown,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  ABAS_COM_UNIDADE,
  carregarSecoesFechadas,
  menuVisivel,
  salvarSecoesFechadas,
  unidadeDaTela,
  type IdDaSecao,
} from '../lib/menu';
import { ROLE_LABELS } from '../lib/session';
import { useSession } from './ui/session-context';
import { ALL_SITES, useSiteScope } from './ui/site-scope-context';
import Select from './ui/Select';
import logo from '../assets/dockkeeper.png';
import { POLL } from '../lib/polling';
import { rotuloDaVersao } from '../lib/format';

interface SidebarProps {
  abaAtiva: string | null;
  abrirAba: (aba: string) => void;
  semSeletor?: boolean;
}

const ICONES: Record<string, LucideIcon> = {
  visao: LayoutDashboard,
  alertas: BellRing,
  unidades: Building2,
  monitor: Activity,
  servidores: Server,
  containers: Box,
  bancos: Database,
  nginx: Globe,
  ssl: Lock,
  graficos: LayoutGrid,
  'logs-seguranca': ScrollText,
  estacoes: MonitorSmartphone,
  inventario: Network,
  planta: Map,
  usuarios: Users,
  dispositivos: FingerprintPattern,
  auditoria: FileClock,
};

const Sidebar = ({ abaAtiva, abrirAba, semSeletor = false }: SidebarProps) => {
  const session = useSession();
  const { siteId, setSiteId, sites, siteName, sitesError } = useSiteScope();
  const [alertasAbertos, setAlertasAbertos] = useState(0);
  const menu = useRef<HTMLElement>(null);
  const [fechadas, setFechadas] = useState(carregarSecoesFechadas);
  const unidadeDoContador = unidadeDaTela('alertas', siteId);

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      try {
        const resumo = await api.alertsSummary(unidadeDoContador);
        if (vivo) setAlertasAbertos(resumo.open);
      } catch {
        return;
      }
    };
    carregar();
    const timer = setInterval(carregar, POLL.resumoDeAlertas);
    return () => {
      vivo = false;
      clearInterval(timer);
    };
  }, [unidadeDoContador]);

  const secoes = menuVisivel(session.accesses);
  const comSeletor = !semSeletor && abaAtiva !== null && ABAS_COM_UNIDADE.has(abaAtiva);

  useEffect(() => {
    menu.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [abaAtiva]);

  const alternarSecao = (id: IdDaSecao) =>
    setFechadas((antes) => (antes.includes(id) ? antes.filter((f) => f !== id) : [...antes, id]));

  useEffect(() => salvarSecoesFechadas(fechadas), [fechadas]);

  const tituloDoContador = `${alertasAbertos} alerta(s) em aberto${
    unidadeDoContador === null ? '' : ` em ${siteName(unidadeDoContador)}`
  }`;

  const contador = alertasAbertos > 0 && (
    <span
      title={tituloDoContador}
      className="mono-data ml-auto rounded-full border border-crit/40 bg-ink-950 px-2 text-xs font-semibold leading-5 text-crit"
    >
      {alertasAbertos}
    </span>
  );

  return (
    <aside className="relative z-20 flex h-full w-64 shrink-0 flex-col border-r border-line bg-ink-900 shadow-[16px_0_32px_-24px_rgb(2_3_8/0.9)]">
      <div className="flex items-center gap-2.5 px-5 pb-3 pt-4">
        <img src={logo} alt="DockKeeper" width={32} height={32} className="h-8 w-8 object-contain" />
        <h1 className="text-lg font-bold tracking-tight text-text-hi">
          Dock<span className="text-accent">Keeper</span>
        </h1>
      </div>

      <div data-testid="espaco-da-unidade" className="mx-3 mb-2 min-h-[3.5rem]">
        {comSeletor ? (
          <>
            <label htmlFor="sidebar-site" className="mb-1 block px-1 text-xs font-medium leading-4 text-text-mut">
              Unidade
            </label>
            <Select
              id="sidebar-site"
              value={siteId}
              onChange={setSiteId}
              options={[
                { value: ALL_SITES, label: 'Todas as unidades' },
                ...sites.map((s) => ({ value: String(s.id), label: s.name })),
              ]}
            />
            {sitesError && (
              <p role="alert" className="mt-1.5 text-[11px] text-crit">{sitesError}</p>
            )}
          </>
        ) : (
          <>
            <p className="mb-1 px-1 text-xs font-medium leading-4 text-text-faint">Unidade</p>
            <p className="flex min-h-9 items-center rounded-ctrl border border-dashed border-line px-3 text-xs text-text-faint">
              Sem filtro nesta tela
            </p>
          </>
        )}
      </div>

      <nav ref={menu} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1 custom-scrollbar">
        {secoes.map((secao) => {
          const itens = secao.itens.map((item) => ({
            ...item,
            ativo: abaAtiva !== null && item.abas.some((a) => a.aba === abaAtiva),
          }));
          const atual = itens.some((item) => item.ativo);
          const aberta = atual || !fechadas.includes(secao.id);
          return (
            <div key={secao.id} data-secao={secao.id} className="mb-1.5 last:mb-0">
              <h2>
                <button
                  type="button"
                  aria-expanded={aberta}
                  aria-controls={`menu-${secao.id}`}
                  title={atual ? 'A seção da tela atual fica aberta' : undefined}
                  onClick={() => {
                    if (!atual) alternarSecao(secao.id);
                  }}
                  className={`flex w-full items-center gap-2 rounded-full py-1.5 pl-3 pr-2 text-xs font-semibold text-text-faint ${
                    atual ? 'cursor-default' : 'hover:bg-ink-800 hover:text-text-hi'
                  }`}
                >
                  <span>{secao.rotulo}</span>
                  {!aberta && secao.id === 'operacao' && contador}
                  <ChevronDown
                    size={14}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform ${aberta ? '' : '-rotate-90'} ${
                      !aberta && secao.id === 'operacao' && alertasAbertos > 0 ? '' : 'ml-auto'
                    } ${atual ? 'opacity-30' : ''}`}
                  />
                </button>
              </h2>
              <ul id={`menu-${secao.id}`} hidden={!aberta} className="flex flex-col gap-0.5">
                {itens.map((item) => {
                  const Icon = ICONES[item.id] ?? LayoutDashboard;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-item={item.id}
                        aria-current={item.ativo ? 'page' : undefined}
                        onClick={() => abrirAba(item.abas[0].aba)}
                        className="nav-item flex w-full items-center gap-2.5 rounded-full px-3 py-1 text-[13px] leading-5"
                      >
                        <Icon
                          size={16}
                          strokeWidth={1.75}
                          className={`shrink-0 ${item.ativo ? 'text-accent' : 'text-text-faint'}`}
                        />
                        <span className="truncate">{item.rotulo}</span>
                        {item.id === 'alertas' && contador}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="px-3 pb-2 pt-2">
        <div className="raised flex items-center gap-3 rounded-full py-1.5 pl-1.5 pr-2">
          <div className="sunken flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
            <KeyRound size={14} strokeWidth={1.75} className="text-text-mut" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-text-hi" title={session.username}>
              {session.nome || session.username}
            </p>
            <p className="truncate text-[11px] text-text-mut">
              {session.isToken ? 'Token de API' : ROLE_LABELS[session.role]}
            </p>
          </div>
          {!session.isToken && (
            <button
              onClick={session.logout}
              title="Sair"
              className="rounded-full p-2 text-text-mut hover:bg-crit/15 hover:text-crit"
            >
              <LogOut size={16} strokeWidth={1.75} />
              <span className="sr-only">Sair</span>
            </button>
          )}
        </div>
        <div className="mono-data mt-1.5 text-center text-[11px] text-text-faint">{rotuloDaVersao(__APP_VERSION__)}</div>
      </div>
    </aside>
  );
};

export default Sidebar;
