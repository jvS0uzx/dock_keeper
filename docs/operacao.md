# Operação

## Retenção e poda

Os prazos principais, todos configuráveis. A lista completa está em
[`configuracao.md`](configuracao.md#retenção).

| Dado | Padrão | Racional |
|---|---|---|
| Métrica bruta | 7 dias | Inserção a cada poucos segundos por host. Depois de uma semana o que se olha é a tendência |
| Log | 7 dias | Idem |
| Tendência horária | 400 dias | Permite comparar um mês com o mesmo mês do ano anterior |
| Host do inventário | 30 dias | Cadastro, não série. Some quando o equipamento some |
| Auditoria | 365 dias | Consultada **depois** do incidente, que costuma ser descoberto meses depois |
| Anotação de painel | 365 dias | Explica o degrau no gráfico de tendência quando alguém compara um mês com o mesmo mês do ano anterior. `0` desliga a poda |
| Leitura de interface SNMP | 72 h | Série bruta, ainda sem tendência horária |

A poda roda de hora em hora, **em lotes com pausa**: `DELETE` de até 5000 linhas
por vez, com 100 ms entre um lote e outro, repetido até o lote vir incompleto. Um
`DELETE` sem limite numa tabela grande bloqueia e produz bloat; o lote resolve
isso sem deixar sobra, porque não há teto de lotes por ciclo. Uma versão anterior
parava em 200 lotes por hora, e a tabela que recebia mais de 1 milhão de linhas
por hora crescia sem limite. No desligamento a poda para entre lotes e o `DELETE`
em curso é cancelado junto com o contexto do processo.

Na mesma passada sai a interface SNMP que deixou de vir no envio do coletor: a
que está há mais de `NETWORK_METRIC_RETENTION` sem ser vista e já não tem nenhuma
leitura. Antes ela só saía quando o host inteiro era apagado.

### A ordem entre rollup e poda importa

`StartTrendWorker` devolve um canal que a poda espera antes da primeira passada.
Se o painel ficou fora do ar mais tempo que a janela de retenção, podar antes de
agregar apagaria dado bruto que o rollup nunca consolidou — e o histórico daquele
período sumiria para sempre.

Por isso também a **primeira** passada do rollup é completa, sem a janela de 3
horas que as demais usam.

## Auditoria

Toda escrita e todo comando remoto deixam rastro em `audit_logs`.

### O que é registrado

| Coluna | Observação |
|---|---|
| `actor_user_id`, `actor_username`, `actor_role` | Nome e papel são **copiados**, não referenciados |
| `source_ip`, `user_agent` | Origem |
| `action` | `recurso.verbo`: `container.stop`, `user.create`, `site.delete` |
| `target_type`, `target_id`, `target_label` | Rótulo copiado pelo mesmo motivo do nome |
| `site_id` | Permite recortar a auditoria por unidade |
| `result` | `ok`, `denied`, `error` ou `pending` |
| `detail` | JSON montado por allowlist, **nunca** o corpo da requisição |

O nome do ator é copiado porque usuário apagado não pode levar embora o próprio
rastro, e porque o papel muda com o tempo — o que importa é qual era **no momento
da ação**.

### O que não é registrado, e por quê

**Sucesso de ingestão.** São milhares de push por minuto num parque de algumas
centenas de hosts. Gravar cada um destruiria a tabela e afogaria o sinal. Só a
**recusa** vira linha — token inválido é exatamente o que a auditoria existe para
capturar.

**Requisições `GET`.** Leitura não é escrita. As duas exceções são a abertura dos
streams de `auth.log` e `docker logs`: leitura de dado sensível, como root, por
decisão de uma pessoa. Uma linha por abertura, nunca por evento — registrar o
conteúdo transmitido faria da tabela uma segunda cópia do log.

**O corpo da requisição.** Uma auditoria que copiasse o corpo de `POST
/api/auth/login` viraria um depósito de senha em claro na mesma tabela que o
administrador consulta. Há teste que falha se a senha aparecer em qualquer campo
da linha gravada.

### Consultar

`GET /api/audit`, admin global, paginado, filtrável por ator, ação, resultado,
unidade e intervalo. Há tela no painel.

O que procurar primeiro num incidente:

| Ação | Significa |
|---|---|
| `result = denied` | Alguém tentou alcançar unidade alheia, ou credencial recusada |
| `ingest.site_mismatch` | Dispositivo com credencial válida declarando outra unidade. **Sinal de comprometimento** |
| `device.enroll` com `denied` | Convite inexistente, expirado ou já usado |
| `auth-log.open`, `container-logs.open` | Quem leu log sensível de qual host |
| `container.*` com `pending` que nunca fechou | Comando que travou a máquina e não retornou |

## Alertas

O motor avalia as regras a cada 30 segundos sobre a última métrica de cada host.

**Duração mínima.** `for_duration_sec` exige que a condição se mantenha por N
segundos sem interrupção. Zero mantém o comportamento antigo — uma amostra acima
do limite já alerta —, que transforma qualquer pico de compilação ou backup em
incidente e ensina o operador a ignorar o canal. Uma amostra dentro do limite
**zera** a contagem.

**Cooldown persistente.** 30 minutos. Antes viviam num mapa em memória, zerado a
cada reinício: um deploy fazia o painel recomeçar notificando tudo. Desde 18/09 a
conta é feita sobre a última **entrega bem-sucedida** da chave, não sobre a última
tentativa — um envio que falhou não consome o cooldown.

**Fila de entrega (ADR 011).** Detectar e entregar deixaram de ser a mesma coisa.
`Enqueue` grava o alerta na tabela `alerts` (`status=open`, `delivery=pendente`) e
devolve na hora; um despachante de fundo faz o `POST` no Telegram. Consequências
no dia a dia:

- Telegram fora não perde alerta: a linha fica pendente e sai quando o canal volta.
- A entrega repete com espera dobrando de 1 min até 1 h. Depois de
  `ALERT_MAX_ATTEMPTS` (8) a entrega vira `falhou` e o alerta **continua aberto**,
  aparecendo em `GET /api/alerts?status=open` e no contador de `/api/alerts/summary`.
- O tick do motor e a reconexão SSH não esperam mais pela API do Telegram.
- Dois processos não entregam o mesmo alerta: a reserva usa `FOR UPDATE SKIP LOCKED`.
- Quem reconhece (`ack`) e quem resolve fica gravado no alerta e na auditoria.

Alerta pendente antigo é sinal de canal parado: olhe `alertas` no `/readyz` e o
`last_error` da linha.

**Um incidente, um alerta.** Enquanto a condição continua, o painel reaproveita a mesma linha
e só soma `renotify_count` a cada `ALERT_COOLDOWN`. Reconhecer (`ack`) para a renotificação.
Alerta sem sinal de vida há mais de `ALERT_RESUME_HOURS` não cala a chave: a ocorrência seguinte
abre alerta novo, mesmo que o antigo esteja preso em `sem_canal`, e o antigo vira `resolved`
(em `last_seen_at`, sem aviso de recuperação). A chave nunca fica com duas linhas abertas.

**Notificação de recuperação.** Regra do motor e gatilho direto fecham o próprio alerta quando
a condição volta (a definição de "voltou" de cada gatilho está em `docs/metricas.md`). Se o
incidente chegou a ser avisado no canal, sai um aviso de normalização, uma vez. A linha da
recuperação nasce `resolved` e não aparece entre os abertos.

Alerta abaixo de `ALERT_MIN_SEVERITY`, de regra ou de gatilho, fica só no log, uma vez por
cooldown, e **nunca gera recuperação**: não se anuncia o fim de um problema que nunca foi
comunicado. O mesmo vale para o alerta resolvido antes da primeira entrega, que fica com
`delivery=dispensado`.

**Entrega que falhou.** `falhou` dentro de `ALERT_RESUME_HOURS` ganha uma nova tentativa cada
vez que o canal dá sinal de vida depois da última falha (verificação periódica ou outra entrega
bem-sucedida). Não há martelada: sem sinal novo de canal de pé, não há tentativa nova.

### Telegram

Sem `parse_mode`, de propósito. Nome de container com `_` — `nginx_proxy`, o caso
comum do Docker Compose — fazia o Telegram responder `400`, e o alerta virava só
uma linha de log. O alerta que mais importa é justamente o que nunca chega.

As severidades saem como prefixo textual: `[CRITICO]`, `[ALERTA]`, `[AVISO]`,
`[INFO]`.

#### Estado do canal, e por que ele não desliga mais sozinho

Ter `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` definidos significa canal **ligado**.
A verificação do boot (`getMe` e `getChat`) deixou de ser condição para ligar: se
ela falhar — a VPS reinicia com a rede ainda subindo, ou a API do Telegram está
fora naquele minuto — o canal fica `degradado`, e não desligado até o próximo
restart, que era o comportamento antigo.

O estado tem três valores:

| Estado | Significa |
|---|---|
| `desligado` | falta `TELEGRAM_BOT_TOKEN` ou `TELEGRAM_CHAT_ID`; alertas só no log |
| `ok` | última verificação ou envio deu certo |
| `degradado` | configurado, mas a última verificação ou envio falhou; o motivo vai no detalhe |

Enquanto degradado o envio **continua sendo tentado**, porque o Telegram pode ter
voltado entre um alerta e outro; um envio bem-sucedido devolve o estado para `ok`.
Em paralelo, uma rotina de fundo revalida o canal com espera crescente, de 30 s até
o teto de 5 min, e o estado aparece em `GET /readyz` (campos `alertas` e
`alertas_detalhe`). Canal degradado não derruba a prontidão do painel: quem decide
o status HTTP do `/readyz` continua sendo o banco.

## Rotação de segredo

Quatro segredos, e a ordem importa:

1. **Senha do Postgres primeiro**, com `ALTER USER`. Se o `.env` for atualizado
   antes, o painel perde o banco até o comando rodar.
2. `API_TOKEN` e `AGENT_INGEST_TOKEN`: `openssl rand -hex 32`.
3. `TELEGRAM_BOT_TOKEN`: só no BotFather, com `/revoke` e depois `/token`.
4. Atualizar `.env` e `frontend/.env`, e conferir `chmod 600` nos dois.

Reiniciar o painel **não derruba mais os logins** — as sessões vivem em
`user_sessions`. O reinício serve só para recarregar o ambiente.

`SSH_KEY_PATH` não faz parte dessa rotação: ela é a chave root única de toda a
frota, e o que ela pede é substituição por usuário dedicado, não troca de valor
— o passo a passo está na seção seguinte.

## Usuário de monitoramento com privilégio mínimo

O cadastro de servidor usa `root` como padrão (`internal/database/schema.go`),
por compatibilidade com instalações existentes — e esse padrão carrega o pior
risco do modelo agentless: **a chave de `SSH_KEY_PATH` é uma só, e comprometer
o host do painel é virar root em toda a frota de uma vez.** Um usuário dedicado
não desfaz a invasão do host do painel, mas troca "root na frota" por "um
usuário limitado na frota" e permite `PermitRootLogin no` nos hosts monitorados.

### O que o painel executa, e o que cada comando exige

| Comando remoto | Origem no código | Privilégio necessário |
|---|---|---|
| `bash -s` + `stream_metrics.sh` — lê `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/proc/uptime`, `/proc/net/dev`, `/sys/class/hwmon/*/temp*_input`, `df -B1 /`, `date +%s%N` | `internal/ssh/client.go` | nenhum |
| `docker ps -a --format ...` e `docker stats --no-stream --format ...` | `scripts/stream_metrics.sh` | grupo `docker` |
| `docker logs -f --tail 100 -- <nome>` | `internal/ssh/client.go` | grupo `docker` |
| `docker start\|stop\|restart -- <nome>` | `internal/ssh/actions.go` | grupo `docker` |
| `tail -n 20 -f /var/log/auth.log` | `internal/ssh/security.go` (tela de Segurança) | grupo `adm` (Debian/Ubuntu) |
| `tail -n 0 -F /var/log/auth.log` | `internal/ssh/gatilhos.go` (vigia de força bruta, sessão de fundo permanente com `AUTHLOG_WATCH=true`) | grupo `adm` (Debian/Ubuntu) |
| `tail -n 0 -F /var/log/nginx/access.log` | `scripts/stream_nginx.sh` | grupo `adm` (Debian/Ubuntu) |
| `ss -tulnp \| grep LISTEN` | `internal/ssh/security.go` | roda sem root; o **nome do processo** só aparece com privilégio |
| `keepalive@openssh.com`, requisição global na sessão de coleta já aberta, a cada `RTT_PROBE_INTERVAL` | `internal/ssh/rtt.go` | nenhum. Não abre conexão nem gera linha no `auth.log` |

### Passo a passo, no host monitorado

```bash
useradd --system --create-home --shell /bin/bash dockkeeper-monitor
usermod -aG docker,adm dockkeeper-monitor

# A chave pública do painel, com o que o painel não usa desligado.
install -d -m 700 -o dockkeeper-monitor -g dockkeeper-monitor /home/dockkeeper-monitor/.ssh
echo 'no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA... painel' \
  > /home/dockkeeper-monitor/.ssh/authorized_keys
chown dockkeeper-monitor:dockkeeper-monitor /home/dockkeeper-monitor/.ssh/authorized_keys
chmod 600 /home/dockkeeper-monitor/.ssh/authorized_keys

# Opcional — só quando os grupos não bastam (família RHEL) ou para validar à mão.
install -m 440 sudoers-dockkeeper-monitor.exemplo /etc/sudoers.d/dockkeeper-monitor
visudo -cf /etc/sudoers.d/dockkeeper-monitor
```

No painel, cadastre (ou edite) o servidor com `user: dockkeeper-monitor`. O padrão do
cadastro continua `root`: mudá-lo quebraria instalação existente que nunca criou
o usuário dedicado.

### `sudo` pelo painel (`SSH_USE_SUDO`)

Com `SSH_USE_SUDO=true` e usuário diferente de `root`, os quatro comandos que
pedem privilégio saem com `sudo -n` e caminho absoluto, exatamente como as
linhas ativas do `sudoers-dockkeeper-monitor.exemplo`:

| Sem `sudo` (padrão) | Com `SSH_USE_SUDO=true` |
|---|---|
| `tail -n 20 -f /var/log/auth.log` | `sudo -n /usr/bin/tail -n 20 -f /var/log/auth.log` |
| `tail -n 0 -F /var/log/auth.log` | `sudo -n /usr/bin/tail -n 0 -F /var/log/auth.log` |
| `tail -n 0 -F /var/log/nginx/access.log` | `sudo -n /usr/bin/tail -n 0 -F /var/log/nginx/access.log` |
| `ss -tulnp \| grep LISTEN` | `sudo -n /usr/bin/ss -tulnp \| grep LISTEN` |

O `-n` faz o `sudo` falhar na hora quando a regra não existe, em vez de pedir
senha numa sessão sem terminal. Por isso a variável vem desligada: em
Debian/Ubuntu os grupos `adm` e `docker` bastam, e ligar sem instalar o sudoers
esvaziaria a tela de Segurança. Os caminhos são `/usr/bin`; em RHEL com `ss` em
`/usr/sbin`, crie um link ou mantenha a variável desligada nesses hosts. Se
`SSH_AUTH_LOG_PATH` apontar para outro arquivo, a linha do sudoers tem de
acompanhar.

### Chave com passphrase e `ssh-agent`

A chave da frota pode ser protegida: `SSH_KEY_PASSPHRASE` a abre no painel. A
alternativa sem segredo em variável de ambiente é `SSH_USE_AGENT=true`, que usa
as chaves do `ssh-agent` apontado por `SSH_AUTH_SOCK`; aí o `SSH_KEY_PATH` fica
opcional. Com os dois configurados, o painel oferece primeiro a chave do arquivo
e depois as do agente.

### Limitações, com honestidade

- **Grupo `docker` equivale a root local.** Quem fala com o socket monta volume
  arbitrário e é root naquele host. O ganho do setup é o raio de explosão — a
  chave deixa de abrir root direto na frota — não isolamento dentro do host.
- **`sudo` é opcional e global.** Sem `SSH_USE_SUDO=true` os comandos viajam
  como na primeira tabela e quem sustenta o setup são os grupos. A variável vale
  para todos os servidores com usuário diferente de `root`; não há escolha por
  servidor.
- **Família RHEL:** o log é `/var/log/secure`, `600 root:root`, sem grupo `adm`.
  As saídas: `SSH_USE_SUDO=true` com a linha de `/var/log/secure` do sudoers de
  exemplo, ACL (`setfacl -m u:dockkeeper-monitor:r /var/log/secure`, reaplicada a cada
  logrotate) ou manter `root` só nesses hosts.
- **Radar de portas:** com `dockkeeper-monitor`, a coluna de processo mostra
  `System/Unknown` para processo de outro dono. Porta e protocolo continuam
  corretos.

## Formato do access log do Nginx

O painel não lê o formato `combined`, que é o padrão do Nginx. O parser
(`parseNginxEntry`, em `backend/internal/ssh/gatilhos.go`) procura o marcador ` to: `
e descarta em silêncio toda linha que não o tenha. Com o formato padrão, a coleta sobe,
o `tail` funciona e nenhuma requisição é contada: a malha fica sem tráfego, a eleição do
balanceador não tem o que comparar e a descoberta de SSL fica vazia.

O formato exigido é este, no bloco `http` do host monitorado:

```nginx
log_format dockkeeper '$remote_addr - $host to: $upstream_addr: $request $status $body_bytes_sent';
access_log /var/log/nginx/access.log dockkeeper;
```

O que o parser tira de cada parte:

| Trecho | Vira | Regra |
|---|---|---|
| `$host`, entre o último ` - ` e ` to: ` | domínio da requisição, usado na descoberta de SSL e no recorte por site | Precisa ser uma palavra só. `$server_name $host` juntos viram um nome com espaço |
| `$upstream_addr`, entre ` to: ` e o primeiro `: ` | upstream da aresta na malha | `-` (resposta do próprio Nginx, sem proxy) vira `Local (Nginx/Cache)` |
| `$request $status ...` | código HTTP | O primeiro número de três dígitos entre 100 e 599, a partir do terceiro campo. 5xx conta para `LB_ERROR_RATIO` |

Uma linha válida:

```
203.0.113.7 - app.exemplo.com.br to: 192.0.2.10:8080: GET /api/pedidos HTTP/1.1 200 512
```

Campos depois de `$body_bytes_sent` são ignorados, então dá para acrescentar
`$request_time` ou `$upstream_response_time` no fim sem quebrar nada. Antes de ` to: `,
o que vale é o último ` - `: um prefixo como `[$time_local] $remote_addr - $remote_user - $host`
também funciona.

Para não mexer no log que outras ferramentas leem (fail2ban, GoAccess, logrotate com
filtros), mantenha o `combined` e grave um segundo arquivo, só para o painel. O Nginx aceita
mais de um `access_log` no mesmo contexto:

```nginx
access_log /var/log/nginx/access.log combined;
access_log /var/log/nginx/dockkeeper.log dockkeeper;
```

E aponte `SSH_NGINX_LOG_PATH=/var/log/nginx/dockkeeper.log` no `.env` do painel. A variável
é global e vale para todos os servidores, então o caminho precisa ser o mesmo em todas as
VPS.

Dois limites conhecidos do parser:

- Quando o Nginx tenta mais de um upstream na mesma requisição, `$upstream_addr` vem como
  `192.0.2.10:8080, 192.0.2.11:8080`, e a linha é contada para esse texto inteiro, como se
  fosse um upstream só.
- Quando um redirecionamento interno troca de grupo, o Nginx separa os grupos com ` : `.
  O parser corta no primeiro `: `, então a requisição é contada para o upstream do primeiro
  grupo, não para o que de fato respondeu.

Para conferir no host, depois de `nginx -t && systemctl reload nginx`:

```bash
tail -n 3 /var/log/nginx/access.log | grep ' to: '
```

Sem saída, o formato ainda não está valendo para esse `server`. Um `access_log` declarado
dentro de um bloco `server` ou `location` sobrepõe o do bloco `http`.

O painel também avisa sozinho. Enquanto acompanha o access log de um host, ele conta a
cada minuto quantas linhas chegaram e quantas o parser reconheceu, e quando menos de 1%
foi reconhecida grava no log:

```
[Nginx] vps-01: 1840 linhas recebidas, 0 reconhecidas; o access log não está no formato exigido (ver docs/operacao.md#formato-do-access-log-do-nginx)
```

O aviso repete a cada minuto enquanto o formato continuar errado, e para quando a
proporção volta a passar de 1%. Minuto sem nenhuma linha não gera aviso.

## O que olhar quando quebra

### O painel não sobe

| Mensagem | Causa |
|---|---|
| `API_TOKEN não definido` | Falta o token. Fail-closed de propósito |
| `Configuração SSH inválida` | Falta `SSH_KNOWN_HOSTS`. Ver [`../backend/deploy/README.md`](../backend/deploy/README.md) |
| `Falha crítica ao conectar no banco` | `DATABASE_URL` errada, ou banco fora |
| `sorry, too many clients` | O teto do pool não cabe no `max_connections`. Ver `DB_MAX_OPEN_CONNS` |
| `migração NNN_nome mudou depois de aplicada` | Um arquivo de migração já aplicado foi editado. Ver [Migrações do banco](#migrações-do-banco) |

Quando sobe, o painel registra a versão (`Iniciando motor DockKeeper 1.0.0...`) e o
endereço em que escuta, montado a partir do `API_ADDR`: `[API] escutando em
http://localhost:8080`. Host vazio, `0.0.0.0` e `[::]` aparecem como `localhost`;
um host explícito, como `127.0.0.1:18080`, aparece como está.

### Uma tela está vazia sem erro

Esta é a classe de falha mais traiçoeira do sistema, e quase sempre é uma destas:

| Tela | Causa provável |
|---|---|
| Segurança (auth.log) | Caminho de log errado para a distribuição. Ver `SSH_AUTH_LOG_PATH` |
| Descoberta de SSL | Nenhum host com o access log acompanhado. O painel só abre o stream quando a sonda do Nginx o encontra ativo, com upstream declarado e log legível pelo usuário SSH, ou quando `collect_nginx` foi ligado à mão no servidor. O estado da sonda (`nginx_estado`) e o motivo aparecem na tela Servidores |
| Malha sem tráfego, ou Descoberta de SSL vazia com o Nginx coletado | Access log no formato `combined`. O sintoma no log do painel é `[Nginx] <host>: X linhas recebidas, Y reconhecidas; o access log não está no formato exigido`. Ver [Formato do access log do Nginx](#formato-do-access-log-do-nginx) |
| Inventário de rede | `DISCOVERY_CIDRS` vazio, ou painel em container sem `network_mode: host` |
| Inventário, numa unidade só | A varredura local se desligou porque a unidade tem coletor registrado. O log diz |

### Host recém-conectado sem amostra

A primeira amostra de métricas por SSH sai cerca de 1 s depois de a sessão abrir:
o script lê `/proc/stat`, espera 1 s e lê de novo, para a CPU da primeira amostra
ser medida sobre uma janela de verdade. As seguintes saem a cada
`SSH_COLLECT_INTERVAL`. Host conectado há mais de alguns segundos sem nenhuma
amostra é problema no script remoto, não espera.

### Métrica parada, host "offline" reportando

Confira `report_interval_sec` do host. A janela de liveness é três vezes o
intervalo, com piso de 30 s — ver [`metricas.md`](metricas.md). Agente antigo que
não informa o intervalo fica no piso, e um agente com `AGENT_INTERVAL=60` contra
piso fixo apareceria sempre offline.

### Tela de tempo real parada atrás de proxy

`proxy_buffering off` faltando no nginx. Ele segura os eventos do SSE e a tela
fica parada **sem erro nenhum aparecer**. Ver
[`../backend/deploy/README.md`](../backend/deploy/README.md).

### Todo domínio ficou vermelho de uma vez

Esperado, se a instalação usa CA interna. A verificação de SSL passou a conferir
cadeia e hostname de verdade — antes só olhava a data de validade. Popule
`SSL_EXTRA_CA` com o bundle das CAs internas.

Certificado autoassinado continua vermelho, e corretamente: é a tela existir para
detectar isso.

## Relógio sincronizado

O painel compara horários o tempo todo, e quase nunca com uma hora que veio de fora:
amostra por SSH e push do agente são gravadas com o relógio do painel, e as janelas são
calculadas ora no processo (`time.Now`), ora no banco (`NOW()`). Por isso a máquina do
painel e a do Postgres precisam do mesmo relógio, com NTP (`chrony` ou
`systemd-timesyncd`). Onde a diferença pesa:

| Onde | Efeito de relógio divergente |
|---|---|
| Janela de "online" e dados ao vivo | A amostra é gravada com a hora do painel e a janela é conferida com `NOW()` do banco. Painel atrasado em relação ao banco faz host ativo parecer offline e sumir da malha e do ao vivo |
| Retenção | O corte de cada poda é `agora` menos o prazo, pelo relógio do painel. Um relógio adiantado poda antes da hora |
| Tendência horária | O rollup fecha a hora por `date_trunc('hour', NOW())` no banco |
| Alertas | Duração mínima de regra, `ALERT_COOLDOWN`, backoff de entrega, `ALERT_RESUME_HOURS` e o atraso da fila são medidos pelo relógio do painel contra horários gravados |
| Sessão, convite e ticket | `SESSION_TTL`, a validade de 24 h do convite e os 30 s do ticket de SSE |
| Telemetria SNMP | É a única gravada com a hora do coletor (`collected_at`). Coletor mais de 5 min adiantado é ignorado e vale a hora do painel; coletor atrasado grava no passado, e uma leitura mais velha que `NETWORK_METRIC_RETENTION` já nasce podável |

Os hosts monitorados não precisam estar sincronizados com o painel para as métricas,
mas vale sincronizá-los também: as linhas do `auth.log` e do access log do Nginx trazem no
texto a hora do host, e o painel as grava com a própria hora. Com relógios divergentes as
duas não batem na hora de investigar um incidente.

## Uma instância só

O painel é feito para rodar em **uma instância**. Subir duas contra o mesmo banco
duplica o que é por processo:

- a coleta SSH roda em dobro, e cada amostra vira duas linhas;
- o motor de regras avalia duas vezes (a fila de alerta ainda desduplica pela
  reserva, mas o cooldown é contado por processo em memória);
- o ticket de SSE emitido numa instância é recusado na outra;
- o limite de login e o de ingestão contam separado em cada processo.

Para ter duas, faltaria: eleger líder com `pg_try_advisory_lock` para coleta e
workers, mover ticket e limitadores para o banco, e dar nome de instância aos
contadores. Nada disso está feito, e o compose sobe um processo só de propósito.

## Migrações do banco

O esquema é aplicado por arquivos SQL numerados, embutidos no binário
(`backend/internal/database/migracoes/`), e não mais pelo `AutoMigrate` (ADR 012).

**Conferir a versão:**

```sql
SELECT versao, nome, aplicada_em FROM schema_migrations ORDER BY versao;
SELECT tabela, motivo, linhas FROM migracao_limpeza ORDER BY id;
```

A segunda consulta mostra quantas linhas órfãs cada migração apagou; o mesmo sai
no log do boot.

**Antes do primeiro boot com o migrador, faça backup.** A migração `002` apaga
linha órfã (credencial e convite de unidade que não existe mais, concessão de
usuário apagado, estado de regra sem regra, marcador de planta sem planta e
painel sem dono):

```bash
pg_dump -U postgres dockkeeper > dockkeeper-antes-das-migracoes.sql
```

Para ver **quanto** seria apagado, sem apagar:

```sql
SELECT 'device_credentials' AS tabela, count(*) FROM device_credentials c
  WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = c.site_id)
UNION ALL SELECT 'enrollment_tokens', count(*) FROM enrollment_tokens t
  WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = t.site_id)
UNION ALL SELECT 'user_site_accesses', count(*) FROM user_site_accesses a
  WHERE (a.site_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = a.site_id))
     OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id)
UNION ALL SELECT 'alert_states', count(*) FROM alert_states st
  WHERE NOT EXISTS (SELECT 1 FROM alert_rules r WHERE r.id = st.rule_id)
UNION ALL SELECT 'floor_plan_pins', count(*) FROM floor_plan_pins p
  WHERE NOT EXISTS (SELECT 1 FROM floor_plans f WHERE f.id = p.plan_id)
UNION ALL SELECT 'dashboards', count(*) FROM dashboards d
  WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = d.owner_user_id);
```

Depois de migrar, `SELECT * FROM migracao_limpeza` mostra o que foi apagado de fato.

**Criar uma migração:**

1. Crie `backend/internal/database/migracoes/NNN_nome.sql` com o próximo número.
   O arquivo é embutido no binário, então basta compilar.
2. Escreva SQL puro. A migração roda inteira numa transação; se qualquer comando
   falhar, nada dela é aplicado.
3. Se a mudança mexe em dado (coluna nova obrigatória, enum novo), limpe ou
   normalize antes de criar a restrição, e grave a contagem em `migracao_limpeza`
   como a 002 faz.
4. Rode a suíte contra um banco vazio: `go test ./internal/database/` cria bancos
   descartáveis e aplica tudo do zero.

**Nunca edite uma migração já aplicada.** O migrador guarda o hash do arquivo e
recusa subir se ele mudar, dizendo qual versão foi editada. Corrija com uma
migração nova. Isso vale também para a `001_baseline`: ela roda em todo boot por ser
convergente, mas o hash gravado só é trocado quando o banco guarda o hash legado da
adoção do `AutoMigrate` (ver o [ADR 012](adr/012-migracoes-versionadas-em-sql.md)).

**Banco antigo, criado pelo `AutoMigrate`:** na primeira subida a `001_baseline` é
adotada sem recriar nada, e só as seguintes rodam. Não é preciso recriar o banco.

**Duas instâncias subindo juntas:** um `pg_advisory_lock` serializa; a segunda
espera e encontra tudo aplicado.

`DB_AUTOMIGRATE` foi removido: o esquema sobe sempre pelas migrações versionadas. A variável
ligada é ignorada, com aviso no log do boot (ADR 012).

## Comportamento com o banco indisponível

Assimétrico de propósito, e vale conhecer antes do incidente:

| Componente | Comportamento | Por quê |
|---|---|---|
| Sessão | Falha **fechada**: recusa autenticar | Não conceder acesso sem poder verificar |
| Auditoria | Falha **aberta**: registra o erro no log e segue | O painel é a ferramenta de quem apaga incêndio |
| Cooldown de alerta | Falha **aberta**: notifica | Alerta duplicado incomoda, alerta perdido mata |
| Estado de duração de alerta | Segura o disparo de regra com duração; **nenhuma** recuperação é anunciada | Nunca tranquilizar sem evidência |

## Log e contadores

O log sai em JSON (`log/slog`), um objeto por linha, com `level`, `msg` e
`componente` (o prefixo `[Alert]`, `[RealTime]`, `[Migração]` vira campo).
`LOG_LEVEL` escolhe o mínimo: `debug`, `info` (padrão), `warn` ou `error`.

`GET /metrics` devolve os contadores do processo em texto simples:

```
dockkeeper_alertas_descartados 0
dockkeeper_alertas_enfileirados 12
dockkeeper_alertas_entregues 11
dockkeeper_alertas_falhos 0
dockkeeper_alertas_fila_atraso_seg null
dockkeeper_alertas_na_fila 0
dockkeeper_alertas_sem_canal 0
dockkeeper_logs_descartados 0
dockkeeper_migracoes_aplicadas 4
dockkeeper_panicos_recuperados 0
dockkeeper_reconexoes_ssh 3
dockkeeper_sessoes_ssh_abertas 1
```

`dockkeeper_alertas_na_fila` e `dockkeeper_alertas_fila_atraso_seg` são medidos a
cada ciclo do despachante (5 s): quantos alertas estão em `pendente` com a próxima
tentativa já vencida, e há quantos segundos o mais antigo deles espera (`null`
com a fila vazia).

O `/readyz` diz o que está degradado sem derrubar a prontidão: canal de alerta
degradado, alerta cuja entrega falhou, ou linha de log descartada pela fila. O
status HTTP continua dependendo só do banco, porque é ele que decide se o painel
consegue servir.

### Fila de alertas atrasada

O despachante entrega até 10 alertas a cada 5 s. Quando a fila passa de 50
pendentes, ou quando o mais antigo espera 2 min ou mais, o log registra:

```
[Alert] aviso: fila de alertas atrasada: 73 pendente(s), o mais antigo espera há 140 s; o despacho entrega até 10 a cada 5s
```

O aviso sai na hora em que a fila atrasa e se repete a cada 5 min enquanto ela
continuar atrasada. Quando volta ao normal, sai uma linha
`[Alert] fila de alertas em dia de novo: N pendente(s)`. O mesmo estado aparece em
`fila_pendente` e `fila_atraso_seg` de `GET /api/alerts/summary`, recortado pela
unidade de quem pergunta. Fila atrasada costuma ser rajada de alertas maior que a
vazão do despacho ou canal lento respondendo perto do prazo; canal fora do ar
aparece antes como entrega `falhou`.

### Alerta repetido depois de um restart

A entrega é **ao menos uma vez**. Se o painel cair entre o envio aceito pelo
Telegram e a gravação do sucesso, o alerta sai de novo quando a reserva vencer.
Preferimos repetir a perder (ADR 011).

### Retenção da fila

`ALERT_RETENTION_DAYS` (padrão 90) poda alerta antigo em lote, junto com as
demais tabelas. Alerta `open` **nunca** é podado por idade: some só depois de
alguém reconhecer ou resolver.

## Limite por consulta e prazo de escrita

Toda consulta carrega `statement_timeout` (`DB_STATEMENT_TIMEOUT`, padrão 15 s),
posto no DSN: consulta travada morre sozinha em vez de segurar uma das 20
conexões do pool até o cliente desistir. As rotas de leitura passam o contexto do
pedido para o banco (`database.From(r.Context())`), então fechar a aba cancela a
consulta.

O servidor HTTP ganhou `WriteTimeout` de 60 s. Os streams de SSE **limpam esse
prazo** por conexão (`http.NewResponseController`), porque um stream de log fica
aberto por horas de propósito; o resto das rotas continua com prazo.

## Pânico numa rotina de fundo

Toda goroutine de fundo roda embrulhada pelo `internal/safego`: coleta SSH (métricas,
nginx e vigia do `auth.log`), motor de regras, escritor e poda do logstore, rollup de
tendência, retenção, vigia de SSL, varredura de rede e a revalidação do canal de alerta.

Antes, um pânico em qualquer uma delas derrubava o processo inteiro, e monitoramento e
alertas paravam juntos. Agora o pânico é recuperado, registrado com o nome da rotina e a
pilha completa (`[safego] rotina "ssh:metricas:host" entrou em pânico e será reiniciada`),
e a rotina volta sozinha, com espera de 1 s dobrando até o teto de 1 min. A espera volta
para 1 s quando a execução anterior durou pelo menos 1 min, para não punir um problema
passageiro.

O que continua encerrando a rotina, de propósito: retorno normal da função (é o caminho
do desligamento) e cancelamento do contexto.

Pânico repetido no log é sinal de defeito, não de ruído: a linha traz o nome da rotina
justamente para achar o pacote culpado.

O detalhe de cada decisão está nos [ADRs](adr/).

## Log com o banco fora do ar

O escritor do logstore grava em lote. Quando o lote falha, ele separa dois casos:

- **Falha de conexão** (o ping ao banco não volta): o lote inteiro é tentado de novo, com
  espera de 1 s dobrando até 30 s, em no máximo 6 tentativas, preservando a ordem das linhas.
  Não cai para gravação linha a linha, que com o banco fora viraria 200 INSERTs presos.
  Esgotadas as tentativas, as linhas do lote entram no contador de descarte.
- **Falha de dado** (o banco responde recusando a linha): a gravação vira linha a linha, para
  isolar a linha ruim sem perder as vizinhas.

A fila tem 10 mil linhas. Cheia, a linha nova é descartada em vez de travar o stream SSE que a
produziu. O total descartado sai em `logstore.Descartadas()`, exposto no corpo do `/readyz` como
`logs_descartados`, e o log de aviso sai no máximo uma vez por minuto.

A fila vive só na memória do processo. No desligamento por `SIGTERM` ou `SIGINT` o painel
drena a fila e grava o que restou antes de sair. Num encerramento abrupto (`kill -9`, falta de
memória, queda da máquina) as linhas ainda na fila, até 10 mil mais o lote em montagem, se
perdem sem entrar em `logs_descartados`. O stream ao vivo não é afetado; o que falta é a
busca de logs daquele intervalo.

## Painel sem canal de alerta

Sem `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, o painel continua detectando incidente e
gravando o alerta, mas **não existe para onde entregar**. O estado de entrega desses alertas é
`sem_canal`, nunca `enviado`: dizer "enviado" sem canal era mentira, e foi por isso que a fila
persistida existe.

O que o operador vê:

| Onde | O que aparece |
|---|---|
| Tela de Alertas | O alerta fica aberto, com entrega `sem_canal` |
| `/readyz` | `alertas: desligado`, `alertas_sem_canal: N` e o motivo em `degradado` |
| `/metrics` | `dockkeeper_alertas_sem_canal` |

O que fazer: configurar um canal (`TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, `ALERT_WEBHOOK_URL`
ou o ntfy). No primeiro ciclo do despachante com algum canal ativo, ele **retoma** sozinho os
alertas presos que ainda estão abertos e foram vistos (`last_seen_at`) nas últimas
`ALERT_RESUME_HOURS` (padrão 24), e marca como `dispensado` os que ficaram fora dessa janela. Um
incidente que começou há uma semana e continua acontecendo hoje é retomado; um que parou há uma
semana é ruído, e o alerta continua visível na tela de qualquer jeito. Reconhecer o alerta na
tela também dispensa a entrega, e o aviso de degradação some no mesmo instante.

Enquanto não há canal, o incidente vivo reaproveita a própria linha, então ele não vira uma linha
nova a cada ciclo do motor de regras. O que mudou: alerta preso **sem sinal de vida** há mais de
`ALERT_RESUME_HOURS`, ou já resolvido, não cala mais a chave. Antes, dois dias sem Telegram
bastavam para aquele servidor nunca mais alertar.

## Endereço recusado na auditoria

A linha `server.address_refused` aparece quando um dispositivo declara um endereço que já é de
outro servidor. O detalhe traz o endereço, o nome e a unidade do dono, e o campo `origem` diz se
quem declarou é `ssh` ou `agent`.

| O que aconteceu | Como reconhecer | O que fazer |
|---|---|---|
| Troca de IP por DHCP entre estações | Dono é outro `agent`, e a linha não se repete depois de 15 min | Nada: a janela passa e o endereço muda de dona sozinho |
| A mesma máquina cadastrada duas vezes | Dono é um servidor SSH e quem declara é o agente instalado nela | Escolha um dos dois cadastros e remova o outro |
| IP flutuante entre dois hosts (VIP de failover) | A linha aparece a cada virada | Associe o VIP como alias manual ao host que deve exibi-lo |
| Dispositivo declarando o IP de uma VPS sem motivo | Dono é um servidor SSH que não tem relação com a estação | Trate como credencial comprometida: revogue o dispositivo em `/dispositivos` |

A recusa não derruba a coleta: a métrica do envio é gravada e só o endereço alheio fica de
fora. A mesma recusa entra na auditoria no máximo uma vez por hora por servidor e endereço, e
o log do processo registra quando um envio passa de 32 endereços.

## Compose: o uid do dono e os segredos

A imagem cria o usuário `dockkeeper` (uid 10001), mas a chave SSH e o `known_hosts` no host são
600 do seu usuário, normalmente uid 1000. Container com uid diferente não lê arquivo 600, e o
boot morria em `Configuração SSH inválida: ... permission denied`, com o backend em restart
loop. Afrouxar a permissão da chave privada para resolver isso seria trocar um problema de
operação por um de segurança.

Por isso o serviço `backend` roda com o **uid do host**:

```yaml
user: "${DOCKKEEPER_UID:-1000}:${DOCKKEEPER_GID:-1000}"
```

Se o seu usuário não for 1000, ponha `DOCKKEEPER_UID` e `DOCKKEEPER_GID` no `.env` com a saída
de `id -u` e `id -g`. Os segredos continuam 600 no host e chegam somente leitura em
`/run/secrets`.

### As variáveis do `.env` dentro do container

Até 19/09/2026 o compose repassava ao backend 11 variáveis escolhidas a dedo, e o container não
tem `.env` para o `godotenv` carregar. As outras 65 morriam em silêncio: quem ligava
`SSL_FORBID_PRIVATE_TARGETS`, `SSH_USE_SUDO`, `SESSION_TTL`, os limites de login, a descoberta de
rede ou qualquer retenção no `.env` e subia por container não tinha ligado nada, sem aviso.

O serviço passou a receber o `.env` inteiro por `env_file`. O compose ainda fixa as poucas que
dentro do container precisam de outro valor (a lista está em `docs/configuracao.md`), e o que
está em `environment:` vence o `env_file`. Para conferir o que o processo enxerga:

```bash
docker compose exec backend env | sort
.github/scripts/confere-env-compose.sh
```

Duas ressalvas de container: `SSH_USE_AGENT` não funciona sem montar o socket do agente, e a
descoberta de rede (`DISCOVERY_CIDRS`) varre a partir da rede do container, então a tabela ARP
vem vazia e o MAC não aparece.

### O painel só escuta na própria máquina

O compose publica o painel em `127.0.0.1:8081`. O nginx do container fala HTTP puro, então
publicar em `0.0.0.0` faria senha e token de sessão trafegarem em claro na rede. Para abrir o
painel a outras máquinas, ponha um proxy com TLS na frente (Caddy, Traefik, nginx do host) e só
então defina `PANEL_BIND` no `.env`. O nginx do painel aceita corpo de até 10 MB em `/api/`,
acima dos 8 MB de planta e dos 4 MB de inventário que o backend admite; sem isso o proxy cortava
em 1 MB com um 413 que não vinha do painel.

### O diretório de dados

O volume `floorplans` nasce `root:root` quando o Docker o cria, então o upload de planta baixa
falharia por permissão mesmo com o boot correto. O serviço `prepara-dados` roda uma vez antes
do backend, ajusta o dono de `/app/data` para o uid configurado e sai; o backend só sobe depois
dele (`service_completed_successfully`).

**Quem já tem o volume com dado não precisa migrar nada:** o `prepara-dados` faz `chown -R` no
que já existe, preservando os arquivos. Conferir depois de subir:

```bash
docker compose exec backend ls -ln /app/data/floorplans
```
