import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Search, Play, Square, RefreshCw, Terminal, X, Cpu, MemoryStick, ChevronDown, ChevronRight, Folder } from 'lucide-react';
import { api, apiErrorMessage, type AlertItem, type ContainerLiveStat, type ServerLiveStat } from '../lib/api';
import { useStreamComReconexao } from './ui/stream-reconnect';
import { formatBytes } from '../lib/format';
import {
  groupContainers,
  loadContainerPrefs,
  saveContainerPrefs,
  type ContainerPrefs,
  type ContainerSortField,
  type SortDirection,
} from '../lib/containers';
import Select from './ui/Select';
import LoadNotice from './ui/LoadNotice';
import { useLoadStatus } from './ui/load-status';
import { useDialog } from './ui/dialog-context';
import { useRole } from './ui/session-context';
import { POLL } from '../lib/polling';
import { filtroDaURL, tirarFiltroDaURL } from '../lib/rotas';
import { FILTRO_PARADOS_COM_ALERTA, containersParadosComAlerta } from '../lib/visaoGeral';
import { useSiteScope } from './ui/site-scope-context';
import FiltroDeChegada from './ui/FiltroDeChegada';

const MAX_LOG_LINES = 100;

const SORT_OPTIONS = [
  { value: 'name-asc', label: 'Nome, A a Z' },
  { value: 'name-desc', label: 'Nome, Z a A' },
  { value: 'cpu-desc', label: 'CPU, maior primeiro' },
  { value: 'cpu-asc', label: 'CPU, menor primeiro' },
  { value: 'mem-desc', label: 'Memória, maior primeiro' },
  { value: 'mem-asc', label: 'Memória, menor primeiro' },
];

const ROTULO_DO_ESTADO: Record<string, string> = {
  created: 'criado',
  restarting: 'reiniciando',
  running: 'rodando',
  removing: 'removendo',
  paused: 'pausado',
  exited: 'parado',
  dead: 'morto',
};

interface EstadoExibido {
  rotulo: string;
  classe: string;
  detalhe?: string;
}

const estadoDoContainer = (c: ContainerLiveStat): EstadoExibido => {
  const rotulo = ROTULO_DO_ESTADO[c.state] ?? c.state;
  if (!c.state) return { rotulo: 'desconhecido', classe: 'badge-muted' };
  if (c.state === 'restarting') return { rotulo, classe: 'badge-warn' };
  if (c.state !== 'running') return { rotulo, classe: 'badge-crit' };
  if (c.oom_killed === true) {
    return { rotulo: 'sem memória', classe: 'badge-warn', detalhe: 'O container foi encerrado por falta de memória.' };
  }
  if (c.health === 'unhealthy') {
    return { rotulo: 'sem saúde', classe: 'badge-warn', detalhe: 'O healthcheck do container está falhando.' };
  }
  if (c.health === 'starting') {
    return { rotulo: 'iniciando', classe: 'badge-info', detalhe: 'O healthcheck ainda não concluiu a primeira verificação.' };
  }
  return { rotulo, classe: 'badge-ok' };
};

