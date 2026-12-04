<p align="center">
  <img src="frontend/src/assets/dockkeeper.png" alt="DockKeeper" width="160">
</p>

# DockKeeper

[![CI](https://github.com/jvS0uzx/dock_keeper/actions/workflows/ci.yml/badge.svg)](https://github.com/jvS0uzx/dock_keeper/actions/workflows/ci.yml)
![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15%2B-4169E1?logo=postgresql&logoColor=white)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)

Painel de monitoramento de infraestrutura: métricas de host em tempo real,
containers Docker, inventário da rede local, validade de certificados SSL e
alertas no Telegram — com controle de acesso por papel e por unidade.

Backend em Go, frontend em React + Vite, dados em PostgreSQL.

<img src="docs/img/dockkeeper-demo.gif" alt="Painel do DockKeeper num laboratório com VPS fictícias: malha do Nginx com tráfego, medidores ao vivo, log de container em streaming, tentativas de login por SSH e histórico de CPU" width="900">

## Sumário

1. [O que ele faz](#o-que-ele-faz)
2. [Início rápido](#início-rápido)
3. [Arquitetura](#arquitetura)
4. [Números](#números)
5. [Documentação](#documentação)
6. [Limites conhecidos](#limites-conhecidos)
7. [Subindo o painel](#subindo-o-painel)
8. [Verificação](#verificação)
9. [Contribuindo](#contribuindo)
10. [Projetos relacionados](#projetos-relacionados)
11. [Licença](#licença)

## O que ele faz

| Recurso | Como funciona |
|---|---|
| Métricas de host | CPU, memória, disco, load, uptime e temperatura, por SSH ou por agente de push |
| Containers Docker | Lista, estado, consumo, e ações `start` / `stop` / `restart` no host remoto |
| Logs em tempo real | `docker logs -f` e `/var/log/auth.log` transmitidos por **SSE** |
| Inventário de rede | Varredura de faixas RFC1918, com cadastro de sala, dono e patrimônio |
| Plantas baixas | Marcadores posicionados sobre a imagem da planta, com estado do host ao vivo |
| Certificados SSL | Verificação de cadeia, hostname e validade, com alerta de expiração |
| Alertas | Regras sobre métricas, com severidade, dependência entre hosts e duração mínima |
| Auditoria | Toda escrita e todo comando remoto registrados com ator, alvo e resultado |

**Não é agentless.** O repositório contém dois coletores próprios além da coleta
por SSH — veja [Fontes de dado](docs/arquitetura.md).

## Início rápido

Pelo `docker compose`, com Docker e uma chave SSH que alcance os hosts monitorados:

```bash
git clone https://github.com/jvS0uzx/dock_keeper.git
cd dock_keeper
cp .env.example .env
chmod 600 .env
```

No `.env`, preencha pelo menos:

| Variável | O que colocar |
|---|---|
| `POSTGRES_PASSWORD` | senha do Postgres que o compose sobe |
| `API_TOKEN` | um valor gerado com `openssl rand -hex 32` |
| `SSH_KEY_PATH` | caminho da chave SSH no seu disco |
| `SSH_KNOWN_HOSTS` | arquivo `known_hosts` com as host keys conferidas |
| `ADMIN_USER` e `ADMIN_PASSWORD` | o primeiro administrador; a senha precisa de 10 caracteres ou mais |

Se o seu usuário não tiver uid 1000, defina também `DOCKKEEPER_UID` e `DOCKKEEPER_GID` com `id -u` e
`id -g`. Depois:

```bash
docker compose up -d --build
```

O painel abre em `http://127.0.0.1:8081`. O passo a passo completo, com o porquê de cada variável
e o caminho sem container, está em [Subindo o painel](#subindo-o-painel).

## Arquitetura

Quatro fontes de dado alimentam o mesmo banco: o painel puxa por SSH, o agente
de estação e o coletor de unidade empurram, e a descoberta varre a rede local
onde o painel roda. O que cada uma faz e o que cada uma **não** faz está em
[`docs/arquitetura.md`](docs/arquitetura.md).

```mermaid
flowchart TB
    spa["<b>Navegador — SPA React 19 + Vite</b><br/>21 views, sessão em localStorage"]

    subgraph push["Fontes que empurram — não é agentless"]
        agente["<b>Agente de push</b><br/>backend/cmd/agent<br/>Linux e Windows"]
        coletor["<b>Coletor de unidade</b><br/>dockkeeper_collector<br/>uma instância por filial"]
    end

    subgraph painel["Painel — Go 1.26, porta 8080"]
        gate["<b>Gate de papel</b><br/>Bearer ou X-API-Token<br/>RBAC por papel e por unidade"]
        ticket["<b>Ticket de SSE</b><br/>uso único, 30 s"]
        rotas["<b>47 rotas HTTP</b><br/>internal/api/server.go"]
        stream["<b>Streams SSE</b><br/>logs de container e auth.log"]
        ingest["<b>Ingestão</b><br/>credencial por dispositivo<br/>tipo agent ou collector"]
        sshmgr["<b>Gerente SSH</b><br/>uma goroutine por VPS<br/>hot-plug, reconexão com backoff"]
        workers["<b>Workers de fundo</b><br/>regras 30 s · vigia de SSL<br/>rollup 15 min · retenção 1 h<br/>descoberta RFC1918"]
    end

    subgraph pull["Fonte que o painel puxa"]
        vps["<b>VPS</b><br/>stream_metrics.sh<br/>docker · ss -tulnp · auth.log"]
    end

    pg[("<b>PostgreSQL</b><br/>séries, inventário,<br/>identidade, auditoria")]
    tg["Telegram"]

    spa -->|"login → token opaco, TTL 12 h"| gate
    spa -->|"1 · pede o ticket"| ticket
    gate --> rotas
    ticket -->|"2 · EventSource ?ticket="| stream

    agente -->|"métricas de host · 5 s"| ingest
    coletor -->|"inventário da LAN · 15 min"| ingest

    rotas -->|"start · stop · restart"| sshmgr
    stream -->|"3 · docker logs -f"| sshmgr
    sshmgr -->|"sessão SSH persistente<br/>amostra a cada 2 s"| vps
    sshmgr -->|"4 · cada linha vira evento SSE"| spa

    rotas -->|"leitura com recorte por unidade"| pg
    ingest -->|"site_code validado"| pg
    sshmgr -->|"INSERT por amostra"| pg
    workers --> pg
    workers -->|"regra violada · SSL vence em < 14 d"| tg
```

## Números

| Medida | Valor |
|---|---|
| Versão | 1.0.0 |
| Linhas de Go | 46.397 |
| Linhas de Go em teste | 28.162, **60,7% do código Go** |
| Funções de teste em Go | 927 |
| Testes do frontend (vitest) | 453, em 57 arquivos |
| Pacotes em `backend/internal/` | 18: `alert`, `api`, `audit`, `auth`, `bancoteste`, `config`, `database`, `discovery`, `logstore`, `malha`, `metricas`, `network`, `observabilidade`, `rules`, `safego`, `ssh`, `versao` e `semcomentario`, que só tem teste |
| ADRs | 15, cada uma com contexto, decisão e consequência |
| Rotas HTTP registradas | 47 |

Contagem feita em 04/12/2026, no commit `80b993f`: `backend/` inteiro para Go, a
saída do `vitest` no CI desse commit para o frontend e `mux.HandleFunc` em
`internal/api/server.go` para as rotas.

O CI roda em todo pull request e em todo push para `main`, com um Postgres de
verdade como serviço: `gofmt` com conferência da saída, `go vet`, `go build`,
`go test -race`, `tsc -b`, `oxlint`, `vitest` e `build`. Mais dois passos que
existem por causa de incidente, não de checklist: um injeta um canário em
`VITE_API_TOKEN` e falha se o valor aparecer em qualquer arquivo do bundle de
produção; o outro roda `gitleaks` na árvore e no histórico de todas as branches,
para que um segredo commitado e removido no commit seguinte continue sendo
pego.

## Documentação

| Arquivo | Conteúdo |
|---|---|
| [`docs/arquitetura.md`](docs/arquitetura.md) | As quatro fontes de dado e o que cada uma **não** faz |
| [`docs/configuracao.md`](docs/configuracao.md) | Todas as variáveis de ambiente, com padrão e efeito |
| [`docs/autenticacao.md`](docs/autenticacao.md) | Papéis, RBAC por unidade e o que "concessão global" significa |
| [`docs/api.md`](docs/api.md) | As rotas, com método e papel exigido |
| [`docs/metricas.md`](docs/metricas.md) | Semântica das métricas — **nulo não é zero** |
| [`docs/agente.md`](docs/agente.md) | Agente de push: instalação e identidade por dispositivo |
| [`docs/inventario-de-rede.md`](docs/inventario-de-rede.md) | Varredura local, coletor remoto e a chave `(unidade, ip)` |
| [`docs/operacao.md`](docs/operacao.md) | Retenção, poda, auditoria e o que olhar quando quebra |
| [`docs/dependencias.md`](docs/dependencias.md) | O que o sistema exige do host monitorado e do painel |
| [`docs/adr/`](docs/adr/) | Decisões de arquitetura, com contexto e consequência |

## Limites conhecidos

- **O inventário de rede não funciona bem em container.** A varredura lê
  `/proc/net/arp`, que dentro de um container é a tabela do *namespace*, não a do
  host. Quem depende dela precisa de `network_mode: host` ou do coletor remoto.
- **A tela de descoberta de SSL depende do access log do Nginx.** O painel só
  acompanha o access log de um host quando a sonda do Nginx o encontra ativo, com
  upstream declarado e log legível pelo usuário SSH, ou quando `collect_nginx` foi
  ligado à mão nesse servidor. Sem nenhum host nessas condições a tela fica vazia,
  sem erro.
- **O access log do Nginx precisa de um `log_format` próprio.** No `combined`
  padrão, nenhuma linha é contada e a malha fica sem tráfego. O formato está em
  [`docs/operacao.md`](docs/operacao.md#formato-do-access-log-do-nginx).
- **RTT só onde há conexão SSH.** A latência (`rtt_ms`) é o tempo de ida e volta
  de um keepalive na sessão de coleta já aberta, até o sshd. Host que só reporta
  por agente de push fica sem RTT, e não há medida por ICMP. O handshake SSH
  continua sendo outra métrica, o custo de abrir a sessão inteira. Ver
  [`docs/metricas.md`](docs/metricas.md).
- **Uma chave SSH única para toda a frota.** `SSH_KEY_PATH` é uma só chave (com
  passphrase ou vinda do `ssh-agent`, se configurado), e o usuário padrão do
  cadastro é `root`. Comprometer o host do painel é comprometer a frota. A redução
  disponível: usuário dedicado `dockkeeper-monitor` com grupos, `SSH_USE_SUDO` e
  sudoers mínimo — ver
  [`docs/operacao.md`](docs/operacao.md) e
  [`backend/deploy/sudoers-dockkeeper-monitor.exemplo`](backend/deploy/sudoers-dockkeeper-monitor.exemplo).
- **Sessões vivem no banco, mas o cooldown de alerta também.** Com o banco
  indisponível o painel recusa login e passa a notificar sem deduplicar — falha
  aberta de propósito, porque alerta duplicado incomoda e alerta perdido mata.

## Subindo o painel

> [!IMPORTANT]
> Subindo por `docker compose`: o backend roda com o uid do host (`DOCKKEEPER_UID`, padrão
> 1000) para conseguir ler a chave SSH e o `known_hosts`, que ficam 600 no seu disco. Se o seu
> usuário não for 1000, defina `DOCKKEEPER_UID` e `DOCKKEEPER_GID` no `.env` com `id -u` e
> `id -g`. O serviço `prepara-dados` ajusta o dono do volume de plantas antes do backend subir.
>
> O backend em container recebe o `.env` inteiro, e o painel é publicado só em `127.0.0.1:8081`:
> o nginx do container fala HTTP puro. Para abrir à rede, ponha um proxy TLS na frente e defina
> `PANEL_BIND` no `.env`.

### Pré-requisitos

- Docker com o plugin `compose`, para o caminho principal
- Uma chave SSH com acesso aos hosts que serão monitorados

Para desenvolver fora do container, também:

- Go 1.26 ou superior (o `go.mod` declara `go 1.26.5`)
- Node.js 22 ou superior (`engines` do `package.json`; o `Dockerfile` e o CI usam 22)
- PostgreSQL 15 ou superior, ou o do compose

As dependências de sistema dos hosts monitorados estão em
[`docs/dependencias.md`](docs/dependencias.md). Elas não são opcionais: sem `ss`
o radar de portas fica vazio, sem `/sys/class/hwmon` não há temperatura.

### 1. Configuração

```bash
cp .env.example .env
chmod 600 .env
```

Três variáveis **impedem o processo de subir** se estiverem ausentes ou erradas:

| Variável | Por quê |
|---|---|
| `DATABASE_URL` | Sem banco não há o que servir |
| `API_TOKEN` | Fail-closed: o painel comanda SSH como root, e uma porta aberta entrega o parque. Gere com `openssl rand -hex 32` |
| `SSH_KNOWN_HOSTS` | O painel **recusa subir** sem verificar host key |

Sobre a terceira: até pouco tempo o painel caía em silêncio para "aceita
qualquer host key", registrando só um aviso. Um painel que roda comando como
root por SSH nessa condição está aberto a máquina no meio. Popule o arquivo com

```bash
ssh-keyscan -H 10.0.0.1 10.0.0.2 >> ~/.ssh/known_hosts
```

e **confira as impressões digitais fora de banda** antes de confiar nelas — um
`ssh-keyscan` numa rede já comprometida grava a chave do atacante com a mesma
naturalidade. Detalhes em [`backend/deploy/README.md`](backend/deploy/README.md).

Para laboratório, `SSH_INSECURE_HOST_KEY=true` desliga a verificação, com aviso
alto no log a cada conexão.

O `.env.example` traz 96 variáveis, comentadas no próprio arquivo e documentadas
em [`docs/configuracao.md`](docs/configuracao.md).

### 2. Primeiro usuário — sem isto você não entra

Só um administrador cria outro usuário, então uma instalação nova precisa de
alguém para começar. `ADMIN_USER` e `ADMIN_PASSWORD` no `.env` criam esse
primeiro administrador **na primeira subida**:

```env
ADMIN_USER="admin"
ADMIN_PASSWORD="uma-senha-de-no-minimo-10-caracteres"
```

O que o código faz, exatamente (`backend/internal/auth/bootstrap.go`):

- roda uma vez, **só se a tabela de usuários estiver vazia**;
- havendo qualquer usuário, não faz nada — deixar as variáveis no `.env` não
  recria nem sobrescreve ninguém;
- a senha precisa de **ao menos 10 caracteres**, senão a criação é recusada com
  `ADMIN_PASSWORD recusada` no log e nenhum usuário nasce;
- sem as duas variáveis, o log diz
  `nenhum usuário cadastrado. Defina ADMIN_USER e ADMIN_PASSWORD no .env`.

O usuário nasce com papel `admin` e **concessão global**. Remova
`ADMIN_PASSWORD` do `.env` depois do primeiro acesso.

### 3. Subir pelo compose

É o caminho principal. Antes, preencha no `.env` a `POSTGRES_PASSWORD` (vem vazia
no `.env.example`, e o compose recusa subir sem ela), o `API_TOKEN` e os caminhos
`SSH_KEY_PATH` e `SSH_KNOWN_HOSTS` do host, que o compose entrega ao backend como
secrets.

```bash
docker compose up -d --build
```

O compose sobe o Postgres, ajusta o dono do volume de plantas, compila as imagens
do backend e do frontend com a versão de `DOCKKEEPER_VERSAO` (`1.0.0` no
`.env.example`; ausente, a imagem sai como `dev`) e publica o painel em
`http://127.0.0.1:8081` (`PANEL_BIND` e `PANEL_PORT` mudam).

As tabelas são criadas no boot por migrações SQL versionadas, embutidas no
binário e aplicadas em ordem, cada uma na própria transação
([ADR 012](docs/adr/012-migracoes-versionadas-em-sql.md)). Não há passo manual,
mas faça `pg_dump` antes de subir uma versão nova sobre um banco com dado: o
detalhe está em [`docs/operacao.md`](docs/operacao.md#migrações-do-banco).

### 4. Subir sem container, para desenvolver

Só o Postgres pelo compose, que o publica em **5433** no host (`POSTGRES_PORT`),
e não em 5432, para não conflitar com um Postgres já instalado. A `DATABASE_URL`
do `.env.example` aponta para a mesma porta.

```bash
docker compose up -d postgres

cd backend
go mod download
go run ./cmd/dockkeeper
```

A API sobe em `:8080` (`API_ADDR` muda). Rodado assim, o binário se declara
`dev`; a versão só entra por `-ldflags`, como na seção abaixo.

```bash
cd frontend
npm install
npm run dev
```

O Vite serve em `http://localhost:5173`, que é o valor padrão de
`ALLOWED_ORIGINS`.

### Versão

Painel, agente e coletor saem como 1.0.0. A versão não está escrita no código:
entra no build por `-ldflags`, e sem ela o binário se declara `dev`.

| O quê | Como compilar com a versão |
|---|---|
| Painel pelo compose | `DOCKKEEPER_VERSAO` no `.env` e `docker compose build` |
| Painel fora do compose | `go build -ldflags "-X github.com/jvS0uzx/dock_keeper/internal/versao.Versao=1.0.0" ./cmd/dockkeeper`, dentro de `backend/` |
| Agente de estação | `make agent-all VERSAO=1.0.0`, dentro de `backend/`; os binários saem em `backend/dist/` |
| Coletor de unidade | `go build -ldflags "-X main.Version=1.0.0" ./cmd/collector`, no repositório do coletor |

Onde a versão do painel aparece: na linha de subida do log
(`Iniciando motor DockKeeper 1.0.0...`) e no campo `versao` de `/readyz` e
`/api/readyz`, que só vem na resposta a quem apresenta sessão válida ou o
`API_TOKEN`. As imagens levam o rótulo OCI `org.opencontainers.image.version`.

## Verificação

Todos os comandos abaixo foram executados neste repositório.

```bash
# Backend
cd backend
gofmt -l .          # precisa sair vazio
go vet ./...
go build ./...
go test ./...       # testes de integração pulam sem DATABASE_URL
```

```bash
# Frontend
cd frontend
npm run typecheck   # tsc -b
npx oxlint
npx vitest run
npm run build
```

**`npx tsc --noEmit` não checa nada neste projeto.** O `tsconfig.json` da raiz
tem `"files": []` e só referências de projeto, então o comando não percorre
nenhum arquivo de `src/` e passa sempre. Use `npm run typecheck`. Um passo de
verificação que nunca falha é pior que passo nenhum, porque dá a impressão de
cobertura.

Para rodar os testes de integração, aponte um Postgres em que o usuário possa
criar banco. Cada pacote cria o próprio banco descartável
(`dk_teste_<pid>_<nanos>`) a partir dessa `DATABASE_URL` e o apaga no fim:

```bash
export DATABASE_URL="postgres://postgres:SENHA@127.0.0.1:5433/dockkeeper_test?sslmode=disable"
TEST_EXIGE_BANCO=1 go test -p 1 ./...
```

Com `TEST_EXIGE_BANCO=1`, teste que precisa de banco e não o alcança falha em vez
de pular, como no CI. Detalhes em [`CONTRIBUTING.md`](CONTRIBUTING.md#testes).

## Contribuindo

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — como rodar o projeto e a suíte, e as regras
  de um pull request.
- [`SECURITY.md`](SECURITY.md) — como reportar uma vulnerabilidade em privado.
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) — conduta esperada de quem participa.
- [`CHANGELOG.md`](CHANGELOG.md) — o que mudou em cada versão.

## Projetos relacionados

- [dockkeeper_collector](https://github.com/jvS0uzx/dockkeeper_collector) — coletor de inventário por unidade: varre a rede local da filial e faz push para o painel
  em `POST /api/ingest/inventory`, para o painel enxergar redes onde ele mesmo
  não roda. Ver [`docs/inventario-de-rede.md`](docs/inventario-de-rede.md).
- **`backend/cmd/agent`** — agente de push instalado na estação monitorada, com
  instaladores para Linux, Windows e Ansible em
  [`backend/deploy/agent/`](backend/deploy/agent/). Ver
  [`docs/agente.md`](docs/agente.md).

## Licença

[MIT](LICENSE). Feito por João Vitor Bomfim de Souza ([@jvS0uzx](https://github.com/jvS0uzx)).
