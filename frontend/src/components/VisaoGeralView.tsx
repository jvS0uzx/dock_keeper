import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { BellRing, Box, CheckCircle2, Lock, ServerOff, type LucideIcon } from 'lucide-react';

import { api, type AlertItem, type DomainRecord, type LiveMetrics, type Readiness } from '../lib/api';
import { POLL } from '../lib/polling';
import { caminhoComFiltro, caminhoDaAba } from '../lib/rotas';
import { SEVERIDADE, SEVERIDADES, type Severidade } from '../lib/severidade';
import {
  FILTRO_PARADOS_COM_ALERTA,
  FILTRO_SEM_COLETA,
  FILTRO_VENCEM_EM_30_DIAS,
  JANELA_DE_VENCIMENTO_DIAS,
  alertasPorSeveridade,
  certificadosAVencer,
  containersParadosComAlerta,
  nadaForaDoNormal,
  servidoresSemColeta,
} from '../lib/visaoGeral';
import LoadNotice from './ui/LoadNotice';
import { useLoadStatus } from './ui/load-status';
import { useNavigation } from './ui/navigation-context';
import { useSiteScope } from './ui/site-scope-context';

const TOM_DA_SEVERIDADE: Record<Severidade, string> = {
  critical: 'text-crit',
  high: 'text-high',
  warning: 'text-warn',
  info: 'text-info',
};

interface Leitura<T> {
  dado: T | null;
  error: string | null;
  lastOk: Date | null;
}

const useLeitura = <T,>(ler: (signal: AbortSignal) => Promise<T>, falha: string): Leitura<T> => {
  const [dado, setDado] = useState<T | null>(null);
  const { error, lastOk, ok, fail } = useLoadStatus();

  useEffect(() => {
    const controle = new AbortController();
    const rodar = () => {
      ler(controle.signal)
        .then((valor) => {
          if (controle.signal.aborted) return;
          setDado(valor);
          ok();
        })
        .catch((err: unknown) => {
          if (!controle.signal.aborted) fail(err, falha);
        });
    };
    rodar();
    const timer = setInterval(rodar, POLL.visaoGeral);
    return () => {
      clearInterval(timer);
      controle.abort();
    };
  }, [ler, falha, ok, fail]);

  return { dado, error, lastOk };
};

const hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const maisAntiga = (datas: (Date | null)[]): Date | null =>
  datas.some((d) => d === null)
    ? null
    : new Date(Math.min(...datas.map((d) => (d as Date).getTime())));

const Bloco = ({
  id,
  titulo,
  Icone,
  erro,
  lastOk,
  children,
}: {
  id: string;
  titulo: string;
  Icone: LucideIcon;
  erro: string | null;
  lastOk: Date | null;
  children: ReactNode;
}) => (
  <section data-testid={`bloco-${id}`} className="panel flex flex-col gap-4 p-5">
    <div className="flex items-center gap-3">
      <span className="raised flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
        <Icone size={15} strokeWidth={1.75} className="text-text-mut" />
      </span>
      <h2 className="text-sm font-semibold text-text-hi">{titulo}</h2>
    </div>
    <LoadNotice error={erro} lastOk={lastOk} />
    {children}
  </section>
);

const Numero = ({
  id,
  valor,
  tom = '',
  children,
  aoAbrir,
}: {
  id: string;
  valor: number;
  tom?: string;
  children: ReactNode;
  aoAbrir: () => void;
}) => (
  <button
    type="button"
    data-testid={`numero-${id}`}
    onClick={aoAbrir}
    className="panel-hover raised flex items-center gap-3 self-start rounded-full py-2.5 pl-5 pr-5 text-left"
  >
    <span className={`stat-value ${tom}`}>{valor}</span>
    <span className="text-xs font-medium text-text-mut">{children}</span>
  </button>
);

const Frase = ({ children }: { children: ReactNode }) => <p className="text-sm text-text-mut">{children}</p>;

const Lendo = () => <p className="text-sm text-text-faint">Lendo...</p>;

