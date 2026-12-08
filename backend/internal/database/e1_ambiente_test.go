package database

import (
	"testing"
	"time"
)

func TestCA16_TI31_RetencaoDeTendenciaLidaTarde(t *testing.T) {
	t.Setenv("TREND_RETENTION_DAYS", "7")
	if got := retencaoDeTendencia(); got != 7*24*time.Hour {
		t.Errorf("retencaoDeTendencia() = %s, esperado 168h", got)
	}
}

func TestCA11_TravasDistintas(t *testing.T) {
	if TravaDeUsuarios == TravaDeEnderecos || TravaDeUsuarios == int64(travaDeMigracao) || TravaDeEnderecos == int64(travaDeMigracao) {
		t.Errorf("travas repetidas: usuários=%d endereços=%d migração=%d", TravaDeUsuarios, TravaDeEnderecos, travaDeMigracao)
	}
}
