package alert

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jvS0uzx/dock_keeper/internal/database"
	"github.com/jvS0uzx/dock_keeper/internal/observabilidade"
)

func vivosDaChave(t *testing.T, chave string) []database.Alert {
	t.Helper()
	var linhas []database.Alert
	err := database.DB.Where("key = ? AND status <> ?", chave, database.AlertStatusResolved).
		Order("id").Find(&linhas).Error
	if err != nil {
		t.Fatalf("ler %q: %v", chave, err)
	}
	return linhas
}

func TestCA05_TI07_CinquentaAberturasSimultaneasDeixamUmaLinha(t *testing.T) {
	setupFila(t)
	for rodada := range 5 {
		chave := prefixoFila + "e1-rajada-" + string(rune('a'+rodada))
		var enfileirados atomic.Int32
		var wg sync.WaitGroup
		largada := make(chan struct{})
		for range 50 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-largada
				if Enqueue(Entrada{Key: chave, Text: "[CRITICO] rajada"}) {
					enfileirados.Add(1)
				}
			}()
		}
		close(largada)
		wg.Wait()

		if n := len(vivosDaChave(t, chave)); n != 1 {
			t.Errorf("rodada %d: %d linhas abertas, esperado 1", rodada, n)
		}
		if n := enfileirados.Load(); n != 1 {
			t.Errorf("rodada %d: %d retornos verdadeiros, esperado 1", rodada, n)
		}
	}
}

func TestCA05_TI08_LinhaVelhaFechaENasceOutra(t *testing.T) {
	setupFila(t)
	t.Setenv("ALERT_RESUME_HOURS", "24")
	chave := prefixoFila + "e1-velha"
	Enqueue(Entrada{Key: chave, Text: "[CRITICO] ontem"})
	velha := alertaDaChave(t, chave)
	envelhecer(t, chave, 25*time.Hour)

	if !Enqueue(Entrada{Key: chave, Text: "[CRITICO] hoje"}) {
		t.Fatal("o incidente novo não foi enfileirado")
	}
	vivos := vivosDaChave(t, chave)
	if len(vivos) != 1 || vivos[0].ID == velha.ID {
		t.Fatalf("abertas = %+v, esperada só a nova", vivos)
	}
}

func presoSemCanal(t *testing.T, chave string, idade time.Duration) database.Alert {
	t.Helper()
	quando := time.Now().UTC().Add(-idade)
	a := database.Alert{
		Key: chave, Text: "[CRITICO] " + chave, Severity: "critical",
		Status: database.AlertStatusOpen, Delivery: database.AlertDeliverySemCanal,
		CreatedAt: quando, LastSeenAt: &quando,
	}
	if err := database.DB.Create(&a).Error; err != nil {
		t.Fatalf("semear %q: %v", chave, err)
	}
	return a
}

func TestCA06_TI10_RetomadaValeParaQualquerCanalEDispensaOVelho(t *testing.T) {
	semCanal(t)
	t.Setenv("ALERT_RESUME_HOURS", "24")
	t.Setenv("ALERT_WEBHOOK_URL", "")
	t.Setenv("ALERT_NTFY_URL", "")
	t.Setenv("ALERT_NTFY_TOPIC", "")
	var posts atomic.Int32
	receptor := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { posts.Add(1) }))
	t.Cleanup(receptor.Close)

	recente := presoSemCanal(t, prefixoFila+"e1-recente", time.Hour)
	velho := presoSemCanal(t, prefixoFila+"e1-velho", 25*time.Hour)
	if err := database.DB.Create(&database.AlertDelivery{
		AlertID: velho.ID, Canal: CanalWebhook, Status: database.AlertDeliverySemCanal,
	}).Error; err != nil {
		t.Fatalf("semear a entrega do velho: %v", err)
	}
	observabilidade.AlertasSemCanal.Add(2)
	antes := observabilidade.AlertasSemCanal.Value()

	dispatchPending(time.Now().UTC())
	if alertaDaChave(t, recente.Key).Delivery != database.AlertDeliverySemCanal ||
		alertaDaChave(t, velho.Key).Delivery != database.AlertDeliverySemCanal {
		t.Fatal("sem canal nenhum os dois deveriam seguir sem_canal")
	}

	t.Setenv("ALERT_WEBHOOK_URL", receptor.URL)
	dispatchPending(time.Now().UTC())

	if got := alertaDaChave(t, recente.Key).Delivery; got != database.AlertDeliveryEnviado {
		t.Errorf("recente: delivery = %q, esperado enviado", got)
	}
	if n := posts.Load(); n != 1 {
		t.Errorf("POSTs = %d, esperado 1", n)
	}
	if got := alertaDaChave(t, velho.Key).Delivery; got != database.AlertDeliveryDispensado {
		t.Errorf("velho: delivery = %q, esperado dispensado", got)
	}
	if got := linhasDeEntrega(t, velho.Key)[CanalWebhook].Status; got != database.AlertDeliveryDispensado {
		t.Errorf("linha de entrega do velho = %q, esperado dispensado", got)
	}
	if got := observabilidade.AlertasSemCanal.Value(); got != antes-2 {
		t.Errorf("medidor = %d, esperado %d", got, antes-2)
	}
}

