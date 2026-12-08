package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"

	"github.com/jvS0uzx/dock_keeper/internal/alert"
	"github.com/jvS0uzx/dock_keeper/internal/auth"
	"github.com/jvS0uzx/dock_keeper/internal/database"
	"github.com/jvS0uzx/dock_keeper/internal/observabilidade"
	"github.com/jvS0uzx/dock_keeper/internal/ssh"
)

func idDe(t *testing.T, username string) string {
	t.Helper()
	var u database.User
	if err := database.DB.Where("username = ?", username).Take(&u).Error; err != nil {
		t.Fatalf("usuário %s: %v", username, err)
	}
	return uintStr(u.ID)
}

func TestCA06_TI11_ReconhecerDispensaAEntregaSemCanal(t *testing.T) {
	setupAuditAPI(t)
	database.DB.Where("delivery = ?", database.AlertDeliverySemCanal).Delete(&database.Alert{})
	sess := sessaoReal(t, "e1-ack", auth.RoleAdmin)

	agora := time.Now().UTC()
	a := database.Alert{Key: "e1:ack", Text: "preso", Severity: "critical", Status: database.AlertStatusOpen,
		Delivery: database.AlertDeliverySemCanal, CreatedAt: agora, LastSeenAt: &agora}
	if err := database.DB.Create(&a).Error; err != nil {
		t.Fatalf("semear: %v", err)
	}
	t.Cleanup(func() { database.DB.Delete(&database.Alert{}, a.ID) })
	if err := database.DB.Create(&database.AlertDelivery{AlertID: a.ID, Canal: "webhook", Status: database.AlertDeliverySemCanal}).Error; err != nil {
		t.Fatalf("semear a entrega: %v", err)
	}
	observabilidade.AlertasSemCanal.Add(1)
	antes := observabilidade.AlertasSemCanal.Value()

	rec := pedirComSessao(t, http.MethodPost, "/api/alerts/ack?id="+uintStr(a.ID), "", sess)
	if rec.Code != http.StatusOK {
		t.Fatalf("ack: %d %s", rec.Code, rec.Body.String())
	}

	var depois database.Alert
	database.DB.First(&depois, a.ID)
	if depois.Status != database.AlertStatusAcked || depois.Delivery != database.AlertDeliveryDispensado || depois.NextAttemptAt != nil {
		t.Errorf("status=%q delivery=%q next=%v, esperado acked, dispensado, nulo", depois.Status, depois.Delivery, depois.NextAttemptAt)
	}
	var linha database.AlertDelivery
	database.DB.Where("alert_id = ?", a.ID).Take(&linha)
	if linha.Status != database.AlertDeliveryDispensado {
		t.Errorf("alert_deliveries = %q, esperado dispensado", linha.Status)
	}
	if got := observabilidade.AlertasSemCanal.Value(); got != antes-1 {
		t.Errorf("medidor = %d, esperado %d", got, antes-1)
	}
	_, corpo := readyz(t, "/api/readyz", true)
	if n, _ := corpo["alertas_sem_canal"].(float64); n != 0 {
		t.Errorf("alertas_sem_canal = %v, esperado 0", corpo["alertas_sem_canal"])
	}
	motivos, _ := corpo["degradado"].([]any)
	for _, m := range motivos {
		if strings.Contains(m.(string), "sem canal") {
			t.Errorf("readyz ainda dá o motivo %q", m)
		}
	}
}

