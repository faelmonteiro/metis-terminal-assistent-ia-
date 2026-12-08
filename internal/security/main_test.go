package security

import (
	"os"
	"testing"
)

// Isola os testes da lista real de comandos perigosos do usuário
// (~/.config/metis/comandos_perigosos.conf): aponta METIS_CONFIG_DIR para uma
// pasta vazia, e os testes usam as listas embutidas.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "metis-teste-config-")
	if err != nil {
		panic(err)
	}
	os.Setenv("METIS_CONFIG_DIR", dir)
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}
