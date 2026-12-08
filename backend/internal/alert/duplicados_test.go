package alert

import (
	"testing"
	"time"

	"github.com/jvS0uzx/dock_keeper/internal/database"
)

func abertosDaChave(t *testing.T, chave string) []database.Alert {
	t.Helper()

	var linhas []database.Alert
	if err := database.DB.Where("key = ? AND status <> ?", chave, database.AlertStatusResolved).
		Order("id asc").Find(&linhas).Error; err != nil {
		t.Fatalf("ler alertas abertos de %q: %v", chave, err)
	}
	return linhas
}

func linhaAberta(t *testing.T, chave, texto string, visto time.Time) database.Alert {
	t.Helper()

	a := database.Alert{
		Key: chave, Severity: "high", Text: texto, Status: database.AlertStatusOpen,
		Delivery: database.AlertDeliveryEnviado, CreatedAt: visto, LastSeenAt: &visto, LastNotifiedAt: &visto,
	}
	if err := database.DB.Create(&a).Error; err != nil {
		t.Fatalf("gravar alerta aberto de %q: %v", chave, err)
	}
	return a
}

func semIndiceDeAlertaVivo(t *testing.T) {
	t.Helper()

	if err := database.DB.Exec("DROP INDEX IF EXISTS uq_alerts_key_vivo").Error; err != nil {
		t.Fatalf("remover o índice de alerta vivo: %v", err)
	}
	t.Cleanup(func() {
		database.DB.Where("key LIKE ?", prefixoFila+"%").Delete(&database.Alert{})
		recriar := "CREATE UNIQUE INDEX IF NOT EXISTS uq_alerts_key_vivo ON alerts (key) WHERE status <> 'resolved'"
		if err := database.DB.Exec(recriar).Error; err != nil {
			t.Errorf("recriar o índice de alerta vivo: %v", err)
		}
	})
}

func TestIncidenteForaDaJanelaNaoDeixaODuploAberto(t *testing.T) {
	setupFila(t)
	t.Setenv("ALERT_RESUME_HOURS", "24")
	chave := prefixoFila + "duplo-fora-da-janela"

	Enqueue(Entrada{Key: chave, Text: "[ALERTA] Container web está exited na terça"})
	dispatchPending(time.Now().UTC())
	envelhecer(t, chave, 72*time.Hour)
	antigo := alertaDaChave(t, chave)

	if !Enqueue(Entrada{Key: chave, Text: "[ALERTA] Container web está exited na sexta"}) {
		t.Fatal("o incidente de sexta não foi enfileirado")
	}

	abertos := abertosDaChave(t, chave)
	if len(abertos) != 1 || abertos[0].Text != "[ALERTA] Container web está exited na sexta" {
		t.Fatalf("%d alerta(s) aberto(s) para a chave, esperado só o de sexta: %+v", len(abertos), abertos)
	}

	var velho database.Alert
	database.DB.First(&velho, antigo.ID)
	if velho.Status != database.AlertStatusResolved || velho.ResolvedAt == nil {
		t.Fatalf("o alerta de terça ficou %s (resolved_at=%v), esperado resolved", velho.Status, velho.ResolvedAt)
	}
	if velho.ResolvedAt.Sub(*antigo.LastSeenAt).Abs() > time.Second {
		t.Errorf("resolved_at = %v, esperado o último momento em que o painel viu a condição (%v)", velho.ResolvedAt, antigo.LastSeenAt)
	}
	if velho.Text != antigo.Text {
		t.Errorf("o texto do alerta de terça mudou para %q", velho.Text)
	}
	if n := len(alertasDaChave(t, chave+sufixoRecuperacao)); n != 0 {
		t.Errorf("%d aviso(s) de recuperação para o alerta substituído; o incidente continua vivo na linha nova", n)
	}
}

func TestRecuperadoFechaTodasAsLinhasAbertasDaChave(t *testing.T) {
	setupFila(t)
	semIndiceDeAlertaVivo(t)
	chave := prefixoFila + "duplo-recuperado"
	base := time.Now().UTC().Add(-3 * time.Hour)
	linhaAberta(t, chave, "[ALERTA] Container web está exited", base)
	linhaAberta(t, chave, "[ALERTA] Container web está exited", base.Add(time.Hour))

	Recovered(Entrada{Key: chave, Text: "[INFO] Recuperado - Container web voltou a rodar"})

	if abertos := abertosDaChave(t, chave); len(abertos) != 0 {
		t.Errorf("%d linha(s) da chave continuaram abertas depois da recuperação", len(abertos))
	}
	if n := len(alertasDaChave(t, chave+sufixoRecuperacao)); n != 1 {
		t.Errorf("%d aviso(s) de recuperação, esperado 1 para as duas linhas", n)
	}
}
