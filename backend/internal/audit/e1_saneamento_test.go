package audit

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/jvS0uzx/dock_keeper/internal/database"
)

func TestCA09_TI17_TextoHostilEGravadoSaneado(t *testing.T) {
	setupAuditDB(t)

	id := Record(Entry{
		Action:        "teste.e1-saneamento",
		TargetType:    "user",
		TargetLabel:   strings.Repeat("ç", 300),
		ActorUsername: "a\x00b",
		Detail:        map[string]any{"motivo": "x\x00y"},
	})
	if id == 0 {
		t.Fatal("o registro não foi gravado")
	}
	t.Cleanup(func() { database.DB.Delete(&database.AuditLog{}, id) })

	var linha database.AuditLog
	if err := database.DB.First(&linha, id).Error; err != nil {
		t.Fatal(err)
	}
	if !utf8.ValidString(linha.TargetLabel) || utf8.RuneCountInString(linha.TargetLabel) != 255 {
		t.Errorf("rótulo com %d runes (válido=%v), esperado 255", utf8.RuneCountInString(linha.TargetLabel), utf8.ValidString(linha.TargetLabel))
	}
	if linha.ActorUsername != "a�b" {
		t.Errorf("ator = %q", linha.ActorUsername)
	}
	if strings.Contains(linha.Detail, `\u0000`) || !strings.Contains(linha.Detail, "x�y") {
		t.Errorf("detalhe = %q", linha.Detail)
	}
}

func TestCA09_TI17_UTF8InvalidoViraSubstituto(t *testing.T) {
	setupAuditDB(t)

	id := Record(Entry{Action: "teste.e1-utf8", TargetLabel: "ad\xffm"})
	if id == 0 {
		t.Fatal("o registro não foi gravado")
	}
	t.Cleanup(func() { database.DB.Delete(&database.AuditLog{}, id) })

	var linha database.AuditLog
	database.DB.First(&linha, id)
	if linha.TargetLabel != "ad�m" {
		t.Errorf("rótulo = %q", linha.TargetLabel)
	}
}
