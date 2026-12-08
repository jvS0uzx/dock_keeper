# Changelog

Mudanças relevantes do DockKeeper, no formato
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

As versões seguem o [Versionamento Semântico](https://semver.org/lang/pt-BR/).
A 1.0.0 é a primeira versão numerada, a mesma no painel, no agente de estação e
no [coletor](https://github.com/jvS0uzx/dockkeeper_collector). As seções datadas
abaixo dela são o histórico de entregas na `main` antes da numeração.

## [Não lançado]

### Adicionado

- Menu lateral com seções que abrem e fecham. A seção da tela atual fica
  aberta, e a escolha é guardada no navegador.
- Botões "Ver tudo" e "1:1" no diagrama do esquema.
- Contagem de estações sem coleta, à parte dos servidores, na Visão geral e no
  Monitor.
- Migração 021: índice único parcial `uq_alerts_key_vivo` em `alerts(key)` para
  linhas fora de `resolved`. Antes de criar o índice, fecha as duplicatas vivas
  (fica a de maior id) e registra a contagem em `migracao_limpeza`.
- Migração 022: alerta reconhecido com entrega `sem_canal` passa a `dispensado`,
  no alerta e nas linhas de `alert_deliveries`.
- Severidade `high` aparece como "Alta" na tela de Alertas, com cor própria
  (`--color-high`, `.badge-high`) e opção no filtro.
- Tela Visão geral (`/visao-geral`), a nova tela inicial: alertas abertos por
  severidade, servidores sem coleta (estações ficam de fora), containers parados
  com alerta aberto e certificados válidos que vencem em até 30 dias. Cada número
  abre a tela de destino já filtrada, com a mesma contagem; cada bloco mostra o
  erro só da sua fonte; com tudo em ordem, a tela diz que nada está fora do
  normal. Sem rota nova no backend.
- Filtro de chegada em Monitor (`?filtro=sem-coleta`), Containers
  (`?filtro=parados-com-alerta`) e SSL & Domínios (`?filtro=vencem-em-30-dias`),
  e Alertas aceita `?severidade=`. Uma etiqueta mostra o filtro e a contagem, e
  "Mostrar todos" tira o filtro da tela e da URL.
- Coluna Servidor em Containers.
- Diagrama do esquema com zoom e arrasto: abre enquadrado, a roda aproxima e
  afasta no ponto do cursor, o arrasto desloca, o duplo clique no fundo volta ao
  ajuste, e há os botões Aproximar, Afastar e Ajustar ao desenho.

### Mudado

- Visual do painel refeito pelos estilos compartilhados: botões em pílula,
  superfícies com sombra e luz, tabelas sem linhas divisórias, rótulos sem
  caixa alta e texto com contraste AA. Transições só em `transform`, e tudo
  parado com movimento reduzido. Sem dependência nova.
- O diagrama do esquema abre em tamanho de leitura (texto de 11 px ou mais), a
  partir do começo do desenho; enquadrar tudo passou para o botão "Ver tudo",
  que substitui "Ajustar ao desenho".
- O Monitor mostra "servidores online" e "servidores sem coleta" sem contar
  estações, os mesmos números da Visão geral.
- SSL & Domínios chama de "Expirando" o certificado válido com até 30 dias
  (antes, 14), a mesma conta da Visão geral.
- A coleta (`stream_metrics.sh`) manda `docker_ok`, verdadeiro só quando o
  `docker ps -a` saiu com 0, e a inspeção traz `exit_code` e `restart_policy`.
- A vigia de containers decide pelo nome: estado fora de `running` só abre
  `container_down` na 3ª amostra seguida; `exited` com código 0 e política `no`
  ou vazia é job concluído e não alerta; `unhealthy` só abre depois de 3 minutos
  seguidos; amostra com `docker_ok` falso não abre, não fecha e não mexe em
  contagem.
- `Enqueue` grava com `INSERT ... ON CONFLICT DO NOTHING` contra o índice
  `uq_alerts_key_vivo`; quem perde a corrida renotifica o incidente vivo.
- A retomada de alertas presos sem canal vale para qualquer canal ativo
  (webhook e ntfy incluídos), não só o Telegram. Preso fora de
  `ALERT_RESUME_HOURS` vira `dispensado`.
- Reconhecer um alerta `sem_canal` dispensa a entrega e desconta o medidor
  `dockkeeper_alertas_sem_canal`. Alerta reconhecido ainda `pendente` que o
  despachante encontra sem canal vira `dispensado`, não `sem_canal`; o aviso de degradação relê o `/api/readyz` no
  reconhecimento e a cada 5 s enquanto estiver visível.
- Login recusado grava na auditoria o usuário tentado (`target_type=user`,
  `target_label`), inclusive na recusa por limite. A auditoria troca byte nulo e
  UTF-8 inválido por U+FFFD e corta texto por caractere.
- Log de container aberto com `--timestamps`: `log_entries.timestamp` passa a ser
  o carimbo do Docker, não o instante de recebimento. A tela continua recebendo
  as 100 últimas linhas, sem o carimbo.
- A malha deixa de fora, em nós e arestas, o servidor marcado fora do
  balanceador.
- `docs/configuracao.md` e `.env.example` passam a trazer os padrões da eleição
  da malha que o código usa: `MALHA_ELEICAO_INTERVAL=1m`,
  `MALHA_MARGEM_TROCA_PCT=25`, `MALHA_CICLOS_TROCA=2`.
- O menu deixa de alternar entre os painéis "Infra / Dev" e "Suporte TI" e
  passa a ter quatro seções: Operação, Infraestrutura, Investigação e
  Administração. Alertas, Gráficos e Logs & Segurança ganham abas internas
  (Alertas e Regras; Painéis e Histórico; Busca de logs e Portas e acessos), cada
  uma com o caminho de antes. "Dashboard Geral" passa a se chamar Monitor. A
  escolha de painel no `localStorage` (`dockkeeper.panel`) deixa de ser lida.
- O seletor de unidade aparece só nas telas que filtram por unidade, e a escolha
  se mantém ao trocar de tela. Monitor, Containers e SSL & Domínios passam a
  filtrar pela unidade escolhida.
- Bancos de Dados mostra uma linha por base, com base, motor, instância, papel,
  estado e tamanho. Instância sem base visível continua com uma linha.
- Em Servidores, o nome é a primeira coluna e fica fixo na rolagem lateral.

### Corrigido

- Menu lateral mudava de altura ao entrar em tela sem filtro de unidade: a lista
  saltava e sobrava um vão abaixo de "Auditoria". O espaço do seletor agora fica
  reservado.
- O painel subido pelo Docker Compose não fazia login: a imagem gravava `/api` como base e as chamadas já levam `/api`, resultando em `/api/api/...`.
- `container_down` de container removido do host fecha sozinho, com
  `[INFO] Container <nome> foi removido de <host>`, na primeira rodada do
  `docker ps -a` com `docker_ok` verdadeiro que não lista ele, inclusive quando
  a lista vem vazia. Antes, o alerta de container que deixava de existir (os
  temporários `<12 hex>_<nome>` do Compose, por exemplo) ficava `open` para
  sempre. Rodada com `docker ps` falhando não fecha nada. O estado de reinícios
  do container removido também é descartado.
- Inspeção de containers no Docker 29: o template usa `.ID` e não cai mais no
  mapa cru, onde `.State.Health` falhava e sumiam da inspeção os containers sem
  healthcheck.
- Alerta falso de container recriado pelo Compose, de job que terminou com
  sucesso e de healthcheck que oscila por poucos segundos.
- 50 aberturas simultâneas do mesmo alerta deixam 1 linha aberta.
- Alerta reconhecido sem canal não prende mais o aviso de degradação.
- Login com byte nulo no usuário responde 401 e conta no limite de tentativas,
  em vez de 500. O limitador reserva a tentativa antes de conferir a senha: uma
  rajada paralela confere no máximo `LOGIN_RATE_MAX_USER` senhas. Erro interno
  devolve a reserva; login certo zera a conta e não conta para o IP.
- Administrador não desativa nem apaga a própria conta (409), e a tela de
  Usuários não oferece as duas ações na linha de quem está logado.
- Escritas concorrentes: sempre sobra 1 administrador global ativo; dois
  cadastros não ficam com o mesmo endereço; username e e-mail de usuários
  diferentes não se cruzam; o limite de 20 painéis vale em paralelo; unidade não
  é apagada enquanto um dispositivo se inscreve nela.
- Log de container aberto várias vezes grava cada linha uma vez.
- Container renomeado aparece com o nome novo na coleta seguinte, inclusive
  depois de reconectar; antes, a reconexão criava uma segunda linha em
  `containers`.
- Sonda de PostgreSQL em container usa o `POSTGRES_USER` do próprio container
  (e `-d postgres` na sonda de instância), em vez de fixar `-U postgres`.
- `.env` é carregado antes de configurar o log, e nenhuma variável de ambiente
  é lida na inicialização de pacote: `LOG_LEVEL`, `TREND_RETENTION_DAYS`,
  `HOST_RETENTION_DAYS` e `LOGIN_RATE_MAX_KEYS` definidos só no `.env` passam a
  valer fora do Compose.
- Erro da API aparece nas telas com o texto do campo `error`, sem JSON.
- O rodapé do menu mostra a versão do deploy: o estágio de build do frontend
  recebe `VERSAO`.
- Gráfico de disco em 7 dias mostra a data no eixo, e gráficos de 3 a 7 dias não
  repetem a mesma data em marcas vizinhas.
- Uma chave de alerta não fica mais com duas linhas abertas. Quando o incidente
  passa de `ALERT_RESUME_HOURS` sem sinal de vida e volta, a linha nova é criada
  e a antiga vira `resolved` na mesma transação, com `resolved_at` no seu
  `last_seen_at` e sem mensagem de recuperação. Na subida, o despachante fecha
  da mesma forma as duplicatas já gravadas e deixa aberta só a linha mais
  recente de cada chave.
- Recriação pelo Compose não abre mais `container_down` falso. Container em
  `created` só alerta a partir da 3ª amostra seguida no mesmo estado; sair de
  `created` ou sumir do `docker ps` zera a contagem. Os temporários
  `<12 hex>_<nome>` que o `docker compose up` cria passavam por `created` e
  abriam alerta na primeira amostra.

## [1.0.0] - 2026-10-04

Primeira versão numerada. Reúne o que foi entregue desde 2026-09-10.

### Adicionado

- Versão 1.0.0 injetada por `-ldflags` no painel (`internal/versao`) e no agente
  (`main.Version`); sem ela o binário se declara `dev`. O compose repassa
  `DOCKKEEPER_VERSAO` para as imagens, a versão sai no log de subida e no campo
  `versao` do `/readyz` e do `/api/readyz`, só para requisição autenticada.
- Contrato de ingestão versionado: campo `schema` (valor 1) em
  `/api/ingest/metrics`, `/api/ingest/inventory` e
  `/api/ingest/network-metrics`. Nas duas primeiras, ausente ou 0 continua
  aceito; outro valor recebe 400 `schema N não suportado; este painel aceita 1`.
- Telemetria SNMP de interfaces (D1): `POST /api/ingest/network-metrics`,
  migração 020, `GET /api/network/hosts/{id}/interfaces`,
  `GET /api/network/interfaces/{id}/serie`, abas Resumo e Interfaces no painel
  lateral do host de rede, `NETWORK_METRIC_RETENTION` e ADR 015.
- Sonda de bancos com interruptor por servidor (`collect_bancos`, ligado por
  padrão, migração 018) e inventário de MySQL e MariaDB no host e em container
  (`probe_mysql.sh`, migração 019, `MYSQL_PROBE_INTERVAL`, `SSH_MYSQL_CMD`).
- Tela Bancos com faixa de resumo, três filtros, tabela de cinco colunas e painel
  lateral com Identificação, Configuração e Bases.
- Alertas com fila persistida, entrega por canal (Telegram, webhook e ntfy), alvo
  estruturado, ciclo de vida com renotificação e estados `sem_canal` e
  `dispensado`; tela de Alertas com reconhecer e resolver.
- Sinal de fila de alertas atrasada: aviso no log acima de 50 pendentes ou com o
  mais antigo esperando 2 min, os contadores `dockkeeper_alertas_na_fila` e
  `dockkeeper_alertas_fila_atraso_seg`, e `fila_pendente` e `fila_atraso_seg` em
  `GET /api/alerts/summary`.
- Poda das anotações de painel com `ANNOTATION_RETENTION_DAYS` (padrão 365; 0
  desliga).
- Aviso no log quando o access log do Nginx não está no formato exigido:
  `[Nginx] <host>: X linhas recebidas, Y reconhecidas; ...`.
- Descoberta do Nginx por sonda (`probe_nginx.sh`), eleição do balanceador
  principal por tráfego e `collect_nginx` como sobreposição manual (ADR 014).
- Migrações SQL versionadas e embutidas no binário, com hash conferido e
  `pg_advisory_lock` (ADR 012).
- Log em JSON, contadores em `/metrics`, `/readyz` declarando degradação e
  `/api/readyz` para a interface.
- Tela de Dispositivos: emitir convite de uso único, listar credenciais e revogar.
- Taxa de rede por host (`net_rx_bps` e `net_tx_bps`, em bytes por segundo) no
  script de coleta, no agente, na tendência horária, no histórico e em
  `/api/metrics/live`. Interfaces `lo`, `veth`, `docker`, `br-` e `virbr` ficam
  fora da soma.
- Motor de regras aceita `temperature`, `net_rx` e `net_tx`. Amostra sem medição
  não dispara nem conta como zero.
- Alertas sem regra: força bruta no `auth.log` por IP de origem, upstream do nginx
  com proporção alta de 5xx, e stream do nginx caído.
- `GET /readyz`, que consulta o banco. O `/healthz` continua só liveness.
- Reconexão SSH com backoff exponencial e variação aleatória, com teto em
  `SSH_RECONNECT_MAX`.
- `SSH_USE_SUDO`, `SSH_KEY_PASSPHRASE` e `SSH_USE_AGENT` para rodar a coleta com
  usuário sem root, chave protegida ou `ssh-agent`.
- Limite de sessões SSH sob demanda por servidor (`SSH_MAX_SESSIONS_PER_HOST`).
- `ALERT_COOLDOWN`, `SESSION_TTL` e `HOST_OFFLINE_AFTER` configuráveis.
- `POST /api/users` aceita `"active"`.
- Testes que barram comentário em código no backend e no frontend.
- `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md` e este arquivo.
- ADR 009, sobre o token compartilhado de ingestão.
- Teste opcional da sonda de MySQL e MariaDB contra containers reais
  (`TESTE_MYSQL_REAL=1`).
- Dependabot semanal para Go, npm, GitHub Actions e Docker.

### Alterado

- **Incompatível:** identificadores de runtime renomeados de `vd` para
  `dockkeeper`: serviços `dockkeeper-agent` e `dockkeeper-collector`, arquivos em
  `/etc/dockkeeper-*.env` e `/var/lib/dockkeeper-*`, usuário
  `dockkeeper-monitor` e banco padrão `dockkeeper`. Estação já instalada precisa
  ser reinstalada.
- **Incompatível:** o `X-Agent-Token` compartilhado só é aceito com
  `ALLOW_LEGACY_INGEST_TOKEN=true`. Desligado, recebe 401 com a instrução de usar
  o convite, e a recusa fica na auditoria com o IP de origem.
- **Incompatível:** o `API_TOKEN` é somente leitura sem
  `API_TOKEN_ALLOW_WRITE=true`.
- **Incompatível:** `DB_AUTOMIGRATE` foi removido; ligado, é ignorado com aviso.
  O primeiro boot aplica migrações que apagam linha órfã: faça `pg_dump` antes.
- A poda de retenção não tem mais teto por ciclo (ED-05): repete lotes de 5000
  linhas, com pausa de 100 ms entre eles, até esvaziar o que venceu, e é
  cancelada no desligamento.
- A poda tira também a interface SNMP que deixou de vir no envio, depois de
  `NETWORK_METRIC_RETENTION` sem ser vista e sem leitura restante.
- A telemetria SNMP aceita lote parcial: dispositivo com IP inválido é descartado
  e contado em `rejeitados`, e `in_bps`/`out_bps` negativos viram `NULL`. O 400
  ficou para JSON inválido e `schema` diferente de 1.
- `SSH_KEEPALIVE_MAX_MISSES` e `RTT_PROBE_INTERVAL` passam a valer também nos
  streams de logs de container, do `auth.log` (SSE e vigia) e do Nginx.
- A aresta da malha segue a mesma convenção no painel e na tela do Nginx:
  tracejado `4 4` para parada, `5 5` para potencial e contínua animada para
  ativa.
- O `go.mod` aponta o módulo do coletor para um commit que existe no GitHub
  (`098b88d`); o anterior tinha sido apagado por reescrita de histórico.
- `pgx` 5.11, com o espaço do `statement_timeout` no DSN codificado como `%20`.
- Imagens sobre `alpine:3.24` e `nginx:1.30-alpine`; `engines.node` `>=22` no
  frontend.
- CI em `ubuntu-24.04`, com `actions/checkout`, `setup-go` e `setup-node` em
  versões que rodam em Node 24, fixadas por SHA, e `-timeout 25m` na suíte Go.
- Testes do backend falham sem banco quando `TEST_EXIGE_BANCO=1` (ligado no CI),
  e cada pacote cria o próprio banco descartável a partir do `DATABASE_URL`.
- Linhas de log vão para o banco em lote, e o stream ao vivo não espera mais o
  banco.
- Agente de estação encerra limpo no SIGTERM e distingue credencial recusada de
  falha de rede.

### Corrigido

- Painéis laterais e modais de Inventário de Rede, Bancos e Containers paravam
  na altura do conteúdo da tela: a animação de entrada deixava `transform`
  aplicado no contêiner e prendia os elementos `fixed` a ele.
- Envio concorrente do agente sem `machine_id` duplicava o servidor (ED-15): a
  busca e a criação rodam numa transação com `pg_advisory_xact_lock` pelo nome
  do host.
- A primeira amostra de métricas por SSH sai cerca de 1 s depois de conectar, com
  a CPU calculada sobre uma janela de 1 s, em vez de esperar um intervalo inteiro
  ou medir microssegundos.
- O log de subida mostra a URL de escuta a partir do host de `API_ADDR`
  (`0.0.0.0` e `[::]` aparecem como `localhost`), em vez de
  `http://localhost127.0.0.1:18080`.
- O baseline das migrações só troca de hash no banco adotado do `AutoMigrate`;
  qualquer outra edição da `001` recusa o boot.
- Sonda de MySQL e MariaDB corrigida contra bancos reais: host só com o cliente
  `mariadb`, conexões por base só com o privilégio `PROCESS`, container sem `sh`
  ou sem cliente com o motivo vazio, container pausado ou reiniciando como
  `inativo`, senha do root lida de `*_ROOT_PASSWORD_FILE`, e `@` preservado no
  motivo.
- Regra de alerta criada desligada e usuário criado inativo eram gravados como
  ligado e ativo.
- O tipo da credencial de dispositivo não era conferido: agente enviava
  inventário, e coletor enviava métrica. Agora responde 403, e o `/api/enroll`
  com tipo divergente responde 409 sem consumir o convite.
- Status de container com aspas quebrava a linha JSON da coleta.
- O parser do access log do nginx confundia o tamanho da resposta com o status
  HTTP.

### Segurança

- `GET /api/metrics/history` com `container_id` não conferia se o container era
  do servidor autorizado: quem tinha acesso a uma unidade lia a série de um
  container de outra sabendo o UUID. Agora o container precisa ser do servidor
  conferido, e `container_id` inválido responde 404 em vez de 500.
- `undici` 7.30.0 (dependência de desenvolvimento, via `jsdom`): `npm audit`
  limpo.
- `clientIP` só honra `X-Forwarded-For` vindo de `TRUSTED_PROXY_CIDRS`, e a
  ingestão tem teto de recusas anônimas por IP.

## 2026-09-10

### Alterado

- Module path Go passa a ser `github.com/jvS0uzx/dock_keeper`, e o comando
  principal fica em `backend/cmd/dockkeeper`.
- README com números, diagrama de arquitetura e selo do CI.

### Segurança

- Endereços de infraestrutura real trocados por faixas de documentação
  (RFC 5737).
- `gitleaks` no CI, varrendo a árvore e o histórico de todas as branches.

## 2026-08-25

### Alterado

- Licença MIT. O `NOTICE` da licença anterior foi removido.

## 2026-08-23

### Adicionado

- Guarda opcional contra SSRF nas rotas de SSL (`SSL_FORBID_PRIVATE_TARGETS`).
- Exemplo de sudoers e guia de usuário de monitoramento com privilégio mínimo.
- CI no GitHub Actions com Postgres de serviço.
- Redesign do frontend sobre um sistema de design próprio, com malha de
  roteamento adaptativa e velocímetros.

### Corrigido

- Teto de 5000 hosts do inventário passa a ser conferido durante a leitura do
  corpo, sem carregar o envio inteiro na memória.
- Chave duplicada no radar de portas com dois processos na mesma porta.

## 2026-08-22

### Adicionado

- Identidade por dispositivo: convite de uso único, credencial própria por agente
  e coletor, unidade tirada da credencial.
- Log de auditoria das ações, com tela própria.
- Travas de cadastro no inventário de rede e `DISCOVERY_SITE`.
- Temperatura dos hosts coletados por SSH.
- Janela de online derivada do intervalo informado pelo agente.

### Alterado

- Métricas que a fonte não mede passam a ser `NULL`, não zero.
- Sessões de login persistidas no banco.

### Segurança

- Token de administrador fora do bundle de produção.
- Ticket de SSE amarrado à sessão de quem o pediu.
- Administrador de unidade deixa de ser administrador global.
- Recorte por unidade em todas as rotas de leitura.
- Limite de tentativas no login e teto de tamanho de corpo.
- Verificação de cadeia e hostname no certificado SSL.
- `SSH_KNOWN_HOSTS` obrigatório.

## 2026-08-21

### Adicionado

- Ações em containers: start, stop e restart.
- Verificação periódica de certificados SSL.
- Histórico de métricas com agregação no banco.
- Motor de regras de alerta.
- Agente de estação para Linux e Windows.
- Busca de logs.
- Alertas no Telegram.
- CPU, memória e load do host na coleta por SSH.

### Segurança

- Injeção de comando no stream de logs de container.

## 2026-08-20

### Adicionado

- Cadastro de servidores com conexão SSH iniciada e encerrada sem reiniciar o
  backend.
- Logs de container ao vivo por SSE.
- Log de autenticação ao vivo e radar de portas abertas.
- Verificação de certificado SSL por handshake TLS.

### Corrigido

- Vazamento de goroutine nas sessões SSH.
- Servidor duplicado pelo mesmo IP.
