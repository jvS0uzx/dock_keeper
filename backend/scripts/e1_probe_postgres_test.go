package scripts

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func dockerDePostgresE1(t *testing.T, usuario string) string {
	t.Helper()
	dir := t.TempDir()
	aceito := usuario
	printenv := "echo '" + usuario + "'; exit 0"
	if usuario == "" {
		aceito = "postgres"
		printenv = "exit 1"
	}
	falso := `#!/bin/sh
case "$1" in
  ps) echo 'db|postgres:15-alpine|5432/tcp' ; exit 0 ;;
  exec) ;;
  *) exit 0 ;;
esac
shift
shift
if [ "$1" = printenv ]; then ` + printenv + `; fi
u=""; d=""; sql=""; anterior=""
for a in "$@"; do
  case "$anterior" in
    -U) u="$a" ;;
    -d) d="$a" ;;
    -c) sql="$a" ;;
  esac
  anterior="$a"
done
if [ "$u" != '` + aceito + `' ]; then
  >&2 echo "psql: error: FATAL: role $u does not exist"; exit 2
fi
if [ -z "$d" ] && [ "$u" != postgres ]; then
  >&2 echo "psql: error: FATAL: database $u does not exist"; exit 2
fi
case "$sql" in
  *server_version*) echo 15.8 ;;
  *pg_is_in_recovery*) echo f ;;
  *max_wal_senders*) echo 10 ;;
  *wal_level*) echo replica ;;
  *archive_mode*) echo off ;;
  *"pg_database_size(d.datname)"*) printf 'loja|%s|UTF8|1024|0\npostgres|%s|UTF8|2048|0\n' "$u" "$u" ;;
  *) echo "" ;;
esac
`
	if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(falso), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, nome := range []string{"ss", "netstat"} {
		if err := os.WriteFile(filepath.Join(dir, nome), []byte("#!/bin/sh\nexit 1\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func rodarComDockerE1(t *testing.T, dir, script string) []byte {
	t.Helper()
	cmd := exec.Command("bash", "-s")
	cmd.Env = append(os.Environ(), "PATH="+dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	cmd.Stdin = strings.NewReader(script)
	saida, err := cmd.Output()
	if err != nil {
		t.Fatalf("sonda falhou: %v\n%s", err, saida)
	}
	return saida
}

func TestCA15_TI29_SondaUsaOUsuarioDoContainer(t *testing.T) {
	for _, usuario := range []string{"app", ""} {
		t.Run("POSTGRES_USER="+usuario, func(t *testing.T) {
			var p sondaPostgres
			saida := rodarComDockerE1(t, dockerDePostgresE1(t, usuario), ProbePostgres)
			if err := json.Unmarshal(saida, &p); err != nil {
				t.Fatalf("JSON: %v\n%s", err, saida)
			}
			if len(p.Instancias) != 1 {
				t.Fatalf("instâncias = %+v", p.Instancias)
			}
			inst := p.Instancias[0]
			if inst.Estado != "ativo" || len(inst.Bases) != 2 {
				t.Errorf("estado = %q motivo = %q bases = %+v, esperado ativo com 2 bases", inst.Estado, inst.Motivo, inst.Bases)
			}
		})
	}
}

func TestCA15_TI29_SondaDeEsquemaUsaOUsuarioDoContainer(t *testing.T) {
	dir := dockerDePostgresE1(t, "app")
	registro := filepath.Join(dir, "chamadas")
	falso, err := os.ReadFile(filepath.Join(dir, "docker"))
	if err != nil {
		t.Fatal(err)
	}
	comRegistro := strings.Replace(string(falso), "#!/bin/sh\n", "#!/bin/sh\necho \"$@\" >> "+registro+"\n", 1)
	if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(comRegistro), 0o755); err != nil {
		t.Fatal(err)
	}

	rodarComDockerE1(t, dir, "DOCKKEEPER_ESQUEMA_CONTAINER=db\nDOCKKEEPER_ESQUEMA_BASE=loja\nDOCKKEEPER_ESQUEMA_PORTA=5432\n"+ProbeSchema)

	chamadas, err := os.ReadFile(registro)
	if err != nil {
		t.Fatalf("o docker falso não foi chamado: %v", err)
	}
	if !strings.Contains(string(chamadas), "psql -U app ") || strings.Contains(string(chamadas), "psql -U postgres") {
		t.Errorf("chamadas ao docker:\n%s", chamadas)
	}
}
