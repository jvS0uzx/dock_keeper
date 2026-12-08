package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/jvS0uzx/dock_keeper/internal/auth"
	"github.com/jvS0uzx/dock_keeper/internal/database"
	"gorm.io/gorm"
)

var conferirLogin = auth.Login

func (c Config) loginHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "corpo inválido")
		return
	}

	auditTarget(r, "user", "", req.Username, nil)

	ip := clientIP(r, c.TrustProxyHeaders)
	conta := auth.ContaDoLogin(req.Username)
	if !c.logins.reservar(ip, conta) {
		w.Header().Set("Retry-After", strconv.Itoa(int(c.logins.window.Seconds())))
		writeError(w, http.StatusTooManyRequests, "tentativas demais; aguarde alguns minutos")
		return
	}

	session, err := conferirLogin(req.Username, req.Password)
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials), errors.Is(err, auth.ErrUserInactive):
		writeError(w, http.StatusUnauthorized, "usuário ou senha inválidos")
		return
	case err != nil:
		c.logins.devolver(ip, conta)
		log.Printf("[Auth] erro no login de %q: %v", req.Username, err)
		writeError(w, http.StatusInternalServerError, "falha no login")
		return
	}

	c.logins.sucesso(ip, conta)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, session)
}

func logoutHandler(w http.ResponseWriter, r *http.Request) {
	auth.Logout(bearerToken(r))
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (c Config) meHandler(w http.ResponseWriter, r *http.Request) {
	if session, ok := auth.Lookup(bearerToken(r)); ok {
		var user database.User
		database.DB.Where("id = ?", session.UserID).Take(&user)
		writeJSON(w, http.StatusOK, map[string]any{
			"username": session.Username,
			"nome":     user.Nome,
			"email":    user.Email,
			"role":     session.Role,
			"kind":     "user",
			"accesses": session.Accesses,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"username": "api-token",
		"nome":     "",
		"email":    "",
		"role":     auth.RoleAdmin,
		"kind":     "token",
		"accesses": []auth.Access{{SiteID: nil, Role: auth.RoleAdmin}},
	})
}

type userView struct {
	database.User
	Accesses []auth.Access `json:"accesses"`
}

type accessPayload []struct {
	SiteID *uint  `json:"site_id"`
	Role   string `json:"role"`
}

func validateAccesses(payload accessPayload) ([]database.UserSiteAccess, error) {
	rows := make([]database.UserSiteAccess, 0, len(payload))
	for _, a := range payload {
		if !auth.ValidRole(a.Role) {
			return nil, auth.ErrInvalidRole
		}
		if a.SiteID != nil {
			var count int64
			database.DB.Model(&database.Site{}).Where("id = ?", *a.SiteID).Count(&count)
			if count == 0 {
				return nil, errInvalidSite("unidade inexistente na concessão de acesso")
			}
		}
		rows = append(rows, database.UserSiteAccess{SiteID: a.SiteID, Role: a.Role})
	}
	return rows, nil
}

var (
	errEmailEmUso           = recusar("este e-mail já está em uso")
	errIdentidadeCruzada    = recusar("o username não pode ser o e-mail de outro usuário, nem o e-mail o username de outro")
	errUltimoAdmin          = recusar("este é o último administrador global ativo: não pode ser desativado, rebaixado nem restrito a uma unidade")
	errUltimoAdminRemovido  = recusar("não é possível remover o último administrador")
	errUsuarioNaoEncontrado = erroDeEscrita{status: http.StatusNotFound, publico: "usuário não encontrado"}
)

const motivoUsuarioJaExiste = "usuário ou e-mail já existe, ou os acessos são inválidos"

func lerUsuarioNaTransacao(tx *gorm.DB, id uint) (database.User, error) {
	var atual database.User
	err := tx.First(&atual, id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return atual, errUsuarioNaoEncontrado
	}
	return atual, err
}

func conferirIdentidade(tx *gorm.DB, username, email string, exceto uint) error {
	emUso, err := emailEmUso(tx, email, exceto)
	if err != nil {
		return falhou("falha ao conferir se o e-mail já está em uso", err)
	}
	if emUso {
		return errEmailEmUso
	}
	cruzada, err := identidadeCruzada(tx, username, email, exceto)
	if err != nil {
		return falhou("falha ao conferir se o username ou o e-mail já identifica outra conta", err)
	}
	if cruzada {
		return errIdentidadeCruzada
	}
	return nil
}

func criarUsuarioComAcessos(ctx context.Context, user *database.User, rows []database.UserSiteAccess) error {
	return database.TransacaoComTrava(ctx, database.TravaDeUsuarios, func(tx *gorm.DB) error {
		if err := conferirIdentidade(tx, user.Username, user.Email, 0); err != nil {
			return err
		}
		if err := tx.Create(user).Error; err != nil {
			return erroDeEscrita{status: http.StatusConflict, publico: motivoUsuarioJaExiste, causa: err}
		}
		if err := replaceAccessesTx(tx, user.ID, rows); err != nil {
			return erroDeEscrita{status: http.StatusConflict, publico: motivoUsuarioJaExiste, causa: err}
		}
		return nil
	})
}

func removerUsuario(ctx context.Context, user database.User) error {
	return database.TransacaoComTrava(ctx, database.TravaDeUsuarios, func(tx *gorm.DB) error {
		atual, err := lerUsuarioNaTransacao(tx, user.ID)
		if err != nil {
			return err
		}
		semAdmin, err := deixariaSemAdminGlobal(tx, atual, "", false, nil)
		if err != nil {
			return falhou("falha ao conferir se este é o último administrador", err)
		}
		if semAdmin {
			return errUltimoAdminRemovido
		}
		if err := tx.Where("user_id = ?", atual.ID).Delete(&database.UserSiteAccess{}).Error; err != nil {
			return err
		}
		if err := tx.Where("owner_user_id = ?", atual.ID).Delete(&database.Dashboard{}).Error; err != nil {
			return err
		}
		return tx.Delete(&atual).Error
	})
}

func propriaConta(r *http.Request, user database.User) bool {
	sess := sessionFrom(r)
	return sess.UserID != 0 && sess.UserID == user.ID
}

func replaceAccessesTx(tx *gorm.DB, userID uint, rows []database.UserSiteAccess) error {
	if err := tx.Where("user_id = ?", userID).Delete(&database.UserSiteAccess{}).Error; err != nil {
		return err
	}
	if len(rows) == 0 {
		return nil
	}
	for i := range rows {
		rows[i].UserID = userID
		rows[i].ID = 0
	}
	return tx.Create(&rows).Error
}

func usersHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		var users []database.User
		if err := database.DB.Order("username ASC").Find(&users).Error; err != nil {
			log.Printf("[Auth] erro ao listar usuários: %v", err)
			writeError(w, http.StatusInternalServerError, "falha ao listar usuários")
			return
		}

		var rows []database.UserSiteAccess
		if err := database.DB.Find(&rows).Error; err != nil {
			log.Printf("[Auth] erro ao listar acessos: %v", err)
			writeError(w, http.StatusInternalServerError, "falha ao listar usuários")
			return
		}
		byUser := make(map[uint][]auth.Access)
		for _, r := range rows {
			byUser[r.UserID] = append(byUser[r.UserID], auth.Access{SiteID: r.SiteID, Role: r.Role})
		}

		views := make([]userView, 0, len(users))
		for _, u := range users {
			accesses := byUser[u.ID]
			if accesses == nil {
				accesses = []auth.Access{}
			}
			views = append(views, userView{User: u, Accesses: accesses})
		}
		writeJSON(w, http.StatusOK, views)

	case http.MethodPost:
		createUser(w, r)

	case http.MethodPatch:
		updateUser(w, r)

	case http.MethodDelete:
		deleteUser(w, r)
	}
}

func createUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string        `json:"username"`
		Password string        `json:"password"`
		Nome     string        `json:"nome"`
		Email    string        `json:"email"`
		Role     string        `json:"role"`
		Active   *bool         `json:"active"`
		Accesses accessPayload `json:"accesses"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "corpo inválido")
		return
	}

	username := strings.ToLower(strings.TrimSpace(req.Username))
	if username == "" {
		writeError(w, http.StatusBadRequest, "username é obrigatório")
		return
	}
	nome, email, err := identidadeValida(req.Nome, req.Email)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Role == "" {
		req.Role = auth.RoleViewer
	}
	if !auth.ValidRole(req.Role) {
		writeError(w, http.StatusBadRequest, auth.ErrInvalidRole.Error())
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	accessRows, err := validateAccesses(req.Accesses)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	active := true
	if req.Active != nil {
		active = *req.Active
	}
	user := database.User{
		Username:     username,
		Nome:         nome,
		Email:        email,
		PasswordHash: hash,
		Role:         req.Role,
		Active:       active,
	}
	if err := criarUsuarioComAcessos(r.Context(), &user, accessRows); err != nil {
		responderErroDeEscrita(w, err, "erro ao criar o usuário "+username, "falha ao criar o usuário")
		return
	}
	accesses := make([]auth.Access, 0, len(accessRows))
	for _, row := range accessRows {
		accesses = append(accesses, auth.Access{SiteID: row.SiteID, Role: row.Role})
	}
	auditUserTarget(r, user)
	writeJSON(w, http.StatusCreated, userView{User: user, Accesses: accesses})
}

func updateUser(w http.ResponseWriter, r *http.Request) {
	user, ok := userFromQuery(w, r)
	if !ok {
		return
	}

	var req struct {
		Password *string        `json:"password"`
		Nome     *string        `json:"nome"`
		Email    *string        `json:"email"`
		Role     *string        `json:"role"`
		Active   *bool          `json:"active"`
		Accesses *accessPayload `json:"accesses"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "corpo inválido")
		return
	}
	if req.Active != nil && !*req.Active && propriaConta(r, user) {
		writeError(w, http.StatusConflict, "você não pode desativar a própria conta")
		return
	}

	updates := map[string]any{}
	if req.Password != nil {
		hash, err := auth.HashPassword(*req.Password)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		updates["password_hash"] = hash
	}
	conferirEmail := req.Nome != nil || req.Email != nil
	emailNovo := ""
	if conferirEmail {
		nomeAtual, emailAtual := user.Nome, user.Email
		if req.Nome != nil {
			nomeAtual = *req.Nome
		}
		if req.Email != nil {
			emailAtual = *req.Email
		}
		nome, email, err := identidadeValida(nomeAtual, emailAtual)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		emailNovo = email
		if req.Nome != nil {
			updates["nome"] = nome
		}
		if req.Email != nil {
			updates["email"] = email
		}
	}
	if req.Role != nil {
		if !auth.ValidRole(*req.Role) {
			writeError(w, http.StatusBadRequest, auth.ErrInvalidRole.Error())
			return
		}
		updates["role"] = *req.Role
	}
	if req.Active != nil {
		updates["active"] = *req.Active
	}
	if len(updates) == 0 && req.Accesses == nil {
		writeError(w, http.StatusBadRequest, "nenhum campo para atualizar")
		return
	}

	var rows []database.UserSiteAccess
	if req.Accesses != nil {
		validas, err := validateAccesses(*req.Accesses)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		rows = validas
	}

	err := database.TransacaoComTrava(r.Context(), database.TravaDeUsuarios, func(tx *gorm.DB) error {
		atual, err := lerUsuarioNaTransacao(tx, user.ID)
		if err != nil {
			return err
		}
		if conferirEmail {
			if err := conferirIdentidade(tx, atual.Username, emailNovo, atual.ID); err != nil {
				return err
			}
		}

		papelDepois, ativoDepois := atual.Role, atual.Active
		if req.Role != nil {
			papelDepois = *req.Role
		}
		if req.Active != nil {
			ativoDepois = *req.Active
		}
		semAdmin, err := deixariaSemAdminGlobal(tx, atual, papelDepois, ativoDepois, rows)
		if err != nil {
			return falhou("falha ao conferir se este é o último administrador", err)
		}
		if semAdmin {
			return errUltimoAdmin
		}

		if req.Accesses != nil {
			if err := replaceAccessesTx(tx, atual.ID, rows); err != nil {
				return falhou("falha ao gravar os acessos", err)
			}
		}
		if len(updates) > 0 {
			if err := tx.Model(&atual).Updates(updates).Error; err != nil {
				return falhou("falha ao atualizar o usuário", err)
			}
		}
		return nil
	})
	if err != nil {
		responderErroDeEscrita(w, err, "erro ao atualizar o usuário "+strconv.FormatUint(uint64(user.ID), 10), "falha ao atualizar o usuário")
		return
	}

	auth.RevokeUser(user.ID)
	auditUserTarget(r, user)
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func deleteUser(w http.ResponseWriter, r *http.Request) {
	user, ok := userFromQuery(w, r)
	if !ok {
		return
	}
	if propriaConta(r, user) {
		writeError(w, http.StatusConflict, "você não pode remover a própria conta")
		return
	}

	if err := removerUsuario(r.Context(), user); err != nil {
		responderErroDeEscrita(w, err, "erro ao remover o usuário "+strconv.FormatUint(uint64(user.ID), 10), "falha ao remover o usuário")
		return
	}
	auth.RevokeUser(user.ID)
	auditUserTarget(r, user)
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func identidadeValida(nome, email string) (string, string, error) {
	nome = strings.TrimSpace(nome)
	if len([]rune(nome)) > 120 {
		return "", "", errors.New("nome passa de 120 caracteres")
	}

	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return nome, "", nil
	}
	if len([]rune(email)) > 160 {
		return "", "", errors.New("e-mail passa de 160 caracteres")
	}
	usuario, dominio, ok := strings.Cut(email, "@")
	if !ok || usuario == "" || !strings.Contains(dominio, ".") || strings.ContainsAny(email, " \t") {
		return "", "", errors.New("e-mail inválido")
	}
	return nome, email, nil
}

