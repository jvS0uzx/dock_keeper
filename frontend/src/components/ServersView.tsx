import LoadNotice from './ui/LoadNotice';
import { useLoadStatus } from './ui/load-status';
import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { ShieldOff } from 'lucide-react';
import { api, apiErrorMessage, type ServerLiveStat, type ServerRecord as Server } from '../lib/api';
import { descobertaComPendencia, estadoDoNginx, papelDoServidor } from '../lib/upstream';
import { formatGB, formatLatency, formatLoad, formatPercent } from '../lib/format';
import { useDialog } from './ui/dialog-context';
import { useRole, useSession } from './ui/session-context';
import { hasGlobalAdmin } from '../lib/session';
import { POLL } from '../lib/polling';

const emptyForm = { name: '', host_ip: '', user: 'root' };

const ROTULO_DO_ESTADO: Record<string, string> = {
  desconhecido: 'Não verificado',
  ausente: 'Sem Nginx',
  inativo: 'Nginx parado',
  sem_upstream: 'Nginx sem upstream',
  candidato: 'Candidato',
};

const rotuloDoNginx = (live?: ServerLiveStat): { texto: string; classe: string; titulo: string } => {
  if (!live) return { texto: 'Não verificado', classe: 'badge-muted', titulo: 'A sonda ainda não rodou neste servidor' };

  const papel = papelDoServidor(live);
  if (papel === 'principal') {
    return { texto: 'Principal', classe: 'badge-ok', titulo: 'Recebendo tráfego agora' };
  }
  if (papel === 'reserva') {
    return { texto: 'Reserva', classe: 'badge-info', titulo: 'Candidato a assumir o tráfego' };
  }

  const estado = estadoDoNginx(live);
  return {
    texto: ROTULO_DO_ESTADO[estado] ?? 'Não verificado',
    classe: estado === 'inativo' ? 'badge-warn' : 'badge-muted',
    titulo: estado === 'ausente' ? 'Este servidor não roda Nginx' : 'Descoberta automática do Nginx',
  };
};

