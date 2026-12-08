package discovery

import (
	"testing"
	"time"
)

func TestCA16_TI31_RetencaoDeHostsLidaTarde(t *testing.T) {
	t.Setenv("HOST_RETENTION_DAYS", "7")
	if got := retencaoDeHosts(); got != 7*24*time.Hour {
		t.Errorf("retencaoDeHosts() = %s, esperado 168h", got)
	}
}