func semCanalNenhum(t *testing.T) {
	t.Helper()
	semCanal(t)
	t.Setenv("ALERT_WEBHOOK_URL", "")
	t.Setenv("ALERT_NTFY_URL", "")
	t.Setenv("ALERT_NTFY_TOPIC", "")
}

func presosDaChave(t *testing.T, chave string) int64 {
	t.Helper()
	var n int64
	err := database.DB.Model(&database.Alert{}).
		Where("key = ? AND delivery = ? AND status <> ?", chave, database.AlertDeliverySemCanal, database.AlertStatusResolved).
		Count(&n).Error
	if err != nil {
		t.Fatalf("contar presos de %q: %v", chave, err)
	}
	return n
}

func conferirDispensado(t *testing.T, chave string, medidorAntes int64) {
	t.Helper()
	a := alertaDaChave(t, chave)
	if a.Status != database.AlertStatusAcked || a.Delivery != database.AlertDeliveryDispensado || a.NextAttemptAt != nil {
		t.Errorf("status=%q delivery=%q next=%v, esperado acked, dispensado, nulo", a.Status, a.Delivery, a.NextAttemptAt)
	}
	if n := presosDaChave(t, chave); n != 0 {
		t.Errorf("%d linha(s) que o /readyz conta como presas sem canal, esperado 0", n)
	}
	if got := observabilidade.AlertasSemCanal.Value(); got != medidorAntes {
		t.Errorf("medidor = %d, esperado %d", got, medidorAntes)
	}
}

func TestCA06_ReconhecidoAindaPendenteEDespachadoSemCanalFicaDispensado(t *testing.T) {
	semCanalNenhum(t)
	chave := prefixoFila + "e1-ack-pendente"
	if !Enqueue(Entrada{Key: chave, Text: "[CRITICO] reconhecido antes do despacho"}) {
		t.Fatal("o alerta não foi enfileirado")
	}
	if _, err := Reconhecer(context.Background(), alertaDaChave(t, chave).ID, 1, time.Now()); err != nil {
		t.Fatalf("reconhecer: %v", err)
	}
	antes := observabilidade.AlertasSemCanal.Value()

	dispatchPending(time.Now().UTC())

	conferirDispensado(t, chave, antes)
}

func TestCA06_ReconhecidoEntreAReservaEAEntregaSemCanalFicaDispensado(t *testing.T) {
	semCanalNenhum(t)
	chave := prefixoFila + "e1-ack-na-reserva"
	if !Enqueue(Entrada{Key: chave, Text: "[CRITICO] reconhecido durante o despacho"}) {
		t.Fatal("o alerta não foi enfileirado")
	}
	reservado := alertaDaChave(t, chave)
	if err := database.DB.Create(&database.AlertDelivery{
		AlertID: reservado.ID, Canal: CanalWebhook, Status: database.AlertDeliveryPendente,
	}).Error; err != nil {
		t.Fatalf("semear a entrega: %v", err)
	}
	if _, err := Reconhecer(context.Background(), reservado.ID, 1, time.Now()); err != nil {
		t.Fatalf("reconhecer: %v", err)
	}
	antes := observabilidade.AlertasSemCanal.Value()

	entregarAlerta(reservado, canaisAtivos(), time.Now().UTC())

	conferirDispensado(t, chave, antes)
	if got := linhasDeEntrega(t, chave)[CanalWebhook].Status; got != database.AlertDeliveryDispensado {
		t.Errorf("linha de entrega = %q, esperado dispensado", got)
	}
}

func TestCA06_AbertoDespachadoSemCanalSegueSemCanal(t *testing.T) {
	semCanalNenhum(t)
	chave := prefixoFila + "e1-aberto-sem-canal"
	if !Enqueue(Entrada{Key: chave, Text: "[CRITICO] aberto sem canal"}) {
		t.Fatal("o alerta não foi enfileirado")
	}
	antes := observabilidade.AlertasSemCanal.Value()

	dispatchPending(time.Now().UTC())

	a := alertaDaChave(t, chave)
	if a.Status != database.AlertStatusOpen || a.Delivery != database.AlertDeliverySemCanal {
		t.Errorf("status=%q delivery=%q, esperado open e sem_canal", a.Status, a.Delivery)
	}
	if got := observabilidade.AlertasSemCanal.Value(); got != antes+1 {
		t.Errorf("medidor = %d, esperado %d", got, antes+1)
	}
}
