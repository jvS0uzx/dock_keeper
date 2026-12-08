package ssh

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/jvS0uzx/dock_keeper/internal/alert"
	"github.com/jvS0uzx/dock_keeper/internal/database"
)

func codigoDeSaida(n int) *int { return &n }

func amostraParada(nome string, codigo int, politica string) ([]DockerPSPayload, []DockerInspectPayload) {
	return []DockerPSPayload{{DockerID: nome + "-id", Name: nome, State: "exited"}},
		[]DockerInspectPayload{{DockerID: nome + "-id", RestartCount: pontosDeReinicio(0), ExitCode: codigoDeSaida(codigo), RestartPolicy: politica}}
}

func TestCA01_TI02_JobConcluidoNaoAbreAlerta(t *testing.T) {
	casos := []struct {
		nome, politica string
		codigo         int
		abreNa         int
	}{
		{"saida-0-politica-no", "no", 0, 0},
		{"saida-0-sem-politica", "", 0, 0},
		{"saida-1-politica-no", "no", 1, 3},
		{"saida-0-politica-always", "always", 0, 3},
		{"saida-0-politica-on-failure", "on-failure", 0, 3},
	}
	for _, c := range casos {
		t.Run(c.nome, func(t *testing.T) {
			avisos := capturarAvisos(t)
			capturarRecuperacoes(t)
			v := newVigiaDeContainers(alvoDeGatilho())

			primeira := 0
			for i := 1; i <= 10; i++ {
				ps, insp := amostraParada("job", c.codigo, c.politica)
				v.observe(ps, insp, true)
				if primeira == 0 && len(avisos()) > 0 {
					primeira = i
				}
			}
			if primeira != c.abreNa {
				t.Errorf("primeiro aviso na amostra %d, esperado %d (0 = nenhum)", primeira, c.abreNa)
			}
		})
	}
}

func TestCA02_TI03_ContainerRecriadoPeloComposeNaoAlerta(t *testing.T) {
	avisos := capturarAvisos(t)
	capturarRecuperacoes(t)
	v := newVigiaDeContainers(alvoDeGatilho())
	web := func(id, estado string) []DockerPSPayload {
		return []DockerPSPayload{{DockerID: id, Name: "web", State: estado}}
	}

	for _, ps := range [][]DockerPSPayload{
		web("aaaaaaaaaaaa", "running"),
		web("aaaaaaaaaaaa", "exited"),
		{},
		{{DockerID: "bbbbbbbbbbbb", Name: "aaaaaaaaaaaa_web", State: "created"}},
		web("bbbbbbbbbbbb", "running"),
	} {
		v.observe(ps, nil, true)
	}
	if got := avisos(); len(got) != 0 {
		t.Fatalf("a recriação pelo compose abriu %+v", got)
	}

	v.observe(web("bbbbbbbbbbbb", "exited"), nil, true)
	v.observe(web("bbbbbbbbbbbb", "exited"), nil, true)
	v.observe(web("bbbbbbbbbbbb", "running"), nil, true)
	if got := avisos(); len(got) != 0 {
		t.Fatalf("fora em duas amostras e running na terceira abriu %+v", got)
	}

	v.observe(web("bbbbbbbbbbbb", "exited"), nil, true)
	v.observe(web("bbbbbbbbbbbb", "exited"), nil, true)
	if got := avisos(); len(got) != 0 {
		t.Fatalf("alerta antes da terceira amostra seguida: %+v", got)
	}
	v.observe(web("bbbbbbbbbbbb", "exited"), nil, true)
	if got := avisos(); len(got) != 1 || got[0].chave != "container_down:"+srvGatilho+":web" {
		t.Errorf("avisos = %+v, esperado 1 para web na terceira amostra", got)
	}
}

