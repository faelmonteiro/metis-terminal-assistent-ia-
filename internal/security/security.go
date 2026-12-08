package security

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Listas embutidas: valem só quando não existe o arquivo compartilhado
// comandos_perigosos.conf (ver shared_rules.go).
var dangerousCmdPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\bmkfs(\.[a-z0-9]+)?\b`),
	regexp.MustCompile(`(?i)\bdd\s+.*of=/dev/`),
	regexp.MustCompile(`(?i)>\s*/dev/sd[a-z]`),
	regexp.MustCompile(`(?i)\bchmod\s+(-R\s+)?(777|000)\s+([~/]|\$HOME)($|\s)`),
	regexp.MustCompile(`(?i)\b(reboot|shutdown|poweroff|init\s+[06])\b`),
	regexp.MustCompile(`:\(\)\s*\{\s*:\|:&\s*\};\s*:`), // Fork bomb
	regexp.MustCompile(`(?i)\bmv\s+.*(/dev/null|/etc/passwd)\b`),
	regexp.MustCompile(`(?i)\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+--force|push\s+-f)\b`),
	regexp.MustCompile(`(?i)\b(wipefs|fdisk|parted|umount|swapoff)\b`),
}

var riskyAutoPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\b(rm|mkfs|dd|shred|chown)\b`),
	regexp.MustCompile(`(?i)\bchmod\s+(-[a-z0-9_-]*R[a-z0-9_-]*|777|000)\b`),
	regexp.MustCompile(`(?i)\b(kill|killall|pkill)\b`),
	regexp.MustCompile(`(?i)\b(reboot|shutdown|poweroff|init\s+[06])\b`),
	regexp.MustCompile(`(?i)\bgit\s+(reset\s+--hard|push\s+--force|push\s+-f|clean\s+-[a-z0-9_-]*f)\b`),
	regexp.MustCompile(`(?i)\bsudo\s+(rm|dd|mkfs|shred)\b`),
	regexp.MustCompile(`(?i)>\s*/dev/`),
	regexp.MustCompile(`(?i)\bdrop\s+(database|table)\b`),
	regexp.MustCompile(`(?i)\bfind\s+.*(-delete|-exec|-execdir)\b`),
	regexp.MustCompile(`(?i)\b(nc|ncat|ssh|scp|rsync)\b`),
	regexp.MustCompile(`(?i)\|\s*(sh|bash|zsh)\b`),
	regexp.MustCompile(`(?i)\b(systemctl\s+(stop|disable)|service\s+\S+\s+stop)\b`),
	regexp.MustCompile(`(?i)\b(iptables\s+-F|ufw\s+disable)\b`),
	regexp.MustCompile(`(?i)\bcurl\b[^\n]*?(-O\b|--output\b|-o\b|--data\b|-d\b|-X\s*(POST|PUT|DELETE)\b)`),
	regexp.MustCompile(`(?i)\bwget\b[^\n]*?(-O\b|-qO\b)`),
	// Qualquer sudo: com a senha em cache, rodaria sem pergunta nenhuma.
	regexp.MustCompile(`(?i)\bsudo\b`),
	// Alteram ou substituem arquivos no lugar.
	regexp.MustCompile(`(?i)\bsed\s+([^|;&\n]*\s)?(-[a-z]*i|--in-place)`),
	regexp.MustCompile(`(?i)\b(tee|mv|truncate)\b`),
}

// Redirecionamentos que não gravam em arquivo: 2>&1, >&2, >/dev/null, &>/dev/null.
var harmlessRedirect = regexp.MustCompile(`[0-9&]?>>?\s*(&[0-9-]|/dev/null\b)`)

// Trechos entre aspas: um '>' ali dentro é texto (ex.: awk '$3 > 50'), não redirecionamento.
var quotedText = regexp.MustCompile(`'[^']*'|"[^"]*"`)

// writesToFile diz se o comando grava em arquivo com > ou >> (ex.: echo x > ~/.zshrc).
func writesToFile(cmd string) bool {
	s := quotedText.ReplaceAllString(cmd, "")
	s = harmlessRedirect.ReplaceAllString(s, "")
	return strings.Contains(s, ">")
}

