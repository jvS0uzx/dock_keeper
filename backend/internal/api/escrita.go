package api

import (
	"errors"
	"log"
	"net/http"
)

type erroDeEscrita struct {
	status  int
	publico string
	causa   error
}

func (e erroDeEscrita) Error() string {
	if e.causa == nil {
		return e.publico
	}
	return e.publico + ": " + e.causa.Error()
}

func (e erroDeEscrita) Unwrap() error { return e.causa }

func recusar(motivo string) erroDeEscrita {
	return erroDeEscrita{status: http.StatusConflict, publico: motivo}
}

func falhou(publico string, causa error) erroDeEscrita {
	return erroDeEscrita{status: http.StatusInternalServerError, publico: publico, causa: causa}
}

func responderErroDeEscrita(w http.ResponseWriter, err error, contexto, padrao string) {
	var e erroDeEscrita
	if errors.As(err, &e) {
		if e.causa != nil {
			log.Printf("[API] %s: %v", contexto, e.causa)
		}
		writeError(w, e.status, e.publico)
		return
	}
	log.Printf("[API] %s: %v", contexto, err)
	writeError(w, http.StatusInternalServerError, padrao)
}
