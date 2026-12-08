package database

import (
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
)

func bancoAntesDaE1(t *testing.T) *gorm.DB {
	t.Helper()
	db := bancoVazio(t)
	if err := Migrate(db); err != nil {
		t.Fatalf("migrar: %v", err)
	}
	for _, sql := range []string{
		"DROP INDEX IF EXISTS uq_alerts_key_vivo",
		"DELETE FROM schema_migrations WHERE versao > 20",
		"DELETE FROM migracao_limpeza WHERE versao > 20",
	} {
		if err := db.Exec(sql).Error; err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	return db
}

func alertaDaE1(t *testing.T, db *gorm.DB, chave, status, entrega string) Alert {
	t.Helper()
	agora := time.Now().UTC()
	a := Alert{Key: chave, Text: chave, Severity: "critical", Status: status, Delivery: entrega, CreatedAt: agora, LastSeenAt: &agora}
	if err := db.Create(&a).Error; err != nil {
		t.Fatalf("semear %q: %v", chave, err)
	}
	return a
}

func linhasLimpas(t *testing.T, db *gorm.DB, versao int) int64 {
	t.Helper()
	var n int64
	if err := db.Raw("SELECT COALESCE(sum(linhas), 0) FROM migracao_limpeza WHERE versao = ?", versao).Scan(&n).Error; err != nil {
		t.Fatalf("ler migracao_limpeza: %v", err)
	}
	return n
}

func TestCA05_TI09_Migracao021FechaDuplicadoECriaIndiceUnico(t *testing.T) {
	db := bancoAntesDaE1(t)
	velho := alertaDaE1(t, db, "e1:dup", AlertStatusOpen, AlertDeliveryEnviado)
	novo := alertaDaE1(t, db, "e1:dup", AlertStatusOpen, AlertDeliveryEnviado)

	if err := Migrate(db); err != nil {
		t.Fatalf("migrar: %v", err)
	}

	var vivos []uint
	db.Model(&Alert{}).Where("key = ? AND status <> ?", "e1:dup", AlertStatusResolved).Pluck("id", &vivos)
	if len(vivos) != 1 || vivos[0] != novo.ID {
		t.Errorf("abertas = %v, esperado só %d (a velha era %d)", vivos, novo.ID, velho.ID)
	}
	if n := linhasLimpas(t, db, 21); n != 1 {
		t.Errorf("migracao_limpeza da 021 = %d, esperado 1", n)
	}

	agora := time.Now().UTC()
	err := db.Create(&Alert{Key: "e1:dup", Text: "x", Severity: "critical", Status: AlertStatusOpen, Delivery: AlertDeliveryPendente, CreatedAt: agora}).Error
	if err == nil || !strings.Contains(err.Error(), "23505") || !strings.Contains(err.Error(), "uq_alerts_key_vivo") {
		t.Errorf("segunda linha aberta: erro = %v, esperado 23505 em uq_alerts_key_vivo", err)
	}
}

func TestCA06_TI12_Migracao022DispensaReconhecidoSemCanal(t *testing.T) {
	db := bancoAntesDaE1(t)
	a := alertaDaE1(t, db, "e1:acked", AlertStatusAcked, AlertDeliverySemCanal)
	if err := db.Create(&AlertDelivery{AlertID: a.ID, Canal: "webhook", Status: AlertDeliverySemCanal}).Error; err != nil {
		t.Fatalf("semear a entrega: %v", err)
	}

	if err := Migrate(db); err != nil {
		t.Fatalf("migrar: %v", err)
	}

	var depois Alert
	db.First(&depois, a.ID)
	if depois.Delivery != AlertDeliveryDispensado {
		t.Errorf("delivery = %q, esperado dispensado", depois.Delivery)
	}
	var linha AlertDelivery
	db.Where("alert_id = ?", a.ID).Take(&linha)
	if linha.Status != AlertDeliveryDispensado {
		t.Errorf("alert_deliveries = %q, esperado dispensado", linha.Status)
	}
	if n := linhasLimpas(t, db, 22); n != 1 {
		t.Errorf("migracao_limpeza da 022 = %d, esperado 1", n)
	}
}
