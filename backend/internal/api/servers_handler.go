package api

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"gorm.io/gorm"

	"github.com/jvS0uzx/dock_keeper/internal/auth"
	"github.com/jvS0uzx/dock_keeper/internal/database"
	"github.com/jvS0uzx/dock_keeper/internal/ssh"
)

type ServerPatchRequest struct {
	Name     *string         `json:"name"`
	User     *string         `json:"user"`
	Port     *int            `json:"port"`
	Aliases  *[]string       `json:"aliases"`
	BehindLB json.RawMessage `json:"behind_lb"`

	AbsenceAlert *bool `json:"absence_alert"`

	CollectNginx  *bool `json:"collect_nginx"`
	CollectBancos *bool `json:"collect_bancos"`
}

type servidorComEnderecos struct {
	database.Server
	Aliases   []string `json:"aliases"`
	Addresses []string `json:"addresses"`
}

func comEnderecos(servers []database.Server) ([]servidorComEnderecos, error) {
	ids := make([]string, 0, len(servers))
	for _, s := range servers {
		ids = append(ids, s.ID)
	}
	todos, err := database.EnderecosPorServidor(ids)
	if err != nil {
		return nil, err
	}
	manuais, err := database.AliasesPorServidor(ids)
	if err != nil {
		return nil, err
	}

	out := make([]servidorComEnderecos, 0, len(servers))
	for _, s := range servers {
		linha := servidorComEnderecos{Server: s, Aliases: manuais[s.ID], Addresses: unirEnderecos(s.HostIP, todos[s.ID])}
		if linha.Aliases == nil {
			linha.Aliases = []string{}
		}
		out = append(out, linha)
	}
	return out, nil
}

type ServerCreateRequest struct {
	HostIP       string `json:"host_ip"`
	Name         string `json:"name"`
	User         string `json:"user"`
	Port         int    `json:"port"`
	CollectNginx bool   `json:"collect_nginx"`
	SiteID       *uint  `json:"site_id"`
}

func (c Config) serversHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		var servers []database.Server
		if err := database.DB.Order("name ASC").Find(&servers).Error; err != nil {
			log.Printf("[API] erro ao listar servidores: %v", err)
			writeError(w, http.StatusInternalServerError, "falha ao listar servidores")
			return
		}
		out, err := comEnderecos(servers)
		if err != nil {
			log.Printf("[API] erro ao ler os endereços dos servidores: %v", err)
			writeError(w, http.StatusInternalServerError, "falha ao listar servidores")
			return
		}
		writeJSON(w, http.StatusOK, out)

	case http.MethodPost:
		var req ServerCreateRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, "corpo inválido")
			return
		}
		req.HostIP = strings.TrimSpace(req.HostIP)
		req.Name = strings.TrimSpace(req.Name)
		if req.HostIP == "" || req.Name == "" {
			writeError(w, http.StatusBadRequest, "host_ip e name são obrigatórios")
			return
		}
		if req.User == "" {
			req.User = "root"
		}
		if req.Port <= 0 || req.Port > 65535 {
			req.Port = ssh.DefaultPort
		}

		server := database.Server{
			HostIP: req.HostIP, Name: req.Name, User: req.User, Port: req.Port,
			CollectNginx: req.CollectNginx, SiteID: req.SiteID,
		}
		err := database.TransacaoComTrava(r.Context(), database.TravaDeEnderecos, func(tx *gorm.DB) error {
			dono, existe, err := database.DonoDoEndereco(tx, req.HostIP, req.SiteID, "")
			if err != nil {
				return falhou("falha ao conferir se o endereço já está em uso", err)
			}
			if existe {
				return recusar("o endereço " + req.HostIP + " já pertence ao servidor " + dono.Descricao() +
					"; renomeie o servidor existente em vez de cadastrar outro")
			}
			if err := tx.Create(&server).Error; err != nil {
				return falhou("falha ao cadastrar servidor", err)
			}
			return nil
		})
		if err != nil {
			responderErroDeEscrita(w, err, "erro ao cadastrar servidor "+req.HostIP, "falha ao cadastrar servidor")
			return
		}

		ssh.Manager.Start(c.sshTarget(server))
		auditTarget(r, "server", server.ID, server.Name, server.SiteID)
		writeJSON(w, http.StatusCreated, server)

	case http.MethodPatch:
		c.patchServer(w, r)

	case http.MethodDelete:
		id := r.URL.Query().Get("id")
		if id == "" {
			writeError(w, http.StatusBadRequest, "id é obrigatório")
			return
		}
		var doomed database.Server
		found := database.DB.Where("id = ?", id).First(&doomed).Error == nil

		ssh.Manager.Stop(id)
		err := database.DB.Transaction(func(tx *gorm.DB) error {
			if err := database.LimparEnderecosDoServidor(tx, id); err != nil {
				return err
			}
			return tx.Where("id = ?", id).Delete(&database.Server{}).Error
		})
		if err != nil {
			log.Printf("[API] erro ao remover servidor %s: %v", id, err)
			writeError(w, http.StatusInternalServerError, "falha ao remover servidor")
			return
		}
		if found {
			auditTarget(r, "server", doomed.ID, doomed.Name, doomed.SiteID)
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	}
}

