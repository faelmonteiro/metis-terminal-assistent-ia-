package security

import (
	"bufio"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Lista única de comandos perigosos, compartilhada com o Metis (Python) e o
// metis do terminal (zsh): $METIS_CONFIG_DIR/comandos_perigosos.conf, ou
// ~/.config/metis/comandos_perigosos.conf.
//
// Cada linha é "<nível> <regex>", com nível "bloquear" (nunca roda) ou
// "confirmar" (pergunta antes). A regex é testada contra o comando em
// minúsculas. Sem o arquivo, valem as listas embutidas em security.go.

const (
	NivelBloquear  = "bloquear"
	NivelConfirmar = "confirmar"
)

type sharedRule struct {
	nivel string
	expr  *regexp.Regexp
}

type sharedRules struct {
	bloquear  []sharedRule
	confirmar []sharedRule
}

var (
	rulesMu    sync.Mutex
	rulesCache *sharedRules
	rulesPath  string
	rulesMtime time.Time
)

func sharedRulesPath() string {
	if dir := strings.TrimSpace(os.Getenv("METIS_CONFIG_DIR")); dir != "" {
		return filepath.Join(dir, "comandos_perigosos.conf")
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ""
	}
	return filepath.Join(home, ".config", "metis", "comandos_perigosos.conf")
}

// parseSharedRules lê o arquivo. Linhas com nível desconhecido ou regex
// inválida são ignoradas: uma linha errada não pode derrubar as outras.
func parseSharedRules(path string) (*sharedRules, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	rules := &sharedRules{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		nivel := fields[0]
		expr := strings.TrimSpace(strings.TrimPrefix(line, nivel))
		if expr == "" {
			continue
		}
		re, err := regexp.Compile(expr)
		if err != nil {
			continue
		}
		switch nivel {
		case NivelBloquear:
			rules.bloquear = append(rules.bloquear, sharedRule{nivel, re})
		case NivelConfirmar:
			rules.confirmar = append(rules.confirmar, sharedRule{nivel, re})
		}
	}
	return rules, sc.Err()
}

// loadSharedRules devolve as regras do arquivo, relendo só quando ele muda.
// Devolve nil quando o arquivo não existe.
func loadSharedRules() *sharedRules {
	path := sharedRulesPath()
	if path == "" {
		return nil
	}
	fi, err := os.Stat(path)
	if err != nil {
		return nil
	}

	rulesMu.Lock()
	defer rulesMu.Unlock()
	if rulesCache != nil && rulesPath == path && rulesMtime.Equal(fi.ModTime()) {
		return rulesCache
	}
	rules, err := parseSharedRules(path)
	if err != nil {
		return nil
	}
	rulesCache, rulesPath, rulesMtime = rules, path, fi.ModTime()
	return rules
}

// SharedRiskLevel classifica o comando pela lista compartilhada: devolve o
// nível ("bloquear", "confirmar" ou "") e a regra que casou. found=false quando
// não há arquivo, e quem chama deve usar a lista embutida.
func SharedRiskLevel(cmd string) (nivel, regra string, found bool) {
	rules := loadSharedRules()
	if rules == nil {
		return "", "", false
	}
	low := strings.ToLower(cmd)
	for _, r := range rules.bloquear {
		if r.expr.MatchString(low) {
			return NivelBloquear, r.expr.String(), true
		}
	}
	for _, r := range rules.confirmar {
		if r.expr.MatchString(low) {
			return NivelConfirmar, r.expr.String(), true
		}
	}
	return "", "", true
}