// IsSensitivePath verifica se o caminho afeta diretórios críticos do sistema ou credenciais.
func IsSensitivePath(path string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}

	home, _ := os.UserHomeDir()
	cleanPath := filepath.Clean(path)
	if home != "" && strings.HasPrefix(cleanPath, "~/") {
		cleanPath = filepath.Join(home, cleanPath[2:])
	} else if !filepath.IsAbs(cleanPath) {
		cwd, _ := os.Getwd()
		cleanPath = filepath.Join(cwd, cleanPath)
	}

	// Tenta resolver links simbólicos se existirem
	if realPath, err := filepath.EvalSymlinks(cleanPath); err == nil {
		cleanPath = realPath
	}

	// Diretórios do sistema operacional
	sysPrefixes := []string{
		"/etc", "/boot", "/sys", "/proc", "/dev",
		"/usr/bin", "/usr/sbin", "/bin", "/sbin", "/lib", "/root",
	}
	for _, p := range sysPrefixes {
		if cleanPath == p || strings.HasPrefix(cleanPath, p+"/") {
			return true
		}
	}

	// Protege arquivos .env do Metis (inclusive em containers sem $HOME)
	base := filepath.Base(cleanPath)
	if strings.HasPrefix(base, ".env") {
		return true
	}

	// Arquivos de chaves e segredos do usuário
	if home != "" {
		sensitiveUserPaths := []string{
			filepath.Join(home, ".ssh"),
			filepath.Join(home, ".gnupg"),
			filepath.Join(home, ".aws"),
			filepath.Join(home, ".config", "claude"),
		}
		for _, p := range sensitiveUserPaths {
			if cleanPath == p || strings.HasPrefix(cleanPath, p+"/") {
				return true
			}
		}
	}

	return false
}

// IsDangerousCommand avalia se a linha de comando contém comandos destrutivos.
// isDestructiveRM detecta `rm` recursivo + forçado (ou --no-preserve-root) atingindo
// destinos de alto risco: absolutos (/...), home (~, ~/), $HOME, globs (*) ou . / ..
func isDestructiveRM(cmd string) bool {
	fields := strings.Fields(cmd)
	for i, tok := range fields {
		if tok != "rm" {
			continue
		}

		hasR, hasF, preserveRoot := false, false, false
		j := i + 1
		for ; j < len(fields); j++ {
			arg := fields[j]
			if arg == "--" {
				j++
				break
			}
			if strings.HasPrefix(arg, "--") {
				switch arg {
				case "--recursive":
					hasR = true
				case "--force":
					hasF = true
				case "--no-preserve-root":
					preserveRoot = true
				}
				continue
			}
			if strings.HasPrefix(arg, "-") && len(arg) > 1 {
				for _, ch := range arg[1:] {
					if ch == 'r' {
						hasR = true
					} else if ch == 'f' {
						hasF = true
					}
				}
				continue
			}
			break
		}

		if !(preserveRoot || (hasR && hasF)) {
			continue
		}

		for ; j < len(fields); j++ {
			t := fields[j]
			switch {
			case t == "~" || strings.HasPrefix(t, "~/"):
				return true
			case strings.HasPrefix(t, "/"):
				return true
			case strings.HasPrefix(t, "$HOME") || strings.HasPrefix(t, "${HOME}"):
				return true
			case strings.Contains(t, "*"):
				return true
			case t == "." || t == ".." || strings.HasPrefix(t, "./") || strings.HasPrefix(t, "../"):
				return true
			}
		}
		return false
	}
	return false
}

func IsDangerousCommand(cmd string) (bool, string) {
	trimmed := strings.TrimSpace(cmd)
	if isDestructiveRM(trimmed) {
		return true, fmt.Sprintf("Comando rm recursivo/forçado sobre destino de alto risco %q", trimmed)
	}
	if nivel, regra, found := SharedRiskLevel(trimmed); found {
		if nivel == NivelBloquear {
			return true, fmt.Sprintf("Comando bloqueado pela lista de comandos perigosos (%s): %s", regra, trimmed)
		}
		return false, ""
	}
	for _, pattern := range dangerousCmdPatterns {
		if pattern.MatchString(trimmed) {
			return true, fmt.Sprintf("Comando potencialmente destrutivo detectado: %s", trimmed)
		}
	}
	return false, ""
}

// IsRiskyAutoCommand verifica se um comando deve exigir confirmação estrita no modo /auto
func IsRiskyAutoCommand(cmd string) (bool, string) {
	trimmed := strings.TrimSpace(cmd)
	if trimmed == "" {
		return false, ""
	}

	// Checa comandos perigosos clássicos
	if dangerous, reason := IsDangerousCommand(trimmed); dangerous {
		return true, reason
	}

	if writesToFile(trimmed) {
		return true, "Comando grava em arquivo (redirecionamento > ou >>)"
	}

	// Checa padrões de risco com fronteiras de palavra (evita falsos positivos como git add ou sync).
	// Desconta antes 2>&1 e >/dev/null, que não alteram nada.
	checked := harmlessRedirect.ReplaceAllString(trimmed, "")
	if nivel, regra, found := SharedRiskLevel(checked); found {
		if nivel != "" {
			return true, fmt.Sprintf("Comando com potencial de alteração do sistema (%s)", regra)
		}
		return false, ""
	}
	for _, p := range riskyAutoPatterns {
		if p.MatchString(checked) {
			return true, fmt.Sprintf("Comando com potencial de alteração do sistema: %s", p.String())
		}
	}

	return false, ""
}