func TestCA06_ReconhecidoPendenteDespachadoSemCanalNaoPrendeOAviso(t *testing.T) {
	setupAuditAPI(t)
	t.Cleanup(alert.Init)
	t.Setenv("TELEGRAM_BOT_TOKEN", "")
	t.Setenv("ALERT_WEBHOOK_URL", "")
	t.Setenv("ALERT_NTFY_URL", "")
	t.Setenv("ALERT_NTFY_TOPIC", "")
	alert.Init()
	database.DB.Where("status <> ? AND delivery IN ?", database.AlertStatusResolved,
		[]string{database.AlertDeliveryPendente, database.AlertDeliverySemCanal}).Delete(&database.Alert{})
	sess := sessaoReal(t, "e1-ack-pendente", auth.RoleAdmin)

	agora := time.Now().UTC()
	a := database.Alert{Key: "e1:ack-pendente", Text: "[CRITICO] pendente", Severity: "critical",
		Status: database.AlertStatusOpen, Delivery: database.AlertDeliveryPendente,
		CreatedAt: agora, LastSeenAt: &agora, NextAttemptAt: &agora}
	if err := database.DB.Create(&a).Error; err != nil {
		t.Fatalf("semear: %v", err)
	}
	t.Cleanup(func() { database.DB.Delete(&database.Alert{}, a.ID) })
	antes := observabilidade.AlertasSemCanal.Value()

	rec := pedirComSessao(t, http.MethodPost, "/api/alerts/ack?id="+uintStr(a.ID), "", sess)
	if rec.Code != http.StatusOK {
		t.Fatalf("ack: %d %s", rec.Code, rec.Body.String())
	}
	ctx, cancel := context.WithCancel(context.Background())
	fim := alert.StartDispatcher(ctx)
	cancel()
	<-fim

	var depois database.Alert
	database.DB.First(&depois, a.ID)
	if depois.Status != database.AlertStatusAcked || depois.Delivery != database.AlertDeliveryDispensado {
		t.Errorf("status=%q delivery=%q, esperado acked e dispensado", depois.Status, depois.Delivery)
	}
	if got := observabilidade.AlertasSemCanal.Value(); got != antes {
		t.Errorf("medidor = %d, esperado %d", got, antes)
	}
	_, corpo := readyz(t, "/api/readyz", true)
	if n, _ := corpo["alertas_sem_canal"].(float64); n != 0 {
		t.Errorf("alertas_sem_canal = %v, esperado 0", corpo["alertas_sem_canal"])
	}
	motivos, _ := corpo["degradado"].([]any)
	for _, m := range motivos {
		if strings.Contains(m.(string), "sem canal") {
			t.Errorf("readyz dá o motivo %q", m)
		}
	}
}

func TestCA10_TI18_NaoDesativaAPropriaConta(t *testing.T) {
	setupAuditAPI(t)
	eu := sessaoReal(t, "e1-adm-desativa", auth.RoleAdmin)
	sessaoReal(t, "e1-adm-outro", auth.RoleAdmin)

	rec := pedirComSessao(t, http.MethodPatch, "/api/users?id="+idDe(t, "e1-adm-desativa"), `{"active":false}`, eu)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "própria conta") {
		t.Errorf("desativar a própria conta: %d %s, esperado 409", rec.Code, rec.Body.String())
	}
	if !ativoNoBanco(t, "e1-adm-desativa") {
		t.Error("a própria conta ficou inativa")
	}
}

func TestCA10_TI18_NaoApagaAPropriaConta(t *testing.T) {
	setupAuditAPI(t)
	eu := sessaoReal(t, "e1-adm-apaga", auth.RoleAdmin)
	sessaoReal(t, "e1-adm-segundo", auth.RoleAdmin)

	rec := pedirComSessao(t, http.MethodDelete, "/api/users?id="+idDe(t, "e1-adm-apaga"), "", eu)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "própria conta") {
		t.Errorf("apagar a própria conta: %d %s, esperado 409", rec.Code, rec.Body.String())
	}
	var n int64
	database.DB.Model(&database.User{}).Where("username = ?", "e1-adm-apaga").Count(&n)
	if n != 1 {
		t.Error("a própria conta foi apagada")
	}
}

func TestCA10_TI18_OutroAdminETokenFicamForaDaRegra(t *testing.T) {
	setupAuditAPI(t)
	eu := sessaoReal(t, "e1-adm-a", auth.RoleAdmin)
	sessaoReal(t, "e1-adm-b", auth.RoleAdmin)
	sessaoReal(t, "e1-adm-c", auth.RoleAdmin)

	if rec := pedirComSessao(t, http.MethodPatch, "/api/users?id="+idDe(t, "e1-adm-b"), `{"active":false}`, eu); rec.Code != http.StatusOK {
		t.Errorf("desativar outro admin: %d %s", rec.Code, rec.Body.String())
	}
	token := auth.Session{Username: "api-token", Role: auth.RoleAdmin, Accesses: []auth.Access{{Role: auth.RoleAdmin}}}
	if rec := chamar(t, usersHandler, token, http.MethodDelete, "/api/users?id="+idDe(t, "e1-adm-c"), ""); rec.Code != http.StatusOK {
		t.Errorf("token apagando admin: %d %s", rec.Code, rec.Body.String())
	}
}

