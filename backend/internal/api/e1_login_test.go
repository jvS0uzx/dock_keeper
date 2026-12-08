package api

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"github.com/jvS0uzx/dock_keeper/internal/auth"
	"github.com/jvS0uzx/dock_keeper/internal/database"
)

func loginPelaRota(rotas http.Handler, usuarioJSON, senha string) int {
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login",
		strings.NewReader(`{"username":"`+usuarioJSON+`","password":"`+senha+`"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	rotas.ServeHTTP(rec, req)
	return rec.Code
}

type errosDoBanco struct {
	logger.Interface
	mu    sync.Mutex
	erros []error
}

func (e *errosDoBanco) Trace(_ context.Context, _ time.Time, _ func() (string, int64), err error) {
	if err == nil || errors.Is(err, gorm.ErrRecordNotFound) {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.erros = append(e.erros, err)
}

func TestCA08_TI15_ByteNuloNoLoginE401EContaNoLimite(t *testing.T) {
	setupAuditAPI(t)
	rotas := Routes(testConfig())

	var codigos []int
	for range defaultLoginMaxPerUser + 1 {
		codigos = append(codigos, loginPelaRota(rotas, `adm\u0000in`, "x"))
	}
	for i, c := range codigos {
		quer := http.StatusUnauthorized
		if i == defaultLoginMaxPerUser {
			quer = http.StatusTooManyRequests
		}
		if c != quer {
			t.Fatalf("respostas = %v, esperado %d vezes 401 e depois 429", codigos, defaultLoginMaxPerUser)
		}
	}
}

func TestCA08_TI15_AuthNaoConsultaOBancoComByteNulo(t *testing.T) {
	setupAuditAPI(t)
	coletor := &errosDoBanco{Interface: logger.Discard}
	original := database.DB
	database.DB = original.Session(&gorm.Session{Logger: coletor})
	defer func() { database.DB = original }()

	if _, err := auth.Login("adm\x00in", "x"); !errors.Is(err, auth.ErrInvalidCredentials) {
		t.Errorf("auth.Login = %v, esperado ErrInvalidCredentials", err)
	}
	if conta := auth.ContaDoLogin(" Adm\x00in "); conta != "adm\x00in" {
		t.Errorf("ContaDoLogin = %q", conta)
	}
	if len(coletor.erros) != 0 {
		t.Errorf("consultas que falharam no banco: %v", coletor.erros)
	}
}

func TestCA09_TI16_LoginRecusadoRegistraOUsuarioTentado(t *testing.T) {
	setupAuditAPI(t)
	sessaoReal(t, "e1-alice", auth.RoleViewer)
	limparAuditoria(t)
	rotas := Routes(testConfig())

	loginPelaRota(rotas, "e1-alice", "senha-errada-123")
	loginPelaRota(rotas, "e1-fantasma", "senha-errada-123")
	loginPelaRota(rotas, `adm\u0000in`, "senha-errada-123")
	var ultimo int
	for range defaultLoginMaxPerUser + 1 {
		ultimo = loginPelaRota(rotas, "e1-bloqueado", "senha-errada-123")
	}
	if ultimo != http.StatusTooManyRequests {
		t.Fatalf("preparação: último status %d, esperado 429", ultimo)
	}

	linhas := linhasDe(t, "auth.login")
	quer := map[string]int{"e1-alice": 1, "e1-fantasma": 1, "adm�in": 1, "e1-bloqueado": defaultLoginMaxPerUser + 1}
	vistos := map[string]int{}
	for _, l := range linhas {
		if l.Result != "denied" || l.TargetType != "user" {
			t.Errorf("linha %q: result=%q target_type=%q, esperado denied e user", l.TargetLabel, l.Result, l.TargetType)
		}
		vistos[l.TargetLabel]++
	}
	for rotulo, n := range quer {
		if vistos[rotulo] != n {
			t.Errorf("target_label %q: %d linhas, esperado %d (vistos: %v)", rotulo, vistos[rotulo], n, vistos)
		}
	}
}

func TestCA12_TI25_RajadaDe100LoginsConfereNoMaximoOLimite(t *testing.T) {
	setupAuditAPI(t)
	sessaoReal(t, "e1-rajada", auth.RoleViewer)
	rotas := Routes(testConfig())

	codigos := make(chan int, 100)
	largada := make(chan struct{})
	var wg sync.WaitGroup
	for range 100 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-largada
			codigos <- loginPelaRota(rotas, "e1-rajada", "senha-errada-123")
		}()
	}
	close(largada)
	wg.Wait()
	close(codigos)

	porCodigo := map[int]int{}
	for c := range codigos {
		porCodigo[c]++
	}
	if porCodigo[401] > defaultLoginMaxPerUser || porCodigo[401]+porCodigo[429] != 100 {
		t.Errorf("respostas = %v, esperado no máximo %d 401 e o resto 429", porCodigo, defaultLoginMaxPerUser)
	}
}
