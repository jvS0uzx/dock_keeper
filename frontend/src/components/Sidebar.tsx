import {
  Activity, LayoutDashboard, LayoutGrid, Box, Globe, Lock, Server, BellRing,
  ScrollText, Network, Map, MonitorSmartphone, Building2, Users, LogOut, KeyRound,
  FileClock, FingerprintPattern, Database,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { ABAS_COM_UNIDADE, menuVisivel, unidadeDaTela } from '../lib/menu';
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
  }, [abaAtiva, comSeletor]);
  const tituloDoContador = `${alertasAbertos} alerta(s) em aberto${
    unidadeDoContador === null ? '' : ` em ${siteName(unidadeDoContador)}`
  }`;

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-line bg-ink-900">
      <div className="border-b border-line p-5">
        <div className="flex items-center gap-2.5">
          <img src={logo} alt="DockKeeper" width={32} height={32} className="h-8 w-8 object-contain" />
          <h1 className="text-lg font-bold tracking-tight text-text-hi">
            Dock<span className="text-accent">Keeper</span>
          </h1>
        </div>
      </div>

      {comSeletor && (
        <div className="border-b border-line p-3">
          <label htmlFor="sidebar-site" className="eyebrow mb-1.5 block">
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
        </div>
      )}

      <nav ref={menu} className="flex-1 overflow-y-auto py-3 custom-scrollbar">
        {secoes.map((secao) => (
          <div key={secao.id} data-secao={secao.id} className="mb-3 last:mb-0">
            <h2 className="eyebrow px-6 pb-1 pt-1">{secao.rotulo}</h2>
            <ul className="flex flex-col gap-0.5 px-3">
              {secao.itens.map((item) => {
                const ativo = abaAtiva !== null && item.abas.some((a) => a.aba === abaAtiva);
                const Icon = ICONES[item.id] ?? LayoutDashboard;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-item={item.id}
                      aria-current={ativo ? 'page' : undefined}
                      onClick={() => abrirAba(item.abas[0].aba)}
                      className={`relative flex w-full items-center gap-2.5 rounded-ctrl px-3 py-1.5 text-sm transition-colors ${
                        ativo
                          ? 'bg-ink-850 font-medium text-text-hi'
                          : 'text-text-mut hover:bg-ink-850 hover:text-text-hi'
                      }`}
                    >
                      {ativo && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-accent"
                        />
                      )}
                      <Icon
                        size={16}
                        strokeWidth={1.75}
                        className={ativo ? 'text-accent' : 'text-text-faint'}
                      />
                      <span className="truncate">{item.rotulo}</span>
                      {item.id === 'alertas' && alertasAbertos > 0 && (
                        <span
                          title={tituloDoContador}
                          className="ml-auto rounded-full bg-crit/15 px-1.5 py-0.5 text-xs font-medium text-crit"
                        >
                          {alertasAbertos}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-ink-800">
            <KeyRound size={14} strokeWidth={1.75} className="text-text-mut" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-text-hi" title={session.username}>
              {session.nome || session.username}
            </p>
            <p className="eyebrow mt-0.5">
              {session.isToken ? 'Token de API' : ROLE_LABELS[session.role]}
            </p>
          </div>
          {!session.isToken && (
            <button
              onClick={session.logout}
              title="Sair"
              className="rounded-ctrl border border-transparent p-2 text-text-faint transition-colors hover:border-line hover:text-crit"
            >
              <LogOut size={16} strokeWidth={1.75} />
              <span className="sr-only">Sair</span>
            </button>
          )}
        </div>
        <div className="eyebrow mt-3 text-center">{rotuloDaVersao(__APP_VERSION__)}</div>
      </div>
    </aside>
  );
};

export default Sidebar;
