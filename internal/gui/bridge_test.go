package gui

import (
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// Estes testes conferem a ligação entre a página (assets/index.html + app.js) e o Go
// (gui.go). Os dois lados só se encontram em tempo de execução, então um nome
// errado ou faltando não dá erro de compilação: o botão simplesmente não faz
// nada. Foi assim que saveReport, resolveConfirm, cancelQuery e
// clearConversation ficaram chamando funções que não existiam.

func readSource(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("lendo %s: %v", path, err)
	}
	return string(data)
}

// pageScript devolve o JavaScript da página.
func pageScript(t *testing.T) string {
	t.Helper()
	html := buildPage()
	var sb strings.Builder
	for _, m := range regexp.MustCompile(`(?s)<script>(.*?)</script>`).FindAllStringSubmatch(html, -1) {
		sb.WriteString(m[1])
		sb.WriteString("\n")
	}
	if sb.Len() == 0 {
		t.Fatal("nenhum <script> encontrado em assets/index.html")
	}
	return sb.String()
}

// bridgeBlock devolve o corpo de `window.backend = { ... };`.
func bridgeBlock(t *testing.T, js string) string {
	t.Helper()
	start := strings.Index(js, "window.backend = {")
	if start < 0 {
		t.Fatal("window.backend não encontrado na página")
	}
	end := strings.Index(js[start:], "\n    };")
	if end < 0 {
		t.Fatal("fim de window.backend não encontrado")
	}
	return js[start : start+end]
}

func set(matches [][]string) map[string]bool {
	out := map[string]bool{}
	for _, m := range matches {
		out[m[1]] = true
	}
	return out
}

func sortedKeys(m map[string]bool) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func TestBridgeJanelaParaGo(t *testing.T) {
	js := pageScript(t)
	bridge := bridgeBlock(t, js)
	goSrc := readSource(t, "gui.go")

	methods := set(regexp.MustCompile(`(?m)^\s+(\w+): (?:function\s*)?\(`).FindAllStringSubmatch(bridge, -1))
	targets := set(regexp.MustCompile(`goCall\('(\w+)'`).FindAllStringSubmatch(bridge, -1))
	used := set(regexp.MustCompile(`window\.backend\.(\w+)`).FindAllStringSubmatch(js, -1))
	bound := set(regexp.MustCompile(`w\.Bind\("(\w+)"`).FindAllStringSubmatch(goSrc, -1))

	if len(methods) == 0 || len(bound) == 0 {
		t.Fatalf("nada encontrado: métodos=%d registros=%d", len(methods), len(bound))
	}

	// 1. Todo window.backend.X usado na página existe na ponte.
	for _, name := range sortedKeys(used) {
		if !methods[name] {
			t.Errorf("a página chama window.backend.%s, mas a ponte não tem esse método", name)
		}
	}

	// 2. Todo destino da ponte está registrado no Go como go<Nome>.
	for _, name := range sortedKeys(targets) {
		if !bound["go"+name] {
			t.Errorf("a ponte chama go%s, mas gui.go não registra w.Bind(\"go%s\", ...)", name, name)
		}
	}

	// 3. Todo registro do Go usa o prefixo "go" e é usado pela ponte.
	for _, name := range sortedKeys(bound) {
		if !strings.HasPrefix(name, "go") {
			t.Errorf("w.Bind(%q): registre só com o prefixo go (sem ele o nome colide com funções da página)", name)
			continue
		}
		if !targets[strings.TrimPrefix(name, "go")] {
			t.Errorf("w.Bind(%q) não é usado por nenhum método de window.backend", name)
		}
	}

	// 4. A página só fala com o Go pela ponte.
	if m := regexp.MustCompile(`window\.go[A-Z]\w*`).FindString(js); m != "" {
		t.Errorf("chamada direta %s fora da ponte: use window.backend", m)
	}
}

func TestBridgeGoParaJanela(t *testing.T) {
	js := pageScript(t)
	goSrc := readSource(t, "gui.go")

	called := set(regexp.MustCompile(`w\.Eval\((?:fmt\.Sprintf\()?"(\w+)\(`).FindAllStringSubmatch(goSrc, -1))
	if len(called) == 0 {
		t.Fatal("nenhuma chamada w.Eval encontrada em gui.go")
	}
	defined := set(regexp.MustCompile(`function (\w+)\s*\(`).FindAllStringSubmatch(js, -1))
	builtins := map[string]bool{"alert": true}

	for _, name := range sortedKeys(called) {
		if !defined[name] && !builtins[name] {
			t.Errorf("gui.go chama %s(...) na página, mas a função não existe em assets/app.js", name)
		}
	}
}
