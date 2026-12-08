package scripts

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func dockerRealE1(t *testing.T, args ...string) string {
	t.Helper()
	saida, err := exec.Command("docker", args...).CombinedOutput()
	if err != nil {
		t.Fatalf("docker %v: %v\n%s", args, err, saida)
	}
	return strings.TrimSpace(string(saida))
}

func TestCA21_TS21_InspecaoNoDockerRealTrazUmObjetoPorContainer(t *testing.T) {
	if os.Getenv("TESTE_DOCKER_REAL") != "1" {
		t.Skip("exige TESTE_DOCKER_REAL=1 e um Docker real")
	}

	sufixo := fmt.Sprintf("%d", time.Now().UnixNano())
	sem := "dockkeeper-e1-sem-saude-" + sufixo
	com := "dockkeeper-e1-com-saude-" + sufixo
	t.Cleanup(func() { _ = exec.Command("docker", "rm", "-f", sem, com).Run() })
	dockerRealE1(t, "run", "-d", "--name", sem, "alpine:3.24", "sleep", "120")
	dockerRealE1(t, "run", "-d", "--name", com, "--health-cmd", "true", "--health-interval", "1s", "alpine:3.24", "sleep", "120")

	cmd := exec.Command("bash", "-s")
	cmd.Stdin = strings.NewReader("DOCKKEEPER_INTERVAL=1\n" + StreamMetrics)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout: %v", err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatalf("iniciar: %v", err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	})
	leitor := bufio.NewScanner(stdout)
	leitor.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	if !leitor.Scan() {
		t.Fatalf("o script não emitiu linha: %v", leitor.Err())
	}

	var a struct {
		Inspect []struct {
			DockerID string `json:"docker_id"`
			Health   string `json:"health"`
		} `json:"inspect"`
	}
	if err := json.Unmarshal(leitor.Bytes(), &a); err != nil {
		t.Fatalf("linha não é JSON: %v\n%s", err, leitor.Text())
	}

	ids := strings.Fields(dockerRealE1(t, "ps", "-aq"))
	vistos := map[string]int{}
	saude := map[string]string{}
	for _, in := range a.Inspect {
		vistos[in.DockerID]++
		saude[in.DockerID] = in.Health
	}
	t.Logf("servidor docker %s; ids em ps -aq=%d; objetos em inspect=%d", dockerRealE1(t, "version", "--format", "{{.Server.Version}}"), len(ids), len(a.Inspect))
	if len(a.Inspect) != len(ids) {
		t.Errorf("inspect tem %d objetos para %d containers", len(a.Inspect), len(ids))
	}
	for _, id := range ids {
		if vistos[id[:12]] != 1 {
			t.Errorf("container %s aparece %d vezes em inspect, esperado 1", id[:12], vistos[id[:12]])
		}
	}
	idSem := dockerRealE1(t, "inspect", "--format", "{{.Id}}", sem)[:12]
	idCom := dockerRealE1(t, "inspect", "--format", "{{.Id}}", com)[:12]
	if v, ok := saude[idSem]; !ok || v != "" {
		t.Errorf("sem healthcheck: health = %q (presente=%v), esperado vazio", v, ok)
	}
	if saude[idCom] == "" {
		t.Errorf("com healthcheck: health vazio")
	}
}