const ContainersView = () => {
  const dialog = useDialog();
  const { canOperate } = useRole();
  const { numericSiteId } = useSiteScope();
  const [containers, setContainers] = useState<ContainerLiveStat[]>([]);
  const [servidores, setServidores] = useState<ServerLiveStat[]>([]);
  const [soParadosComAlerta, setSoParadosComAlerta] = useState(
    () => filtroDaURL('filtro') === FILTRO_PARADOS_COM_ALERTA,
  );
  const [alertasAbertos, setAlertasAbertos] = useState<AlertItem[] | null>(null);
  const live = useLoadStatus();
  const { ok: liveOk, fail: liveFail } = live;
  const [search, setSearch] = useState('');
  const [prefs, setPrefs] = useState<ContainerPrefs>(loadContainerPrefs);

  const updatePrefs = (patch: Partial<ContainerPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveContainerPrefs(next);
      return next;
    });
  };

  const [selectedContainer, setSelectedContainer] = useState<ContainerLiveStat | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const consultaDeAlertas = numericSiteId === null
      ? { status: 'open' as const }
      : { status: 'open' as const, site_id: numericSiteId };
    const fetchMetrics = () => {
      Promise.all([
        api.liveMetrics(controller.signal, numericSiteId),
        soParadosComAlerta ? api.alerts(consultaDeAlertas, controller.signal) : Promise.resolve(null),
      ])
        .then(([data, alertas]) => {
          setContainers(data.containers);
          setServidores(data.servers);
          if (alertas !== null) setAlertasAbertos(alertas);
          liveOk();
        })
        .catch(err => {
          if (!controller.signal.aborted) liveFail(err, 'Falha ao ler os containers.');
        });
    };
    fetchMetrics();
    const interval = setInterval(fetchMetrics, POLL.containers);
    return () => {
      clearInterval(interval);
      controller.abort();
    };
  }, [numericSiteId, soParadosComAlerta, liveOk, liveFail]);

  const logStream = useStreamComReconexao({
    path: '/api/containers/logs/stream',
    params: selectedContainer
      ? { server_id: selectedContainer.server_id, container_name: selectedContainer.name }
      : null,
    onMessage: (data) => setLogs(prev => [...prev, data].slice(-MAX_LOG_LINES)),
  });

  const selecionarContainer = (c: ContainerLiveStat | null) => {
    if (c === selectedContainer) return;
    setSelectedContainer(c);
    setLogs([]);
  };

  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const toggleProject = (project: string) => {
    setExpandedProjects(prev => ({
      ...prev,
      [project]: prev[project] === false,
    }));
  };

  const [actionBusy, setActionBusy] = useState<Record<string, boolean>>({});

  const containerAction = async (c: ContainerLiveStat, action: 'start' | 'stop' | 'restart') => {
    if (action === 'stop') {
      const confirmed = await dialog.confirm({
        title: `Parar o container ${c.name}?`,
        message: 'O serviço fica indisponível até ser iniciado de novo.',
        confirmLabel: 'Parar',
        danger: true,
      });
      if (!confirmed) return;
    }
    setActionBusy(prev => ({ ...prev, [c.docker_id]: true }));
    try {
      await api.containerAction(c.server_id, c.name, action);
      dialog.notify(`Comando "${action}" enviado para ${c.name}.`, 'success');
    } catch (err) {
      dialog.notify(`Falha ao ${action} ${c.name}: ${apiErrorMessage(err, 'a API não respondeu')}`, 'error');
    } finally {
      setActionBusy(prev => ({ ...prev, [c.docker_id]: false }));
    }
  };

  const paradosComAlerta = useMemo(
    () => (alertasAbertos === null ? [] : containersParadosComAlerta(containers, alertasAbertos)),
    [containers, alertasAbertos],
  );

  const groupedContainers = useMemo(
    () =>
      soParadosComAlerta
        ? groupContainers(paradosComAlerta, { ...prefs, hideStopped: false, search })
        : groupContainers(containers, { ...prefs, search }),
    [soParadosComAlerta, paradosComAlerta, containers, prefs, search],
  );

  const nomeDoServidor = useMemo(() => {
    const nomes = new Map(servidores.map((s) => [s.id, s.name]));
    return (id: string) => nomes.get(id) || id;
  }, [servidores]);

  const mostrarTodos = () => {
    setSoParadosComAlerta(false);
    tirarFiltroDaURL();
  };

  const liveSelected = selectedContainer ? containers.find(c => c.docker_id === selectedContainer.docker_id) || selectedContainer : null;

  return (
    <div className="p-4 md:p-8 min-h-full relative anim-rise">
      <div className="page-header flex-col md:flex-row items-start md:items-end">
        <div>
          <h1 className="page-title">Containers</h1>
          <p className="page-desc">Consumo em tempo real de todos os containers distribuídos na infraestrutura.</p>
        </div>
        <div className="relative w-full md:w-64">
          <Search size={16} strokeWidth={1.75} className="text-text-faint absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar container..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-base w-full pl-9"
          />
        </div>
      </div>

      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <h2 className="eyebrow">
              Projetos e containers · {soParadosComAlerta ? paradosComAlerta.length : containers.length}
            </h2>
            <span className="badge badge-ok">
              <span className="w-1.5 h-1.5 rounded-full bg-ok animate-pulse"></span>
              ao vivo
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-text-mut">
              <input
                type="checkbox"
                checked={prefs.hideStopped}
                onChange={(e) => updatePrefs({ hideStopped: e.target.checked })}
              />
              Ocultar parados
            </label>
            <Select
              ariaLabel="Ordenar por"
              className="w-56"
              value={`${prefs.sortBy}-${prefs.direction}`}
              onChange={(v) => {
                const [sortBy, direction] = v.split('-') as [ContainerSortField, SortDirection];
                updatePrefs({ sortBy, direction });
              }}
              options={SORT_OPTIONS}
            />
          </div>
        </div>

        <LoadNotice error={live.error} lastOk={live.lastOk} className="mb-3" />

        {soParadosComAlerta && (
          <FiltroDeChegada
            rotulo="Parados com alerta aberto"
            contagem={paradosComAlerta.length}
            aoLimpar={mostrarTodos}
          />
        )}

        <div className="overflow-x-auto custom-scrollbar">
          <table className="table-base min-w-[800px]">
            <thead>
              <tr>
                <th className="w-8"></th>
                <th>Nome</th>
                <th>Servidor</th>
                <th>Estado / uptime</th>
                <th className="text-right">CPU</th>
                <th className="text-right">Memória (RAM)</th>
                <th className="text-center">Ações</th>
              </tr>
            </thead>
            <tbody>
              {groupedContainers.length === 0 ? (
                live.error && !live.lastOk ? null : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-text-mut">Nenhum container encontrado.</td>
                </tr>
                )
              ) : (
                groupedContainers.map(({ project, containers: projContainers, cpuTotal, memTotal }) => {
                  const isExpanded = expandedProjects[project] !== false;

                  return (
                    <React.Fragment key={project}>
                      <tr
                        className="bg-ink-900 cursor-pointer"
                        onClick={() => toggleProject(project)}
                      >
                        <td className="text-text-faint">
                          {isExpanded ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}
                        </td>
                        <td colSpan={6}>
                          <div className="flex flex-wrap items-center gap-2.5" data-testid={`projeto-${project}`}>
                            <Folder size={14} strokeWidth={1.75} className="text-text-faint" />
                            <span className="font-semibold text-text-hi">{project}</span>
                            <span className="badge badge-muted">{projContainers.length} containers</span>
                            <span className="ml-auto flex items-center gap-4 text-xs text-text-mut">
                              <span className="mono-data">CPU {cpuTotal.toFixed(1)}%</span>
                              <span className="mono-data">Mem {formatBytes(memTotal)}</span>
                            </span>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && projContainers.map((c) => {
                        const memUsedStr = formatBytes(c.mem_used);
                        const memLimitStr = formatBytes(c.mem_limit);
                        const memPercent = c.mem_limit > 0 ? ((c.mem_used / c.mem_limit) * 100).toFixed(1) : '0.0';
                        const isRunning = c.state === 'running';
                        const estado = estadoDoContainer(c);
                        const reinicios = c.restart_count ?? null;

                        return (
                          <tr key={c.docker_id}>
                            <td></td>
                            <td>
                              <div className="flex items-center gap-3">
                                <div className="w-5 h-px bg-line" />
                                <span className="mono-data text-text-hi" data-testid="container-nome">{c.name}</span>
                              </div>
                            </td>
                            <td className="text-text-mut whitespace-nowrap" data-testid="container-servidor">
                              {nomeDoServidor(c.server_id)}
                            </td>
                            <td>
                              <div className="flex flex-col gap-1 items-start">
                                <span
                                  className={`badge ${estado.classe}`}
                                  title={estado.detalhe}
                                  data-testid="container-estado"
                                >
                                  {estado.rotulo}
                                </span>
                                <span className="text-xs text-text-faint whitespace-nowrap" title={c.status}>{c.status}</span>
                                {reinicios !== null && reinicios > 0 && (
                                  <span
                                    className="flex items-center gap-1 text-[11px] text-text-faint whitespace-nowrap"
                                    data-testid="container-reinicios"
                                  >
                                    <RefreshCw size={11} strokeWidth={1.75} />
                                    {reinicios} {reinicios === 1 ? 'reinício' : 'reinícios'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="text-right">
                              {isRunning ? (
                                <div className="flex flex-col items-end">
                                  <span className="mono-data text-text-hi">{c.cpu.toFixed(2)}%</span>
                                  <div className="w-16 h-1 bg-ink-750 rounded-full mt-1.5 overflow-hidden">
                                    <div className="h-full bg-accent/80" style={{ width: `${Math.min(c.cpu, 100)}%` }}></div>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-text-faint text-xs">-</span>
                              )}
                            </td>
                            <td className="text-right">
                              {isRunning ? (
                                <div className="flex flex-col items-end">
                                  <span className="mono-data text-text-hi">{memUsedStr} <span className="text-text-faint">/ {memLimitStr}</span></span>
                                  <span className="text-[11px] text-text-faint mt-0.5 tabular">{memPercent}%</span>
                                </div>
                              ) : (
                                <span className="text-text-faint text-xs">-</span>
                              )}
                            </td>
                            <td className="text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => selecionarContainer(c)}
                                  className="btn btn-ghost btn-sm text-accent"
                                  title="Ver logs ao vivo"
                                >
                                  <Terminal size={16} strokeWidth={1.75} />
                                </button>
                                {canOperate && (isRunning ? (
                                  <>
                                    <button
                                      disabled={actionBusy[c.docker_id]}
                                      onClick={() => containerAction(c, 'restart')}
                                      className="btn btn-ghost btn-sm disabled:opacity-40"
                                      title="Reiniciar"
                                    >
                                      <RefreshCw size={16} strokeWidth={1.75} className={actionBusy[c.docker_id] ? 'animate-spin' : ''} />
                                    </button>
                                    <button
                                      disabled={actionBusy[c.docker_id]}
                                      onClick={() => containerAction(c, 'stop')}
                                      className="btn btn-ghost btn-sm hover:text-crit disabled:opacity-40"
                                      title="Parar"
                                    >
                                      <Square size={16} strokeWidth={1.75} />
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    disabled={actionBusy[c.docker_id]}
                                    onClick={() => containerAction(c, 'start')}
                                    className="btn btn-ghost btn-sm hover:text-ok disabled:opacity-40"
                                    title="Iniciar"
                                  >
                                    <Play size={16} strokeWidth={1.75} />
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </React.Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedContainer && liveSelected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="panel w-full max-w-4xl h-[80vh] flex flex-col overflow-hidden shadow-pop">
            <div className="flex items-center justify-between p-4 border-b border-line bg-ink-850">
              <div className="flex items-center gap-3">
                <Terminal size={18} strokeWidth={1.75} className="text-accent" />
                <h3 className="mono-data text-text-hi font-semibold text-sm">{liveSelected.name}</h3>
                <span className="badge badge-ok">
                  <span className="w-1.5 h-1.5 rounded-full bg-ok animate-pulse"></span>
                  ao vivo
                </span>
              </div>
              <button onClick={() => selecionarContainer(null)} className="btn btn-ghost btn-sm" title="Fechar">
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>

            {liveSelected.state === 'running' && (
              <div className="grid grid-cols-2 gap-3 p-4 border-b border-line bg-ink-900">
                <div className="flex items-center gap-3 p-3 rounded-ctrl border border-line bg-ink-850">
                  <Cpu size={18} strokeWidth={1.75} className="text-accent shrink-0" />
                  <div>
                    <div className="eyebrow">Uso de CPU</div>
                    <div className="stat-value text-lg">{liveSelected.cpu.toFixed(2)}%</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-ctrl border border-line bg-ink-850">
                  <MemoryStick size={18} strokeWidth={1.75} className="text-info shrink-0" />
                  <div>
                    <div className="eyebrow">Memória RAM</div>
                    <div className="stat-value text-lg">
                      {formatBytes(liveSelected.mem_used)} <span className="text-sm text-text-faint">/ {formatBytes(liveSelected.mem_limit)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {logStream.reconectando && (
              <div role="status" className="flex items-center gap-2 border-b border-line bg-ink-850 px-4 py-2 text-xs text-warn">
                <RefreshCw size={13} strokeWidth={1.75} className="animate-spin" />
                Conexão de logs caiu. Reconectando...
              </div>
            )}

            <div className="flex-1 bg-ink-950 p-4 overflow-y-auto font-mono text-xs text-text leading-relaxed custom-scrollbar">
              {logs.length === 0 ? (
                <div className="text-text-faint">
                  {logStream.reconectando ? 'Reconectando ao container...' : 'Conectando ao container via SSH e puxando os logs...'}
                </div>
              ) : (
                logs.map((log, i) => <div key={i} className="whitespace-pre-wrap break-all selectable">{log}</div>)
              )}
              <div ref={logsEndRef} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContainersView;
