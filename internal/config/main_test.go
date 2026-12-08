package config

import (
	"os"
	"testing"
)

// Os testes trocam o HOME por uma pasta temporária. Se METIS_CONFIG_DIR viesse
// do ambiente, modelsConfigPath apontaria para a configuração real do usuário e
// os testes a sobrescreveriam. Por isso ela é apagada antes de tudo.
func TestMain(m *testing.M) {
	os.Unsetenv("METIS_CONFIG_DIR")
	os.Exit(m.Run())
}