const ServersView = () => {
  const dialog = useDialog();
  const { canAdmin } = useRole();
  const session = useSession();
  const podeRenomear = hasGlobalAdmin(session.accesses);
  const [servers, setServers] = useState<Server[]>([]);
  const [liveStats, setLiveStats] = useState<Record<string, ServerLiveStat>>({});
  const [loading, setLoading] = useState(true);
  const carga = useLoadStatus();
  const { ok: cargaOk, fail: cargaFail } = carga;
  const status = useLoadStatus();
  const { ok: statusOk, fail: statusFail } = status;
  const [form, setForm] = useState({ ...emptyForm });

  const fetchServers = useCallback(
    () =>
      api.servers()
        .then((lista) => {
          setServers(lista);
          cargaOk();
        })
        .catch((err: unknown) => cargaFail(err, 'Falha ao listar os servidores.'))
        .finally(() => setLoading(false)),
    [cargaOk, cargaFail],
  );

  const fetchLiveStatus = useCallback(
    (signal?: AbortSignal) =>
      api.liveMetrics(signal)
        .then((data) => {
          setLiveStats(Object.fromEntries(data.servers.map(s => [s.id, s])));
          statusOk();
        })
        .catch((err: unknown) => {
          if (!signal?.aborted) statusFail(err, 'Falha ao ler o estado das conexões.');
        }),
    [statusOk, statusFail],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchServers();
    fetchLiveStatus(controller.signal);
    const interval = setInterval(() => fetchLiveStatus(controller.signal), POLL.servidores);
    return () => {
      clearInterval(interval);
      controller.abort();
    };
  }, [fetchServers, fetchLiveStatus]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.host_ip || !form.name) return;

    try {
      await api.createServer(form);
      setForm({ ...emptyForm });
      fetchServers();
      dialog.notify(`${form.name} entrou no monitoramento.`, 'success');
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Erro ao cadastrar o servidor.'), 'error');
    }
  };

  const marcarBalanceador = async (server: Server, valor: boolean | null) => {
    try {
      await api.setServerBehindLb(server.id, valor);
      await fetchServers();
      await fetchLiveStatus();
      dialog.notify(
        valor === null
          ? `${server.name} voltou à classificação automática.`
          : `${server.name} marcado como ${valor ? 'atrás do' : 'fora do'} balanceador.`,
        'success',
      );
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Falha ao mudar a classificação.'), 'error');
    }
  };

  const alternarColetaDoNginx = async (server: Server, valor: boolean) => {
    try {
      await api.setServerCollectNginx(server.id, valor);
      await fetchServers();
      await fetchLiveStatus();
      dialog.notify(
        valor
          ? `${server.name} passa a ter o log do Nginx coletado.`
          : `${server.name} deixa de ter o log do Nginx coletado por ordem manual.`,
        'success',
      );
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Falha ao mudar a coleta do Nginx.'), 'error');
    }
  };

  const alternarSondaDeBancos = async (server: Server, valor: boolean) => {
    try {
      await api.setServerCollectBancos(server.id, valor);
      await fetchServers();
      dialog.notify(
        valor
          ? `${server.name} volta a ter os bancos de dados inventariados.`
          : `${server.name} deixa de ter os bancos de dados inventariados; o inventário dele foi apagado.`,
        'success',
      );
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Falha ao mudar a sonda de bancos.'), 'error');
    }
  };

  const handleRename = async (server: Server) => {
    const novo = await dialog.prompt({
      title: `Renomear ${server.name}`,
      message: 'O nome aparece na malha de roteamento, nos gráficos e nos alertas.',
      initialValue: server.name,
      confirmLabel: 'Renomear',
      placeholder: 'Ex: VPS Produção',
    });
    if (novo === null) return;

    const nome = novo.trim();
    if (nome === '' || nome === server.name) return;

    try {
      await api.renameServer(server.id, nome);
      await fetchServers();
      dialog.notify(`${server.name} agora se chama ${nome}.`, 'success');
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Falha ao renomear o servidor.'), 'error');
    }
  };

  const handleDelete = async (server: Server) => {
    const confirmed = await dialog.confirm({
      title: `Remover ${server.name}?`,
      message: 'A coleta via SSH para e os gráficos deste host param imediatamente.',
      confirmLabel: 'Remover',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteServer(server.id);
      fetchServers();
    } catch (err) {
      dialog.notify(apiErrorMessage(err, 'Erro ao remover o servidor.'), 'error');
    }
  };

  if (!canAdmin) {
    return (
      <div className="p-8 h-full flex flex-col items-center justify-center text-text-mut gap-3">
        <ShieldOff size={32} strokeWidth={1.75} className="opacity-40" />
        <p className="text-sm">Seu perfil não permite esta tela.</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 anim-rise">
      <LoadNotice error={carga.error} lastOk={carga.lastOk} className="mb-4" />
      <LoadNotice error={status.error} lastOk={status.lastOk} className="mb-4" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Servidores</h1>
          <p className="page-desc">
            VPS monitoradas por SSH. Cadastro novo abre a conexão na hora (hot-plug), sem reiniciar o painel.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="panel p-6 col-span-1 h-fit">
          <h2 className="eyebrow mb-6">Adicionar servidor</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            <div>
              <label htmlFor="server-name" className="eyebrow block mb-1.5">Nome de identificação</label>
              <input
                id="server-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({...form, name: e.target.value})}
                className="input-base w-full"
                placeholder="Ex: VPS Produção"
                required
              />
            </div>
            <div>
              <label htmlFor="server-ip" className="eyebrow block mb-1.5">Endereço IP</label>
              <input
                id="server-ip"
                type="text"
                value={form.host_ip}
                onChange={(e) => setForm({...form, host_ip: e.target.value})}
                className="input-base w-full mono-data"
                placeholder="Ex: 203.0.113.10"
                required
              />
            </div>
            <div>
              <label htmlFor="server-user" className="eyebrow block mb-1.5">Usuário SSH</label>
              <input
                id="server-user"
                type="text"
                value={form.user}
                onChange={(e) => setForm({...form, user: e.target.value})}
                className="input-base w-full mono-data"
                placeholder="Padrão: root"
              />
            </div>
            <button type="submit" className="btn btn-primary mt-2">
              Conectar VPS
            </button>
          </form>
        </div>

        <div className="panel p-6 col-span-1 lg:col-span-2">
          <h2 className="eyebrow mb-6">Servidores ativos</h2>
          {loading ? (
            <p className="text-sm text-text-mut">Carregando...</p>
          ) : servers.length === 0 ? (
            carga.error && !carga.lastOk ? null : <p className="text-sm text-text-mut">Nenhum servidor cadastrado.</p>
          ) : (
            <div className="overflow-x-auto custom-scrollbar">
              <table className="table-base whitespace-nowrap">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-ink-900 shadow-[inset_-1px_0_0_var(--color-line),8px_0_8px_-8px_var(--color-ink-950)]">
                      Nome
                    </th>
                    <th>Status</th>
                    <th>IP</th>
                    <th className="text-right">CPU</th>
                    <th className="text-right">RAM</th>
                    <th className="text-right">Load</th>
                    <th className="text-right">Latência</th>
                    <th>Nginx</th>
                    <th>Bancos</th>
                    <th>Balanceador</th>
                    <th className="text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {servers.map((s) => {
                    const live = liveStats[s.id];
                    const isOnline = !!live && live.online;
                    return (
                    <tr key={s.id} className="group">
                      <td
                        data-testid="servidor-nome"
                        className="sticky left-0 z-10 bg-ink-900 font-medium text-text-hi shadow-[inset_-1px_0_0_var(--color-line),8px_0_8px_-8px_var(--color-ink-950)] transition-colors group-hover:bg-ink-850"
                      >
                        {s.name}
                      </td>
                      <td>
                        <span className={`badge ${isOnline ? 'badge-ok' : 'badge-crit'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-ok animate-pulse' : 'bg-crit'}`} />
                          {isOnline ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td className="mono-data text-text-mut">{s.host_ip}</td>
                      <td
                        data-testid="cpu"
                        className={`text-right mono-data ${isOnline && live.cpu !== null ? 'text-text-hi' : 'text-text-faint'}`}
                      >
                        {isOnline ? formatPercent(live.cpu) : '—'}
                      </td>
                      <td className="text-right mono-data text-text-hi">
                        {isOnline && live.mem_total > 0
                          ? <span>{formatGB(live.mem_used)}<span className="text-text-faint text-xs">/{formatGB(live.mem_total)}GB</span></span>
                          : <span className="text-text-faint">-</span>}
                      </td>
                      <td
                        data-testid="load"
                        className={`text-right mono-data ${isOnline && live.load1 !== null ? 'text-text-hi' : 'text-text-faint'}`}
                      >
                        {isOnline ? formatLoad(live.load1) : '—'}
                      </td>
                      <td
                        data-testid="latencia"
                        className={`text-right mono-data ${live?.rtt_ms != null ? 'text-text-hi' : 'text-text-faint'}`}
                      >
                        {formatLatency(live?.rtt_ms ?? null)}
                      </td>
                      <td data-testid="nginx">
                        {(() => {
                          const marca = rotuloDoNginx(live);
                          const motivo = live?.nginx_motivo ?? '';
                          const pendente = live !== undefined && descobertaComPendencia(live);
                          const coletando = live?.collect_nginx === true;
                          return (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-2">
                                <span className={`badge ${marca.classe}`} title={marca.titulo}>
                                  {marca.texto}
                                </span>
                                {coletando && (
                                  <span className="badge badge-muted" title="Coleta do log ligada manualmente">
                                    coleta manual
                                  </span>
                                )}
                              </div>
                              {motivo !== '' && (
                                <span
                                  className={`text-xs whitespace-normal ${pendente ? 'text-warn' : 'text-text-mut'}`}
                                >
                                  {motivo}
                                </span>
                              )}
                              {podeRenomear && (
                                <button
                                  className="btn btn-ghost btn-sm self-start"
                                  title="Sobreposição manual: coleta o log mesmo que a descoberta não classifique como candidato"
                                  onClick={() => alternarColetaDoNginx(s, !coletando)}
                                >
                                  {coletando ? 'Parar de coletar o log' : 'Coletar log do Nginx'}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td data-testid="bancos">
                        {(() => {
                          const sondando = s.collect_bancos !== false;
                          return (
                            <div className="flex flex-col gap-1">
                              <span
                                className={`badge ${sondando ? 'badge-ok' : 'badge-muted'} self-start`}
                                title={
                                  sondando
                                    ? 'A sonda inventaria PostgreSQL, MySQL e MariaDB deste servidor'
                                    : 'Sonda desligada: nenhum banco deste servidor é inventariado'
                                }
                              >
                                {sondando ? 'Sonda de bancos ligada' : 'Sonda de bancos desligada'}
                              </span>
                              {podeRenomear && (
                                <button
                                  className="btn btn-ghost btn-sm self-start"
                                  title="Liga ou desliga a sonda de bancos só neste servidor"
                                  onClick={() => alternarSondaDeBancos(s, !sondando)}
                                >
                                  {sondando ? 'Desligar sonda de bancos' : 'Ligar sonda de bancos'}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="whitespace-nowrap">
                        {(() => {
                          const atras = live?.behind_lb === true;
                          const origem = live?.behind_lb_origem;
                          const titulo =
                            origem === 'manual'
                              ? 'Classificação manual'
                              : origem === 'trafego'
                                ? 'Automático: recebeu tráfego do Nginx na janela'
                                : origem === 'configuracao'
                                  ? 'Automático: declarado como upstream na configuração do Nginx'
                                  : 'Automático: nunca apareceu como upstream';
                          return (
                            <div className="flex items-center gap-2">
                              <span className={`badge ${atras ? 'badge-ok' : 'badge-muted'}`} title={titulo}>
                                {atras ? 'Atrás do LB' : 'Fora do LB'}
                              </span>
                              {podeRenomear && (
                                <>
                                  <button
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => marcarBalanceador(s, !atras)}
                                  >
                                    {atras ? 'Marcar como fora do balanceador' : 'Marcar como atrás do balanceador'}
                                  </button>
                                  {origem === 'manual' && (
                                    <button
                                      className="btn btn-ghost btn-sm"
                                      onClick={() => marcarBalanceador(s, null)}
                                      title="Voltar à classificação automática"
                                    >
                                      automático
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {podeRenomear && (
                          <button onClick={() => handleRename(s)} className="btn btn-ghost btn-sm mr-1.5">
                            Renomear
                          </button>
                        )}
                        <button onClick={() => handleDelete(s)} className="btn btn-danger btn-sm">
                          Remover
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ServersView;
