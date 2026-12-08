package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A configuração de modelos vive num arquivo só (~/.config/metis), o mesmo do
// Metis em Python. Os locais antigos não podem ser gravados: ~/Metis/config_models.json
// é versionado no git do Metis.
func TestConfigGravaSoNoArquivoUnico(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	canonical := filepath.Join(home, ".config", "metis", "config_models.json")
	_ = os.MkdirAll(filepath.Dir(canonical), 0755)
	_ = os.WriteFile(canonical, []byte(`{"active_provider":"groq"}`), 0600)

	cfg := Load()
	if err := cfg.SaveTheme("olympus_greek"); err != nil {
		t.Fatalf("SaveTheme: %v", err)
	}

	data, err := os.ReadFile(canonical)
	if err != nil || !strings.Contains(string(data), "olympus_greek") {
		t.Fatalf("o tema não foi gravado em %s", canonical)
	}

	for _, legacy := range []string{
		filepath.Join(home, "Metis", "config_models.json"),
		filepath.Join(home, ".local", "share", "metis", "app", "config_models.json"),
		filepath.Join(home, ".ZSH", "ai", "config_models.json"),
	} {
		if _, err := os.Stat(legacy); err == nil {
			t.Errorf("não devia gravar cópia em %s", legacy)
		}
	}

	// Nenhum temporário da gravação atômica pode sobrar na pasta.
	entries, _ := os.ReadDir(filepath.Dir(canonical))
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".tmp") {
			t.Errorf("temporário esquecido: %s", e.Name())
		}
	}
}

// Sem o arquivo único, lê um local antigo (migração) e passa a gravar no novo.
func TestConfigMigraDeLocalAntigo(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	legacy := filepath.Join(home, ".ZSH", "ai", "config_models.json")
	_ = os.MkdirAll(filepath.Dir(legacy), 0755)
	_ = os.WriteFile(legacy, []byte(`{"custom_servers":[{"id":"srv_antigo","nome":"Srv Antigo","base_url":"http://x/v1","modelos":["m1"]}]}`), 0600)

	cfg := Load()
	found := false
	for _, p := range cfg.GetProvidersList() {
		if p.ID == "srv_antigo" {
			found = true
		}
	}
	if !found {
		t.Fatalf("servidor do local antigo não foi lido")
	}

	if err := cfg.SaveTheme("olympus_greek"); err != nil {
		t.Fatalf("SaveTheme: %v", err)
	}
	canonical := filepath.Join(home, ".config", "metis", "config_models.json")
	data, err := os.ReadFile(canonical)
	if err != nil || !strings.Contains(string(data), "srv_antigo") {
		t.Fatalf("a migração não gravou o servidor em %s", canonical)
	}
}