func emailEmUso(tx *gorm.DB, email string, exceto uint) (bool, error) {
	if email == "" {
		return false, nil
	}
	var contagem int64
	err := tx.Model(&database.User{}).
		Where("email = ? AND id <> ?", email, exceto).
		Count(&contagem).Error
	if err != nil {
		return false, err
	}
	return contagem > 0, nil
}

func identidadeCruzada(tx *gorm.DB, username, email string, exceto uint) (bool, error) {
	var contagem int64
	err := tx.Model(&database.User{}).
		Where("id <> ?", exceto).
		Where("(email <> '' AND email = ?) OR (? <> '' AND username = ?)", username, email, email).
		Count(&contagem).Error
	if err != nil {
		return false, err
	}
	return contagem > 0, nil
}

func auditUserTarget(r *http.Request, user database.User) {
	auditTarget(r, "user", strconv.FormatUint(uint64(user.ID), 10), user.Username, nil)
}

func adminGlobalEfetivo(papel string, acessos []database.UserSiteAccess) bool {
	if len(acessos) == 0 {
		return papel == auth.RoleAdmin
	}
	for _, a := range acessos {
		if a.SiteID == nil && a.Role == auth.RoleAdmin {
			return true
		}
	}
	return false
}

func deixariaSemAdminGlobal(tx *gorm.DB, user database.User, papelDepois string, ativoDepois bool, acessosDepois []database.UserSiteAccess) (bool, error) {
	var atuais []database.UserSiteAccess
	if err := tx.Where("user_id = ?", user.ID).Find(&atuais).Error; err != nil {
		return false, err
	}
	if !user.Active || !adminGlobalEfetivo(user.Role, atuais) {
		return false, nil
	}
	if acessosDepois == nil {
		acessosDepois = atuais
	}
	if ativoDepois && adminGlobalEfetivo(papelDepois, acessosDepois) {
		return false, nil
	}

	var outros int64
	err := tx.Raw(`
		SELECT count(*) FROM users u
		WHERE u.active AND u.id <> ?
		  AND (EXISTS (SELECT 1 FROM user_site_accesses a WHERE a.user_id = u.id AND a.site_id IS NULL AND a.role = ?)
		    OR (u.role = ? AND NOT EXISTS (SELECT 1 FROM user_site_accesses a WHERE a.user_id = u.id)))
	`, user.ID, auth.RoleAdmin, auth.RoleAdmin).Scan(&outros).Error
	return outros == 0, err
}

func userFromQuery(w http.ResponseWriter, r *http.Request) (database.User, bool) {
	raw := strings.TrimSpace(r.URL.Query().Get("id"))
	id, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || id == 0 {
		writeError(w, http.StatusBadRequest, "id é obrigatório")
		return database.User{}, false
	}

	var user database.User
	if err := database.DB.First(&user, id).Error; err != nil {
		writeError(w, http.StatusNotFound, "usuário não encontrado")
		return database.User{}, false
	}
	return user, true
}

func bearerToken(r *http.Request) string {
	if v := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "); v != "" {
		return v
	}
	return r.Header.Get("X-API-Token")
}
