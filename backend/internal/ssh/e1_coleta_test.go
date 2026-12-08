package ssh

import (
	"context"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jvS0uzx/dock_keeper/internal/database"
	"github.com/jvS0uzx/dock_keeper/internal/logstore"
)

const comandoDeLogDeFala = "docker logs -f --timestamps --tail 100 -- fala"

func TestCA13_TI26_LogAbertoVariasVezesGravaCadaLinhaUmaVez(t *testing.T) {
	srv := servidorDeTeste(t)
	t.Cleanup(func() { database.DB.Where("server_id = ?", srv.ID).Delete(&database.LogEntry{}) })

	base := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	marcas := []string{"marca-1", "marca-2", "marca-3", "marca-4", "marca-5"}
	var saida strings.Builder
	for i, m := range marcas {
		saida.WriteString(base.Add(time.Duration(i)*time.Millisecond+123*time.Nanosecond).Format(time.RFC3339Nano) + " " + m + "\n")
	}

	var mu sync.Mutex
	var comandos []string
	alvo := alvoComServidor(t, func(cmd string) respostaExec {
		mu.Lock()
		defer mu.Unlock()
		comandos = append(comandos, cmd)
		if !strings.Contains(cmd, "--timestamps") {
			return respostaExec{stdout: strings.Join(marcas, "\n") + "\n"}
		}
		return respostaExec{stdout: saida.String()}
	})
	alvo.ID = srv.ID

	abrir := func() string {
		rec := httptest.NewRecorder()
		if err := StreamDockerLogs(context.Background(), alvo, "fala", rec, rec); err != nil {
			t.Errorf("stream de log: %v", err)
		}
		return rec.Body.String()
	}

	corpos := []string{abrir(), abrir(), abrir()}
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			abrir()
		}()
	}
	wg.Wait()
	logstore.Flush()

	if comandos[0] != comandoDeLogDeFala {
		t.Errorf("comando = %q, esperado %q", comandos[0], comandoDeLogDeFala)
	}
	for _, corpo := range corpos {
		for _, m := range marcas {
			if !strings.Contains(corpo, m) {
				t.Errorf("a tela não recebeu %s: %q", m, corpo)
			}
		}
		if strings.Contains(corpo, base.Format("2006-01-02T")) {
			t.Errorf("o SSE vazou o carimbo do Docker: %q", corpo)
		}
	}
	for i, m := range marcas {
		var linhas []database.LogEntry
		database.DB.Where("server_id = ? AND line = ?", srv.ID, m).Find(&linhas)
		if len(linhas) != 1 {
			t.Errorf("%s gravada %d vezes, esperado 1", m, len(linhas))
			continue
		}
		quer := base.Add(time.Duration(i) * time.Millisecond)
		if d := linhas[0].Timestamp.Sub(quer); d < -time.Millisecond || d > time.Millisecond {
			t.Errorf("%s com timestamp %v, esperado o carimbo do Docker %v", m, linhas[0].Timestamp, quer)
		}
	}
}

func TestCA13_TI26_LinhasAnterioresAMarcaDoBancoNaoSaoRegravadas(t *testing.T) {
	srv := servidorDeTeste(t)
	t.Cleanup(func() { database.DB.Where("server_id = ?", srv.ID).Delete(&database.LogEntry{}) })

	agora := time.Now().UTC()
	if err := database.DB.Create(&database.LogEntry{
		ServerID: srv.ID, Source: "container", Container: "fala", Line: "ja-gravada", Timestamp: agora,
	}).Error; err != nil {
		t.Fatalf("semear o log: %v", err)
	}
	alvo := alvoComServidor(t, func(string) respostaExec {
		return respostaExec{stdout: agora.Add(-time.Hour).Format(time.RFC3339Nano) + " linha-antiga\n"}
	})
	alvo.ID = srv.ID

	rec := httptest.NewRecorder()
	if err := StreamDockerLogs(context.Background(), alvo, "fala", rec, rec); err != nil {
		t.Fatalf("stream de log: %v", err)
	}
	logstore.Flush()

	var total int64
	database.DB.Model(&database.LogEntry{}).Where("server_id = ?", srv.ID).Count(&total)
	if total != 1 {
		t.Errorf("linhas = %d, esperado 1: a linha é anterior à última gravada", total)
	}
}