func (c Config) patchServer(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.URL.Query().Get("id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "id é obrigatório")
		return
	}

	var req ServerPatchRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "corpo inválido")
		return
	}
	if req.Name == nil && req.User == nil && req.Port == nil && req.Aliases == nil && req.BehindLB == nil && req.AbsenceAlert == nil && req.CollectNginx == nil && req.CollectBancos == nil {
		writeError(w, http.StatusBadRequest, "nenhum campo para atualizar")
		return
	}

	behindLB, limparBehindLB, err := lerBehindLB(req.BehindLB)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	var aliases []string
	if req.Aliases != nil {
		for _, bruto := range *req.Aliases {
			endereco, ok := database.EnderecoValido(bruto)
			if !ok {
				writeError(w, http.StatusBadRequest, "endereço inválido: "+bruto)
				return
			}
			aliases = append(aliases, endereco)
		}
	}

	var server database.Server
	if err := database.DB.Where("id = ?", id).First(&server).Error; err != nil {
		writeError(w, http.StatusNotFound, "servidor não encontrado")
		return
	}

	updates := map[string]any{}
	nome := ""
	if req.Name != nil {
		nome = strings.TrimSpace(*req.Name)
		if nome == "" {
			writeError(w, http.StatusBadRequest, "name é obrigatório")
			return
		}
		if len([]rune(nome)) > 64 {
			writeError(w, http.StatusBadRequest, "name passa de 64 caracteres")
			return
		}
		updates["name"] = nome
	}
	if req.User != nil {
		usuario := strings.TrimSpace(*req.User)
		if usuario == "" {
			writeError(w, http.StatusBadRequest, "user não pode ficar vazio")
			return
		}
		updates["user"] = usuario
	}
	if req.Port != nil {
		if *req.Port <= 0 || *req.Port > 65535 {
			writeError(w, http.StatusBadRequest, "port fora da faixa 1-65535")
			return
		}
		updates["port"] = *req.Port
	}

	if req.AbsenceAlert != nil {
		updates["absence_alert"] = *req.AbsenceAlert
	}

	mudouNginx := req.CollectNginx != nil && *req.CollectNginx != server.CollectNginx
	if mudouNginx {
		updates["collect_nginx"] = *req.CollectNginx
	}

	mudouBancos := req.CollectBancos != nil && *req.CollectBancos != server.CollectBancos
	if mudouBancos {
		updates["collect_bancos"] = *req.CollectBancos
	}

	reiniciarColeta := mudouNginx || mudouBancos

	if limparBehindLB {
		updates["behind_lb"] = nil
	} else if behindLB != nil {
		updates["behind_lb"] = *behindLB
	}

	gravar := func(tx *gorm.DB) error {
		for _, alias := range aliases {
			dono, existe, err := database.DonoDoEndereco(tx, alias, server.SiteID, server.ID)
			if err != nil {
				return falhou("falha ao conferir se o endereço já está em uso", err)
			}
			if existe {
				return recusar("o endereço " + alias + " já pertence ao servidor " + dono.Descricao())
			}
		}
		if req.Name != nil && nomeEmUsoNaUnidade(tx, nome, server.SiteID, server.ID) {
			return recusar("já existe um servidor com esse nome nesta unidade")
		}
		if len(updates) > 0 {
			if err := tx.Model(&server).Updates(updates).Error; err != nil {
				return falhou("falha ao atualizar servidor", err)
			}
		}
		if req.Aliases != nil {
			if err := database.SubstituirAliases(tx, server.ID, aliases); err != nil {
				return falhou("falha ao gravar os endereços do servidor", err)
			}
		}
		return nil
	}
	if req.Aliases != nil {
		err = database.TransacaoComTrava(r.Context(), database.TravaDeEnderecos, gravar)
	} else {
		err = database.DB.WithContext(r.Context()).Transaction(gravar)
	}
	if err != nil {
		responderErroDeEscrita(w, err, "erro ao atualizar servidor "+id, "falha ao atualizar servidor")
		return
	}

	if err := database.DB.Where("id = ?", id).First(&server).Error; err != nil {
		log.Printf("[API] erro ao reler servidor %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "falha ao atualizar servidor")
		return
	}

	if reiniciarColeta {
		ssh.Manager.Stop(server.ID)
		ssh.Manager.Start(c.sshTarget(server))
	}

	auditTarget(r, "server", server.ID, server.Name, server.SiteID)
	writeJSON(w, http.StatusOK, server)
}