const Painel = ({ unidade }: { unidade: number | null }) => {
  const { abrir } = useNavigation();

  const lerAlertas = useCallback(
    (signal: AbortSignal) =>
      api.alerts(unidade === null ? { status: 'open' } : { status: 'open', site_id: unidade }, signal),
    [unidade],
  );
  const lerMetricas = useCallback((signal: AbortSignal) => api.liveMetrics(signal, unidade), [unidade]);
  const lerDominios = useCallback((signal: AbortSignal) => api.domains(unidade, signal), [unidade]);
  const lerProntidao = useCallback((signal: AbortSignal) => api.readiness(signal), []);

  const alertas = useLeitura<AlertItem[]>(lerAlertas, 'Falha ao ler os alertas abertos.');
  const metricas = useLeitura<LiveMetrics>(lerMetricas, 'Falha ao ler as métricas ao vivo.');
  const dominios = useLeitura<DomainRecord[]>(lerDominios, 'Falha ao ler os certificados.');
  const prontidao = useLeitura<Readiness>(lerProntidao, 'A rota de prontidão não respondeu.');

  const porSeveridade = alertas.dado === null ? null : alertasPorSeveridade(alertas.dado);
  const semColeta = metricas.dado === null ? null : servidoresSemColeta(metricas.dado.servers).length;
  const estacoesSemColeta = metricas.dado?.servers.filter((s) => !s.online && s.kind === 'agent').length ?? 0;
  const parados =
    metricas.dado === null || alertas.dado === null
      ? null
      : containersParadosComAlerta(metricas.dado.containers, alertas.dado).length;
  const aVencer = dominios.dado === null ? null : certificadosAVencer(dominios.dado).length;

  const erroDosContainers = metricas.error ?? alertas.error;
  const lastOkDosContainers = maisAntiga([metricas.lastOk, alertas.lastOk]);

  const leiturasOk =
    alertas.error === null &&
    metricas.error === null &&
    dominios.error === null &&
    porSeveridade !== null &&
    semColeta !== null &&
    aVencer !== null;
  const degradado =
    prontidao.error === null && prontidao.dado !== null ? (prontidao.dado.degradado ?? []) : null;

  const tudoNormal = nadaForaDoNormal({
    leiturasOk,
    alertas: porSeveridade?.total ?? 0,
    servidores: semColeta ?? 0,
    containers: parados ?? 0,
    certificados: aVencer ?? 0,
    degradado,
  });

  if (tudoNormal) {
    const ultima = [alertas.lastOk, metricas.lastOk, dominios.lastOk, prontidao.lastOk]
      .filter((d): d is Date => d !== null)
      .reduce((a, b) => (a > b ? a : b));
    return (
      <div data-testid="nada-fora-do-normal" className="panel flex items-start gap-3 p-6">
        <CheckCircle2 size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ok" />
        <div>
          <p className="text-sm font-medium text-text-hi">Nada fora do normal.</p>
          <p className="mt-1 text-xs text-text-mut">
            Nenhum alerta aberto, servidor sem coleta, container parado com alerta ou certificado
            perto de vencer. Última leitura às {hora(ultima)}.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 stagger">
      <Bloco id="alertas" titulo="Alertas abertos" Icone={BellRing} erro={alertas.error} lastOk={alertas.lastOk}>
        {porSeveridade === null ? (
          alertas.error === null && <Lendo />
        ) : porSeveridade.total === 0 ? (
          <Frase>Nenhum alerta aberto.</Frase>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Numero id="alertas-total" valor={porSeveridade.total} aoAbrir={() => abrir(caminhoDaAba('alertas'))}>
              abertos no total
            </Numero>
            {SEVERIDADES.filter((s) => porSeveridade[s] > 0).map((s) => (
              <Numero
                key={s}
                id={`alertas-${s}`}
                valor={porSeveridade[s]}
                tom={TOM_DA_SEVERIDADE[s]}
                aoAbrir={() => abrir(caminhoComFiltro('alertas', { severidade: s }))}
              >
                {SEVERIDADE[s].rotulo}
              </Numero>
            ))}
          </div>
        )}
      </Bloco>

      <Bloco id="servidores" titulo="Servidores sem coleta" Icone={ServerOff} erro={metricas.error} lastOk={metricas.lastOk}>
        {semColeta === null ? (
          metricas.error === null && <Lendo />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {semColeta === 0 ? (
              <Frase>Todos os servidores estão coletando.</Frase>
            ) : (
              <Numero
                id="servidores"
                valor={semColeta}
                tom="text-crit"
                aoAbrir={() => abrir(caminhoComFiltro('dashboard', { filtro: FILTRO_SEM_COLETA }))}
              >
                {semColeta === 1 ? 'servidor sem coleta' : 'servidores sem coleta'}
              </Numero>
            )}
            {estacoesSemColeta > 0 && (
              <Numero
                id="estacoes"
                valor={estacoesSemColeta}
                tom="text-text-mut"
                aoAbrir={() => abrir(caminhoDaAba('stations'))}
              >
                {estacoesSemColeta === 1 ? 'estação sem coleta' : 'estações sem coleta'}
              </Numero>
            )}
          </div>
        )}
      </Bloco>

      <Bloco
        id="containers"
        titulo="Containers parados com alerta"
        Icone={Box}
        erro={erroDosContainers}
        lastOk={lastOkDosContainers}
      >
        {parados === null ? (
          erroDosContainers === null && <Lendo />
        ) : parados === 0 ? (
          <Frase>Nenhum container parado com alerta aberto.</Frase>
        ) : (
          <Numero
            id="containers"
            valor={parados}
            tom="text-crit"
            aoAbrir={() => abrir(caminhoComFiltro('containers', { filtro: FILTRO_PARADOS_COM_ALERTA }))}
          >
            {parados === 1 ? 'container parado com alerta aberto' : 'containers parados com alerta aberto'}
          </Numero>
        )}
      </Bloco>

      <Bloco
        id="certificados"
        titulo="Certificados a vencer"
        Icone={Lock}
        erro={dominios.error}
        lastOk={dominios.lastOk}
      >
        {aVencer === null ? (
          dominios.error === null && <Lendo />
        ) : aVencer === 0 ? (
          <Frase>Nenhum certificado válido vence nos próximos {JANELA_DE_VENCIMENTO_DIAS} dias.</Frase>
        ) : (
          <Numero
            id="certificados"
            valor={aVencer}
            tom="text-warn"
            aoAbrir={() => abrir(caminhoComFiltro('ssl', { filtro: FILTRO_VENCEM_EM_30_DIAS }))}
          >
            {`vencem em até ${JANELA_DE_VENCIMENTO_DIAS} dias`}
          </Numero>
        )}
      </Bloco>
    </div>
  );
};

const VisaoGeralView = () => {
  const { numericSiteId, siteName } = useSiteScope();

  return (
    <div className="p-4 md:p-8 anim-rise">
      <div className="page-header flex-col items-start md:flex-row md:items-end">
        <div>
          <h1 className="page-title">Visão geral</h1>
          <p className="page-desc">
            {numericSiteId === null
              ? 'O que pede atenção agora, em todas as unidades que você enxerga.'
              : `O que pede atenção agora na unidade ${siteName(numericSiteId)}.`}
          </p>
        </div>
      </div>
      <Painel key={numericSiteId ?? 'todas'} unidade={numericSiteId} />
    </div>
  );
};

export default VisaoGeralView;