func TestCA13_SemeaduraLentaNaoTravaOutroContainer(t *testing.T) {
	soltar := make(chan struct{})
	t.Cleanup(func() { close(soltar) })
	marcas := &marcasDeLog{marcas: map[string]*marcaDeLog{}, semear: func(_, container string) (time.Time, bool, error) {
		if container == "lento" {
			<-soltar
		}
		return time.Time{}, false, nil
	}}

	go marcas.gravar("srv", "lento", time.Now(), "linha")
	time.Sleep(50 * time.Millisecond)

	gravou := make(chan bool, 1)
	go func() { gravou <- marcas.gravar("srv", "rapido", time.Now(), "linha") }()
	select {
	case ok := <-gravou:
		if !ok {
			t.Error("a 1ª linha do container rápido não foi gravada")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("gravar de outro container ficou esperando a semeadura do container lento")
	}
}

func TestCA13_SemeaduraSimultaneaDoMesmoContainerGravaCadaLinhaUmaVez(t *testing.T) {
	marca := time.Now().UTC().Add(-time.Minute)
	marcas := &marcasDeLog{marcas: map[string]*marcaDeLog{}, semear: func(string, string) (time.Time, bool, error) {
		time.Sleep(20 * time.Millisecond)
		return marca, true, nil
	}}

	nova := marca.Add(time.Second)
	var gravadas sync.WaitGroup
	var mu sync.Mutex
	vezes := map[string]int{}
	for range 20 {
		gravadas.Add(1)
		go func() {
			defer gravadas.Done()
			for _, linha := range []struct {
				em    time.Time
				texto string
			}{{marca.Add(-time.Second), "antiga"}, {nova, "nova"}} {
				if marcas.gravar("srv", "fala", linha.em, linha.texto) {
					mu.Lock()
					vezes[linha.texto]++
					mu.Unlock()
				}
			}
		}()
	}
	gravadas.Wait()

	if vezes["antiga"] != 0 || vezes["nova"] != 1 {
		t.Errorf("gravações = %v, esperado antiga 0 e nova 1", vezes)
	}
}

func TestCA13_TI27_SepararCarimbo(t *testing.T) {
	em, texto, ok := separarCarimbo("2026-12-07T12:00:00.123456789Z GET /x 200")
	if !ok || texto != "GET /x 200" || !em.Equal(time.Date(2026, 12, 7, 12, 0, 0, 123456789, time.UTC)) {
		t.Errorf("= (%v, %q, %v)", em, texto, ok)
	}
	for _, linha := range []string{"sem carimbo nenhum", "2026-12-07T99:00:00Z quebrado"} {
		if _, _, ok := separarCarimbo(linha); ok {
			t.Errorf("separarCarimbo(%q) ok = true", linha)
		}
	}
}

func TestCA14_TI28_ContainerRenomeadoAtualizaONome(t *testing.T) {
	srv := servidorDeTeste(t)
	alvo := Target{ID: srv.ID, Host: srv.HostIP}
	amostra := func(nome, projeto string) SysPayload {
		return SysPayload{PS: []DockerPSPayload{{DockerID: "zzr1", Name: nome, Project: projeto, State: "running", Status: "Up"}}}
	}
	ler := func() database.Container {
		var c database.Container
		if err := database.DB.Where("server_id = ? AND docker_id = ?", srv.ID, "zzr1").Take(&c).Error; err != nil {
			t.Fatalf("container: %v", err)
		}
		return c
	}

	cache := map[string]containerConhecido{}
	storeContainerMetrics(alvo, amostra("web", "loja"), cache)
	storeContainerMetrics(alvo, amostra("web2", "loja2"), cache)

	if c := ler(); c.Name != "web2" || c.ProjectDir != "loja2" {
		t.Errorf("com cache: nome = %q projeto = %q, esperado web2 e loja2", c.Name, c.ProjectDir)
	}

	storeContainerMetrics(alvo, amostra("web3", "loja2"), map[string]containerConhecido{})
	if c := ler(); c.Name != "web3" {
		t.Errorf("depois de reconectar (cache vazio): nome = %q, esperado web3", c.Name)
	}
}