func TestCA03_TI04_NaoSaudavelSoAlertaAPartirDeTresMinutos(t *testing.T) {
	srv := servidorDeTeste(t)
	alvo := Target{ID: srv.ID, Name: srv.Name, Host: srv.HostIP}
	chave := "container_down:" + srv.ID + ":saude"
	t.Cleanup(func() { database.DB.Where("server_id = ?", srv.ID).Delete(&database.Alert{}) })

	aberturas := 0
	original := notifyAlert
	notifyAlert = func(e alert.Entrada) bool {
		aberturas++
		return original(e)
	}
	t.Cleanup(func() { notifyAlert = original })

	v := newVigiaDeContainers(alvo)
	t0 := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	agora := t0
	v.agora = func() time.Time { return agora }
	amostra := func(depois time.Duration, saude string) {
		agora = t0.Add(depois)
		v.observe(
			[]DockerPSPayload{{DockerID: "s1", Name: "saude", State: "running"}},
			[]DockerInspectPayload{{DockerID: "s1", Health: saude}}, true)
	}
	linhas := func() []database.Alert {
		var achadas []database.Alert
		database.DB.Where("key = ?", chave).Find(&achadas)
		return achadas
	}

	for d := time.Duration(0); d < 3*time.Minute-time.Second; d += 4 * time.Second {
		amostra(d, "unhealthy")
	}
	amostra(2*time.Minute+59*time.Second, "unhealthy")
	if aberturas != 0 || len(linhas()) != 0 {
		t.Fatalf("antes de 3 min: %d aberturas e %d linhas, esperado 0", aberturas, len(linhas()))
	}
	amostra(3*time.Minute, "unhealthy")
	if n := len(linhas()); n != 1 {
		t.Fatalf("em 3 min: %d linhas, esperado 1", n)
	}
	for d := 3*time.Minute + 4*time.Second; d <= 10*time.Minute; d += 4 * time.Second {
		amostra(d, "unhealthy")
	}
	if n := len(linhas()); n != 1 {
		t.Fatalf("até 10 min: %d linhas, esperado 1", n)
	}
	amostra(10*time.Minute+4*time.Second, "healthy")
	if l := linhas(); len(l) != 1 || l[0].Status != database.AlertStatusResolved {
		t.Errorf("saudável de novo: %+v, esperado 1 linha resolvida", l)
	}
}

func TestCA04_TI05_AusenciaFechaSoQuandoODockerRespondeu(t *testing.T) {
	chave := "container_down:" + srvGatilho + ":solo"

	t.Run("docker respondeu e a lista veio vazia", func(t *testing.T) {
		capturarAvisos(t)
		resolvidos := capturarRecuperacoes(t, chave)
		v := newVigiaDeContainers(alvoDeGatilho())

		v.observe(nil, nil, true)

		if got := resolvidos(); len(got) != 1 || got[0].Key != chave {
			t.Errorf("resolvidos = %+v, esperado %s na mesma amostra", got, chave)
		}
	})

	t.Run("docker falhou", func(t *testing.T) {
		avisos := capturarAvisos(t)
		resolvidos := capturarRecuperacoes(t, chave)
		v := newVigiaDeContainers(alvoDeGatilho())
		parado := []DockerPSPayload{{DockerID: "x1", Name: "solo2", State: "exited"}}

		v.observe(parado, nil, true)
		v.observe(parado, nil, true)
		resolvidosAntes := len(resolvidos())
		for range 10 {
			v.observe([]DockerPSPayload{}, nil, false)
		}
		if got := len(resolvidos()); got != resolvidosAntes {
			t.Errorf("coleta com falha fechou alerta: %+v", resolvidos()[resolvidosAntes:])
		}
		v.observe(parado, nil, true)
		if got := avisos(); len(got) != 1 {
			t.Errorf("avisos = %+v, esperado 1: as amostras com falha não zeram o contador", got)
		}
	})
}

func TestCA04_TI06_StreamFechaAlertaQuandoOUnicoContainerSome(t *testing.T) {
	srv := servidorDeTeste(t)
	chave := "container_down:" + srv.ID + ":solo"
	capturarAvisos(t)
	resolvidos := capturarResolvidos(t, chave)
	alvo := alvoComServidor(t, func(string) respostaExec {
		return respostaExec{stdout: `{"uptime":10,"disk_root":"1,2","docker_ok":true,"ps":[]}` + "\n", consomeStdin: true}
	})
	alvo.ID = srv.ID

	if err := StartStream(context.Background(), alvo); err != nil {
		t.Fatalf("stream falhou: %v", err)
	}

	for _, got := range resolvidos() {
		if got == chave {
			return
		}
	}
	t.Errorf("resolvidos = %v, esperado %s", resolvidos(), chave)
}

func TestCA01_TI01_CargaLeCodigoDeSaidaPoliticaEDockerOK(t *testing.T) {
	var p SysPayload
	err := json.Unmarshal([]byte(`{"docker_ok":true,"inspect":[{"docker_id":"a","exit_code":0,"restart_policy":"no"},{"docker_id":"b"}]}`), &p)
	if err != nil {
		t.Fatal(err)
	}
	if !p.DockerOK {
		t.Error("docker_ok não foi lido")
	}
	if p.Inspect[0].ExitCode == nil || *p.Inspect[0].ExitCode != 0 || p.Inspect[0].RestartPolicy != "no" {
		t.Errorf("inspect[0] = %+v", p.Inspect[0])
	}
	if p.Inspect[1].ExitCode != nil {
		t.Errorf("exit_code ausente virou %v, esperado nil", *p.Inspect[1].ExitCode)
	}
}