func juntas(a, b func() *httptest.ResponseRecorder) (int, int) {
	var ca, cb int
	var wg sync.WaitGroup
	largada := make(chan struct{})
	wg.Add(2)
	go func() { defer wg.Done(); <-largada; ca = a().Code }()
	go func() { defer wg.Done(); <-largada; cb = b().Code }()
	close(largada)
	wg.Wait()
	return ca, cb
}

func TestCA11_TI20_SempreSobraUmAdminGlobal(t *testing.T) {
	c := setupC3(t)
	a1 := usuarioM1(t, "e1-global-1", auth.RoleAdmin)
	a2 := usuarioM1(t, "e1-global-2", auth.RoleAdmin)
	soEstesAtivos(t, a1.ID, a2.ID)
	sessao := func(u database.User) auth.Session {
		s := c.adminGlobal
		s.UserID, s.Username = u.ID, u.Username
		return s
	}
	rebaixa := func(quem, alvo database.User) func() *httptest.ResponseRecorder {
		return func() *httptest.ResponseRecorder {
			return chamar(t, usersHandler, sessao(quem), http.MethodPatch, "/api/users?id="+uintStr(alvo.ID), `{"role":"viewer"}`)
		}
	}

	for rodada := range 20 {
		database.DB.Model(&database.User{}).Where("id IN ?", []uint{a1.ID, a2.ID}).Updates(map[string]any{"role": auth.RoleAdmin, "active": true})
		um, dois := juntas(rebaixa(a1, a2), rebaixa(a2, a1))

		var admins int64
		database.DB.Model(&database.User{}).Where("id IN ? AND active AND role = ?", []uint{a1.ID, a2.ID}, auth.RoleAdmin).Count(&admins)
		if admins < 1 || (um == http.StatusOK && dois == http.StatusOK) {
			t.Fatalf("rodada %d: respostas %d e %d, admins globais ativos = %d", rodada, um, dois, admins)
		}
	}
}

func apagarServidoresDoIP(ips ...string) {
	var achados []database.Server
	database.DB.Unscoped().Where("host_ip IN ? OR name LIKE ?", ips, "e1-srv-%").Find(&achados)
	for _, s := range achados {
		ssh.Manager.Stop(s.ID)
		database.DB.Where("server_id = ?", s.ID).Delete(&database.ServerAddress{})
		database.DB.Unscoped().Where("id = ?", s.ID).Delete(&database.Server{})
	}
	database.DB.Where("address IN ?", ips).Delete(&database.ServerAddress{})
}

func TestCA11_TI21_MesmoEnderecoCadastraUmServidorSo(t *testing.T) {
	setupAuditAPI(t)
	const ip = "198.51.100.77"
	apagarServidoresDoIP(ip)
	t.Cleanup(func() { apagarServidoresDoIP(ip) })
	sess := sessaoReal(t, "e1-adm-endereco", auth.RoleAdmin)

	var mu sync.Mutex
	porCodigo := map[int]int{}
	var wg sync.WaitGroup
	largada := make(chan struct{})
	for i := range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-largada
			code := pedirComSessao(t, http.MethodPost, "/api/servers",
				`{"host_ip":"`+ip+`","name":"e1-srv-`+strconv.Itoa(i)+`","user":"root","port":22}`, sess).Code
			mu.Lock()
			porCodigo[code]++
			mu.Unlock()
		}()
	}
	close(largada)
	wg.Wait()

	var n int64
	database.DB.Model(&database.Server{}).Where("host_ip = ?", ip).Count(&n)
	if porCodigo[201] != 1 || porCodigo[409] != 19 || n != 1 {
		t.Errorf("respostas = %v, servidores = %d, esperado 1x201, 19x409 e 1 servidor", porCodigo, n)
	}
}

