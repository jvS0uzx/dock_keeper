package scripts

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"text/template"
)

type saudeFalsaE1 struct{ Status string }

type estadoFalsoE1 struct {
	OOMKilled bool
	ExitCode  int
	Health    *saudeFalsaE1
}

type hostConfigFalsoE1 struct {
	RestartPolicy struct{ Name string }
}

type inspecaoFalsaE1 struct {
	ID           string
	RestartCount int
	State        estadoFalsoE1
	HostConfig   hostConfigFalsoE1
}

func executarComoDocker29(formato, id string) (string, error) {
	funcoes := template.FuncMap{
		"json": func(v any) string {
			b, _ := json.Marshal(v)
			return string(b)
		},
	}
	tpl, err := template.New("inspect").Funcs(funcoes).Option("missingkey=error").Parse(formato)
	if err != nil {
		return "", err
	}
	comSaude := strings.HasPrefix(id, "com")

	tipado := inspecaoFalsaE1{ID: id, State: estadoFalsoE1{ExitCode: 3}}
	tipado.HostConfig.RestartPolicy.Name = "on-failure"
	if comSaude {
		tipado.State.Health = &saudeFalsaE1{Status: "healthy"}
	}
	var saida strings.Builder
	if err := tpl.Execute(&saida, tipado); err == nil {
		return saida.String(), nil
	}

	estado := map[string]any{"OOMKilled": false, "ExitCode": 3}
	if comSaude {
		estado["Health"] = map[string]any{"Status": "healthy"}
	}
	cru := map[string]any{
		"Id":           id,
		"RestartCount": 0,
		"State":        estado,
		"HostConfig":   map[string]any{"RestartPolicy": map[string]any{"Name": "on-failure"}},
	}
	saida.Reset()
	if err := tpl.Execute(&saida, cru); err != nil {
		return "", err
	}
	return saida.String(), nil
}

func TestAjudanteInspecaoFalsaE1(t *testing.T) {
	if os.Getenv("DK_INSPECAO_E1") != "1" {
		return
	}
	args := os.Args
	for i, a := range args {
		if a == "--" {
			args = args[i+1:]
			break
		}
	}
	var formato string
	var ids []string
	for i := 1; i < len(args); i++ {
		if args[i] == "--format" && i+1 < len(args) {
			formato = args[i+1]
			ids = args[i+2:]
			break
		}
	}
	status := 0
	for _, id := range ids {
		linha, err := executarComoDocker29(formato, id)
		if err != nil {
			fmt.Fprintln(os.Stderr, "template parsing error:", err)
			status = 1
			continue
		}
		fmt.Println(linha)
	}
	os.Exit(status)
}

func primeiraLinhaComDockerE1(t *testing.T, psFalha bool, ids ...string) string {
	t.Helper()
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("bash indisponível")
	}

	if len(ids) == 0 {
		ids = []string{"com123456789"}
	}
	itens := make([]string, 0, len(ids))
	for _, id := range ids {
		itens = append(itens, `echo '{"docker_id":"`+id+`","name":"`+id+`","project":"","state":"exited","status":"Exited (3)"}'`)
	}
	respostaDoPS := `if [ "$2" = "-aq" ]; then printf '%s\n' ` + strings.Join(ids, " ") + `; else ` + strings.Join(itens, "; ") + `; fi`
	if psFalha {
		respostaDoPS = ">&2 echo 'permission denied'\n    exit 1"
	}
	falso := "#!/bin/sh\ncase \"$1\" in\n  ps)\n    " + respostaDoPS + "\n    ;;\n" +
		"  inspect)\n    exec \"" + os.Args[0] + "\" -test.run='^TestAjudanteInspecaoFalsaE1$' -- \"$@\"\n    ;;\nesac\nexit 0\n"

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(falso), 0o755); err != nil {
		t.Fatalf("criar docker falso: %v", err)
	}
	cmd := exec.Command(bash, "-s")
	cmd.Env = append(os.Environ(), "PATH="+dir+string(os.PathListSeparator)+os.Getenv("PATH"), "DK_INSPECAO_E1=1")
	cmd.Stdin = strings.NewReader("DOCKKEEPER_INTERVAL=1\n" + StreamMetrics)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout do script: %v", err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatalf("iniciar o script: %v", err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	})
	scanner := bufio.NewScanner(stdout)
	if !scanner.Scan() {
		t.Fatalf("o script não emitiu linha: %v", scanner.Err())
	}
	return scanner.Text()
}

type amostraE1 struct {
	DockerOK *bool             `json:"docker_ok"`
	PS       []json.RawMessage `json:"ps"`
	Inspect  []struct {
		DockerID      string  `json:"docker_id"`
		ExitCode      *int    `json:"exit_code"`
		RestartPolicy *string `json:"restart_policy"`
	} `json:"inspect"`
}

func lerAmostraE1(t *testing.T, linha string) amostraE1 {
	t.Helper()
	var a amostraE1
	if err := json.Unmarshal([]byte(linha), &a); err != nil {
		t.Fatalf("linha não é JSON: %v\n%s", err, linha)
	}
	return a
}

func TestCA01_TI01_ColetaTrazCodigoDeSaidaPoliticaEDockerOK(t *testing.T) {
	a := lerAmostraE1(t, primeiraLinhaComDockerE1(t, false))

	if a.DockerOK == nil || !*a.DockerOK {
		t.Errorf("docker_ok = %v, esperado true quando o docker ps -a responde", a.DockerOK)
	}
	if len(a.Inspect) != 1 {
		t.Fatalf("inspect = %+v, esperado 1 item", a.Inspect)
	}
	item := a.Inspect[0]
	if item.ExitCode == nil || *item.ExitCode != 3 {
		t.Errorf("exit_code = %v, esperado 3", item.ExitCode)
	}
	if item.RestartPolicy == nil || *item.RestartPolicy != "on-failure" {
		t.Errorf("restart_policy = %v, esperado on-failure", item.RestartPolicy)
	}
}

func TestCA04_TI01_DockerPSFalhandoMarcaDockerOKFalso(t *testing.T) {
	a := lerAmostraE1(t, primeiraLinhaComDockerE1(t, true))

	if a.DockerOK == nil || *a.DockerOK {
		t.Errorf("docker_ok = %v, esperado false quando o docker ps -a sai com 1", a.DockerOK)
	}
	if a.PS == nil || len(a.PS) != 0 {
		t.Errorf("ps = %v, esperado lista vazia", a.PS)
	}
}

func TestCA21_TI37_ContainerSemHealthcheckContinuaNaInspecao(t *testing.T) {
	a := lerAmostraE1(t, primeiraLinhaComDockerE1(t, false, "sem123456789", "com123456789"))

	vistos := map[string]int{}
	for _, item := range a.Inspect {
		vistos[item.DockerID]++
	}
	for _, id := range []string{"sem123456789", "com123456789"} {
		if vistos[id] != 1 {
			t.Errorf("%s aparece %d vezes em inspect, esperado 1 (inspect = %+v)", id, vistos[id], a.Inspect)
		}
	}
}