func lerBehindLB(bruto json.RawMessage) (*bool, bool, error) {
	if bruto == nil {
		return nil, false, nil
	}
	if string(bruto) == "null" {
		return nil, true, nil
	}
	var valor bool
	if err := json.Unmarshal(bruto, &valor); err != nil {
		return nil, false, errors.New("behind_lb aceita true, false ou null")
	}
	return &valor, false, nil
}

func nomeEmUsoNaUnidade(tx *gorm.DB, nome string, siteID *uint, exceto string) bool {
	q := tx.Model(&database.Server{}).Where("name = ? AND id <> ?", nome, exceto)
	if siteID == nil {
		q = q.Where("site_id IS NULL")
	} else {
		q = q.Where("site_id = ?", *siteID)
	}
	var contagem int64
	q.Count(&contagem)
	return contagem > 0
}

func lookupServer(w http.ResponseWriter, sess auth.Session, id string) (database.Server, bool) {
	if id == "" {
		writeError(w, http.StatusBadRequest, "server_id é obrigatório")
		return database.Server{}, false
	}
	var server database.Server
	if err := database.DB.Where("id = ?", id).First(&server).Error; err != nil {
		writeError(w, http.StatusNotFound, "servidor não encontrado")
		return database.Server{}, false
	}
	if !auth.CanSeeSite(sess.Accesses, server.SiteID) {
		writeError(w, http.StatusNotFound, "servidor não encontrado")
		return database.Server{}, false
	}
	return server, true
}

func (c Config) sshTarget(s database.Server) ssh.Target {
	return ssh.Target{
		ID:            s.ID,
		Name:          s.Name,
		Host:          s.HostIP,
		User:          s.User,
		Port:          s.Port,
		KeyPath:       c.SSHKeyPath,
		SiteID:        s.SiteID,
		CollectNginx:  s.CollectNginx,
		CollectBancos: s.CollectBancos,
	}
}