func TestCA11_TI21_AliasECadastroSimultaneosNaoDividemOEndereco(t *testing.T) {
	setupAuditAPI(t)
	const base, disputado = "198.51.100.78", "198.51.100.79"
	apagarServidoresDoIP(base, disputado)
	t.Cleanup(func() { apagarServidoresDoIP(base, disputado) })
	sess := sessaoReal(t, "e1-adm-alias", auth.RoleAdmin)
	dono := servidorDeRename(t, "e1-srv-dono-do-alias", base, nil)

	for rodada := range 20 {
		var outros []database.Server
		database.DB.Unscoped().Where("host_ip = ?", disputado).Find(&outros)
		for _, s := range outros {
			ssh.Manager.Stop(s.ID)
			database.DB.Where("server_id = ?", s.ID).Delete(&database.ServerAddress{})
			database.DB.Unscoped().Where("id = ?", s.ID).Delete(&database.Server{})
		}
		database.DB.Where("server_id = ?", dono.ID).Delete(&database.ServerAddress{})

		alias, cadastro := juntas(
			func() *httptest.ResponseRecorder {
				return pedirComSessao(t, http.MethodPatch, "/api/servers?id="+dono.ID, `{"aliases":["`+disputado+`"]}`, sess)
			},
			func() *httptest.ResponseRecorder {
				return pedirComSessao(t, http.MethodPost, "/api/servers", `{"host_ip":"`+disputado+`","name":"e1-srv-novo","user":"root","port":22}`, sess)
			})

		var comAlias, comHost int64
		database.DB.Model(&database.ServerAddress{}).Where("server_id = ? AND address = ?", dono.ID, disputado).Count(&comAlias)
		database.DB.Model(&database.Server{}).Where("host_ip = ?", disputado).Count(&comHost)
		if comAlias > 0 && comHost > 0 {
			t.Fatalf("rodada %d (alias %d, cadastro %d): o endereço ficou com 2 donos", rodada, alias, cadastro)
		}
	}
}

func TestCA11_TI22_UsernameEEmailSimultaneosNaoSeCruzam(t *testing.T) {
	c := setupC3(t)
	const disputado = "e1-bob@x.io"
	limparUsuario(t, disputado)
	limparUsuario(t, "e1-carol")
	carol := usuarioM1(t, "e1-carol", auth.RoleViewer)

	for rodada := range 20 {
		database.DB.Where("username = ?", disputado).Delete(&database.User{})
		database.DB.Model(&database.User{}).Where("id = ?", carol.ID).Update("email", "")

		criar, trocar := juntas(
			func() *httptest.ResponseRecorder {
				return chamar(t, usersHandler, c.adminGlobal, http.MethodPost, "/api/users", `{"username":"`+disputado+`","password":"senha-de-teste-1234"}`)
			},
			func() *httptest.ResponseRecorder {
				return chamar(t, usersHandler, c.adminGlobal, http.MethodPatch, "/api/users?id="+uintStr(carol.ID), `{"email":"`+disputado+`"}`)
			})

		if criar < 300 && trocar < 300 {
			t.Fatalf("rodada %d: as duas passaram (%d e %d)", rodada, criar, trocar)
		}
	}
}

func TestCA11_TI23_LimiteDe20PaineisValeEmParalelo(t *testing.T) {
	c := setupC3(t)
	for i := range 19 {
		if rec := criarDashboard(t, c.donoA, "e1-base-"+strconv.Itoa(i), painel(srvC3A, "cpu", "24h", 2)); rec.Code != http.StatusCreated {
			t.Fatalf("preparação %d: %d %s", i, rec.Code, rec.Body.String())
		}
	}

	var mu sync.Mutex
	porCodigo := map[int]int{}
	var wg sync.WaitGroup
	largada := make(chan struct{})
	for i := range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-largada
			code := criarDashboard(t, c.donoA, "e1-extra-"+strconv.Itoa(i), painel(srvC3A, "cpu", "24h", 2)).Code
			mu.Lock()
			porCodigo[code]++
			mu.Unlock()
		}()
	}
	close(largada)
	wg.Wait()

	var total int64
	database.DB.Model(&database.Dashboard{}).Where("owner_user_id = ?", c.donoA.UserID).Count(&total)
	if porCodigo[201] != 1 || porCodigo[400] != 9 || total != 20 {
		t.Errorf("respostas = %v, total = %d, esperado 1x201, 9x400 e 20", porCodigo, total)
	}
}

