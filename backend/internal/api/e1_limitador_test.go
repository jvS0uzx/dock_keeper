package api

import (
	"net/http"
	"os"
	"os/exec"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jvS0uzx/dock_keeper/internal/auth"
)

func trocarConferencia(t *testing.T, falsa func(string, string) (auth.Session, error)) {
	t.Helper()
	original := conferirLogin
	conferirLogin = falsa
	t.Cleanup(func() { conferirLogin = original })
}

func TestCA12_TI25_SoOLimiteChegaAConferirASenha(t *testing.T) {
	setupAuditAPI(t)
	var chamadas atomic.Int32
	trocarConferencia(t, func(_, senha string) (auth.Session, error) {
		chamadas.Add(1)
		time.Sleep(50 * time.Millisecond)
		if senha == "certa" {
			return auth.Session{}, nil
		}
		return auth.Session{}, auth.ErrInvalidCredentials
	})
	rotas := Routes(testConfig())

	var recusadas401, recusadas429 atomic.Int32
	largada := make(chan struct{})
	var wg sync.WaitGroup
	for range 100 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-largada
			switch loginPelaRota(rotas, "e1-conta-rajada", "errada") {
			case http.StatusUnauthorized:
				recusadas401.Add(1)
			case http.StatusTooManyRequests:
				recusadas429.Add(1)
			}
		}()
	}
	close(largada)
	wg.Wait()

	if n := chamadas.Load(); n > defaultLoginMaxPerUser || n != recusadas401.Load() || recusadas429.Load() != 100-n {
		t.Errorf("conferências=%d 401=%d 429=%d, esperado no máximo %d conferências", n, recusadas401.Load(), recusadas429.Load(), defaultLoginMaxPerUser)
	}

	for range 3 {
		loginPelaRota(rotas, "e1-conta-zera", "errada")
	}
	loginPelaRota(rotas, "e1-conta-zera", "certa")
	for i := range defaultLoginMaxPerUser {
		if c := loginPelaRota(rotas, "e1-conta-zera", "errada"); c != http.StatusUnauthorized {
			t.Fatalf("depois do sucesso a conta não zerou: tentativa %d respondeu %d", i+1, c)
		}
	}

	limpas := Routes(testConfig())
	for i := range 40 {
		if c := loginPelaRota(limpas, "e1-conta-sucesso", "certa"); c != http.StatusOK {
			t.Fatalf("sucesso %d respondeu %d: sucesso não conta para o IP", i+1, c)
		}
	}
}

func TestCA12_TI25_ErroInternoDevolveAReserva(t *testing.T) {
	setupAuditAPI(t)
	trocarConferencia(t, func(string, string) (auth.Session, error) {
		return auth.Session{}, auth.ErrSessionStore
	})
	rotas := Routes(testConfig())

	for i := range defaultLoginMaxPerIP + 1 {
		if c := loginPelaRota(rotas, "e1-conta-500", "x"); c != http.StatusInternalServerError {
			t.Fatalf("tentativa %d respondeu %d, esperado 500: erro interno não conta", i+1, c)
		}
	}
}

func TestCA16_TI31_LimitadorDeIngestaoLeOAmbienteTarde(t *testing.T) {
	if os.Getenv("DK_E1_FILHO") == "1" {
		os.Setenv("LOGIN_RATE_MAX_KEYS", "7")
		if got := limitadorDeIngestao().maxKeys; got != 7 {
			t.Fatalf("maxKeys = %d, esperado 7", got)
		}
		return
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestCA16_TI31_LimitadorDeIngestaoLeOAmbienteTarde$")
	cmd.Env = append(os.Environ(), "DK_E1_FILHO=1", "LOGIN_RATE_MAX_KEYS=", "DATABASE_URL=", "TEST_EXIGE_BANCO=")
	if saida, err := cmd.CombinedOutput(); err != nil {
		t.Errorf("%v\n%s", err, saida)
	}
}
