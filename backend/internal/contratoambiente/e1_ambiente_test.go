package contratoambiente

import (
	"go/ast"
	"go/constant"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

const modulo = "github.com/jvS0uzx/dock_keeper"

type carregador struct {
	fset     *token.FileSet
	padrao   types.Importer
	pacotes  map[string]*types.Package
	arquivos map[string][]*ast.File
	info     *types.Info
}

func (c *carregador) Import(caminho string) (*types.Package, error) {
	if p, ok := c.pacotes[caminho]; ok {
		return p, nil
	}
	if strings.HasPrefix(caminho, modulo+"/") {
		return c.carregar(caminho)
	}
	if !strings.Contains(strings.Split(caminho, "/")[0], ".") {
		return c.padrao.Import(caminho)
	}
	falso := types.NewPackage(caminho, caminho[strings.LastIndex(caminho, "/")+1:])
	falso.MarkComplete()
	c.pacotes[caminho] = falso
	return falso, nil
}

func (c *carregador) carregar(caminho string) (*types.Package, error) {
	dir := filepath.Join("..", "..", strings.TrimPrefix(caminho, modulo+"/"))
	arquivos, err := lerArquivos(c.fset, dir)
	if err != nil {
		return nil, err
	}
	conf := types.Config{Importer: c, Error: func(error) {}}
	p, _ := conf.Check(caminho, c.fset, arquivos, c.info)
	c.pacotes[caminho] = p
	c.arquivos[caminho] = arquivos
	return p, nil
}

func lerArquivos(fset *token.FileSet, dir string) ([]*ast.File, error) {
	entradas, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var arquivos []*ast.File
	for _, e := range entradas {
		nome := e.Name()
		if e.IsDir() || !strings.HasSuffix(nome, ".go") || strings.HasSuffix(nome, "_test.go") || strings.HasSuffix(nome, "_windows.go") {
			continue
		}
		f, err := parser.ParseFile(fset, filepath.Join(dir, nome), nil, 0)
		if err != nil {
			return nil, err
		}
		arquivos = append(arquivos, f)
	}
	return arquivos, nil
}

func pacotesDoServidor(t *testing.T) []string {
	t.Helper()
	caminhos := []string{modulo + "/cmd/dockkeeper"}
	err := filepath.WalkDir(filepath.Join("..", "..", "internal"), func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return err
		}
		fontes, _ := filepath.Glob(filepath.Join(p, "*.go"))
		for _, f := range fontes {
			if !strings.HasSuffix(f, "_test.go") {
				rel, _ := filepath.Rel(filepath.Join("..", ".."), p)
				caminhos = append(caminhos, modulo+"/"+filepath.ToSlash(rel))
				break
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return caminhos
}

func carregarTudo(t *testing.T) *carregador {
	t.Helper()
	fset := token.NewFileSet()
	c := &carregador{
		fset:     fset,
		padrao:   importer.ForCompiler(fset, "source", nil),
		pacotes:  map[string]*types.Package{},
		arquivos: map[string][]*ast.File{},
		info: &types.Info{
			Types: map[ast.Expr]types.TypeAndValue{},
			Uses:  map[*ast.Ident]types.Object{},
		},
	}
	for _, caminho := range pacotesDoServidor(t) {
		if _, err := c.Import(caminho); err != nil {
			t.Fatalf("carregar %s: %v", caminho, err)
		}
	}
	return c
}

var leitores = map[string]string{
	modulo + "/internal/config.Inteiro":         "inteiro",
	modulo + "/internal/config.Duracao":         "duracao",
	modulo + "/internal/config.Dias":            "inteiro",
	modulo + "/internal/config.Booleano":        "booleano",
	modulo + "/internal/database.EnvDuration":   "duracao",
	modulo + "/internal/database.RetentionDays": "inteiro",
}

func normalizar(tipo string, v constant.Value) string {
	switch tipo {
	case "duracao":
		n, _ := constant.Int64Val(v)
		return time.Duration(n).String()
	case "booleano":
		return strconv.FormatBool(constant.BoolVal(v))
	case "texto":
		return constant.StringVal(v)
	}
	return v.ExactString()
}

func normalizarDoc(tipo, valor string) (string, bool) {
	switch tipo {
	case "duracao":
		d, err := time.ParseDuration(valor)
		return d.String(), err == nil
	}
	return valor, true
}

func (c *carregador) funcaoChamada(chamada *ast.CallExpr) string {
	var ident *ast.Ident
	switch f := chamada.Fun.(type) {
	case *ast.Ident:
		ident = f
	case *ast.SelectorExpr:
		ident = f.Sel
	default:
		return ""
	}
	fn, ok := c.info.Uses[ident].(*types.Func)
	if !ok || fn.Pkg() == nil {
		return ""
	}
	return fn.Pkg().Path() + "." + fn.Name()
}

type leitura struct{ tipo, padrao, onde string }

func (c *carregador) leiturasComPadrao() map[string][]leitura {
	achadas := map[string][]leitura{}
	for _, arquivos := range c.arquivos {
		for _, f := range arquivos {
			ast.Inspect(f, func(n ast.Node) bool {
				chamada, ok := n.(*ast.CallExpr)
				if !ok || len(chamada.Args) != 2 {
					return true
				}
				tipo, ok := leitores[c.funcaoChamada(chamada)]
				if !ok {
					return true
				}
				nome := c.info.Types[chamada.Args[0]].Value
				padrao := c.info.Types[chamada.Args[1]].Value
				if nome == nil || nome.Kind() != constant.String || padrao == nil {
					return true
				}
				chave := constant.StringVal(nome)
				achadas[chave] = append(achadas[chave], leitura{tipo, normalizar(tipo, padrao), c.fset.Position(chamada.Pos()).String()})
				return true
			})
		}
	}
	return achadas
}

func (c *carregador) valorNoPacote(caminho, nome string) constant.Value {
	if obj, ok := c.pacotes[caminho].Scope().Lookup(nome).(*types.Const); ok {
		return obj.Val()
	}
	for _, f := range c.arquivos[caminho] {
		for _, d := range f.Decls {
			gd, ok := d.(*ast.GenDecl)
			if !ok || gd.Tok != token.VAR {
				continue
			}
			for _, spec := range gd.Specs {
				vs := spec.(*ast.ValueSpec)
				for i, n := range vs.Names {
					if n.Name == nome && i < len(vs.Values) {
						return c.info.Types[vs.Values[i]].Value
					}
				}
			}
		}
	}
	return nil
}

type padraoCru struct{ tipo, pacote, constante, literal string }

var padroesCrus = map[string]padraoCru{
	"ALERT_RESUME_HOURS":         {tipo: "inteiro", pacote: "internal/alert", constante: "retomadaPadraoHoras"},
	"SSH_AUTH_LOG_PATH":          {tipo: "texto", pacote: "internal/ssh", constante: "defaultAuthLogPath"},
	"SSH_NGINX_LOG_PATH":         {tipo: "texto", pacote: "internal/ssh", constante: "defaultNginxLogPath"},
	"SSH_COLLECT_INTERVAL":       {tipo: "inteiro", pacote: "internal/ssh", constante: "defaultCollectInterval"},
	"SSH_MAX_SESSIONS_PER_HOST":  {tipo: "inteiro", pacote: "internal/ssh", constante: "defaultMaxSessionsPerHost"},
	"SSL_CHECK_PORT":             {tipo: "inteiro", pacote: "internal/network", constante: "defaultSSLPort"},
	"SSL_CHECK_TIMEOUT":          {tipo: "duracao", pacote: "internal/network", constante: "defaultSSLTimeout"},
	"SSL_FORBID_PRIVATE_TARGETS": {tipo: "texto", literal: "false"},
	"SSH_INSECURE_HOST_KEY":      {tipo: "texto", literal: "false"},
	"SSH_USE_AGENT":              {tipo: "texto", literal: "false"},
	"SSH_USE_SUDO":               {tipo: "texto", literal: "false"},
	"ALLOW_LEGACY_INGEST_TOKEN":  {tipo: "texto", literal: "false"},
	"RTT_PROBE":                  {tipo: "texto", literal: "true"},
	"API_ADDR":                   {tipo: "texto", pacote: "cmd/dockkeeper", constante: "defaultAPIAddr"},
	"FLOORPLAN_DIR":              {tipo: "texto", literal: "data/floorplans"},
	"ALLOWED_ORIGINS":            {tipo: "texto", literal: "http://localhost:5173"},
	"LOG_LEVEL":                  {tipo: "texto", literal: "info"},
	"ALERT_MIN_SEVERITY":         {tipo: "texto", literal: "warning"},
	"AUTHLOG_WATCH":              {tipo: "texto", literal: "true"},
	"LB_ERROR_RATIO":             {tipo: "texto", pacote: "internal/ssh", constante: "defaultLBErrorRatio"},
	"DISCOVERY_INTERVAL_MIN":     {tipo: "texto", literal: "15"},
	"DISCOVERY_PORTS":            {tipo: "texto", literal: "lista padrão"},
	"TRUSTED_PROXY_CIDRS":        {tipo: "texto", literal: "loopback e faixas privadas"},
}

var semPadraoNoServidor = map[string]string{
	"POSTGRES_PASSWORD": "compose",
	"POSTGRES_USER":     "compose",
	"POSTGRES_DB":       "compose",
	"POSTGRES_PORT":     "compose",
	"PANEL_PORT":        "compose",
	"PANEL_BIND":        "compose",
	"DOCKKEEPER_VERSAO": "compose",
	"DOCKKEEPER_UID":    "compose",
	"DOCKKEEPER_GID":    "compose",
}

var linhaDeVariavel = regexp.MustCompile("^\\| `([A-Z][A-Z0-9_]+)` \\| `([^`]*)` \\|")

func variaveisDocumentadas(t *testing.T) map[string]string {
	t.Helper()
	bruto, err := os.ReadFile(filepath.Join("..", "..", "..", "docs", "configuracao.md"))
	if err != nil {
		t.Fatal(err)
	}
	doc := map[string]string{}
	for _, linha := range strings.Split(string(bruto), "\n") {
		if m := linhaDeVariavel.FindStringSubmatch(linha); m != nil {
			doc[m[1]] = m[2]
		}
	}
	return doc
}

func TestCA16_TI30_PadroesDocumentados(t *testing.T) {
	c := carregarTudo(t)
	leituras := c.leiturasComPadrao()
	doc := variaveisDocumentadas(t)
	if len(doc) < 40 {
		t.Fatalf("só %d variáveis com padrão lidas da documentação", len(doc))
	}

	nomes := make([]string, 0, len(doc))
	for nome := range doc {
		nomes = append(nomes, nome)
	}
	slices.Sort(nomes)

	for _, nome := range nomes {
		documentado := doc[nome]
		if strings.HasPrefix(nome, "VITE_") || strings.HasPrefix(nome, "AGENT_") || semPadraoNoServidor[nome] != "" {
			continue
		}
		if lidas := leituras[nome]; len(lidas) > 0 {
			for _, l := range lidas {
				quer, ok := normalizarDoc(l.tipo, documentado)
				if !ok || quer != l.padrao {
					t.Errorf("%s: documentado %q, em uso %q (%s)", nome, documentado, l.padrao, l.onde)
				}
			}
			continue
		}
		cru, ok := padroesCrus[nome]
		if !ok {
			t.Errorf("%s: documentado %q, sem leitura reconhecida e sem exclusão", nome, documentado)
			continue
		}
		emUso := cru.literal
		if cru.constante != "" {
			valor := c.valorNoPacote(modulo+"/"+cru.pacote, cru.constante)
			if valor == nil {
				t.Errorf("%s: %s.%s não existe ou não é constante", nome, cru.pacote, cru.constante)
				continue
			}
			switch {
			case valor.Kind() == constant.Float:
				f, _ := constant.Float64Val(valor)
				emUso = strconv.FormatFloat(f, 'g', -1, 64)
			default:
				emUso = normalizar(cru.tipo, valor)
			}
			if quer, ok := normalizarDoc(cru.tipo, documentado); ok && quer == emUso {
				continue
			}
		}
		if emUso != documentado {
			t.Errorf("%s: documentado %q, em uso %q", nome, documentado, emUso)
		}
	}
}

func TestCA16_TI31_NenhumaLeituraDeAmbienteNaInicializacao(t *testing.T) {
	c := carregarTudo(t)
	proibida := func(chamada *ast.CallExpr) bool {
		nome := c.funcaoChamada(chamada)
		return nome == "os.Getenv" || nome == "os.LookupEnv" || leitores[nome] != "" ||
			nome == modulo+"/internal/api.newLoginLimiter"
	}

	var achados []string
	for caminho, arquivos := range c.arquivos {
		if strings.HasSuffix(caminho, "/bancoteste") {
			continue
		}
		for _, f := range arquivos {
			for _, d := range f.Decls {
				gd, ok := d.(*ast.GenDecl)
				if !ok || gd.Tok != token.VAR {
					continue
				}
				ast.Inspect(gd, func(n ast.Node) bool {
					if _, ok := n.(*ast.FuncLit); ok {
						return false
					}
					if chamada, ok := n.(*ast.CallExpr); ok && proibida(chamada) {
						achados = append(achados, c.fset.Position(chamada.Pos()).String())
					}
					return true
				})
			}
		}
	}
	slices.Sort(achados)
	if len(achados) > 0 {
		t.Errorf("leitura de ambiente na inicialização de pacote:\n%s", strings.Join(achados, "\n"))
	}

	var primeira string
	for _, f := range c.arquivos[modulo+"/cmd/dockkeeper"] {
		for _, d := range f.Decls {
			fn, ok := d.(*ast.FuncDecl)
			if !ok || fn.Name.Name != "main" || fn.Recv != nil {
				continue
			}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				chamada, ok := n.(*ast.CallExpr)
				if !ok || primeira != "" {
					return primeira == ""
				}
				if sel, ok := chamada.Fun.(*ast.SelectorExpr); ok {
					if pacote, ok := sel.X.(*ast.Ident); ok {
						primeira = pacote.Name + "." + sel.Sel.Name
					}
				}
				return true
			})
		}
	}
	if primeira != "godotenv.Load" {
		t.Errorf("primeira chamada de main = %q, esperado godotenv.Load", primeira)
	}
}