func TestCA11_TI24_UnidadeComDispositivoNovoNaoEApagada(t *testing.T) {
	setupAuditAPI(t)
	zerarLimiteDeIngestao()
	t.Cleanup(zerarLimiteDeIngestao)
	site := unidadeDeTeste(t, "e1-unidade-corrida")
	convite := emitirConvite(t, site.ID, time.Hour)
	sess := sessaoReal(t, "e1-adm-unidade", auth.RoleAdmin)

	enroll := make(chan int, 1)
	var uma sync.Once
	const gancho = "e1:entre_a_checagem_e_a_remocao"
	err := database.DB.Callback().Query().After("gorm:query").Register(gancho, func(db *gorm.DB) {
		if db.Statement.Table != "device_credentials" {
			return
		}
		uma.Do(func() {
			feito := make(chan struct{})
			go func() {
				enroll <- chamarEnroll(t, convite, "e1-maquina").Code
				close(feito)
			}()
			select {
			case <-feito:
			case <-time.After(2 * time.Second):
			}
		})
	})
	if err != nil {
		t.Fatalf("registrar o gancho: %v", err)
	}
	t.Cleanup(func() { _ = database.DB.Callback().Query().Remove(gancho) })

	remocao := pedirComSessao(t, http.MethodDelete, "/api/sites?id="+uintStr(site.ID), "", sess).Code
	var inscricao int
	select {
	case inscricao = <-enroll:
	case <-time.After(20 * time.Second):
		t.Fatal("o gancho não rodou ou o enroll travou: a remoção precisa recontar device_credentials dentro da transação")
	}

	var unidades, credenciais int64
	database.DB.Model(&database.Site{}).Where("id = ?", site.ID).Count(&unidades)
	database.DB.Model(&database.DeviceCredential{}).Where("site_id = ? AND revoked_at IS NULL", site.ID).Count(&credenciais)
	if inscricao == http.StatusCreated && (unidades != 1 || credenciais != 1 || remocao != http.StatusConflict) {
		t.Errorf("enroll 201, DELETE %d, unidades %d, credenciais ativas %d: a unidade sumiu com dispositivo ativo", remocao, unidades, credenciais)
	}
	if inscricao != http.StatusCreated && unidades != 0 {
		t.Errorf("enroll falhou (%d) e a unidade continua (DELETE %d)", inscricao, remocao)
	}
}

func TestCA11_TI24_VinteRodadasSimultaneasDeEnrollERemocao(t *testing.T) {
	setupAuditAPI(t)
	t.Cleanup(zerarLimiteDeIngestao)
	sess := sessaoReal(t, "e1-adm-rodadas", auth.RoleAdmin)

	for rodada := range 20 {
		zerarLimiteDeIngestao()
		site := unidadeDeTeste(t, "e1-unidade-"+strconv.Itoa(rodada))
		convite := emitirConvite(t, site.ID, time.Hour)

		inscricao, remocao := juntas(
			func() *httptest.ResponseRecorder { return chamarEnroll(t, convite, "e1-m-"+strconv.Itoa(rodada)) },
			func() *httptest.ResponseRecorder {
				return pedirComSessao(t, http.MethodDelete, "/api/sites?id="+uintStr(site.ID), "", sess)
			})

		var unidades, credenciais int64
		database.DB.Model(&database.Site{}).Where("id = ?", site.ID).Count(&unidades)
		database.DB.Model(&database.DeviceCredential{}).Where("site_id = ?", site.ID).Count(&credenciais)
		if inscricao == http.StatusCreated && (unidades != 1 || credenciais != 1) {
			t.Fatalf("rodada %d: enroll 201, DELETE %d, unidades %d, credenciais %d", rodada, remocao, unidades, credenciais)
		}
	}
}
