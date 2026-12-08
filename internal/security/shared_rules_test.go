package security

import (
	"bufio"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// usaRegras aponta METIS_CONFIG_DIR para uma pasta com o arquivo dado.
func usaRegras(t *testing.T, conteudo string) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "comandos_perigosos.conf"), []byte(conteudo), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("METIS_CONFIG_DIR", dir)
}

// testdata/casos.txt: "D|comando" precisa ser pego (bloquear ou confirmar);
// "I|comando" precisa passar direto. Os mesmos casos valem para o Python e o zsh.
func TestRegrasCompartilhadasCasos(t *testing.T) {
	regras, err := os.ReadFile("testdata/comandos_perigosos.conf")
	if err != nil {
		t.Fatal(err)
	}
	usaRegras(t, string(regras))

	f, err := os.Open("testdata/casos.txt")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	n := 0
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		linha := sc.Text()
		if linha == "" {
			continue
		}
		esperado, cmd, _ := strings.Cut(linha, "|")
		nivel, _, found := SharedRiskLevel(cmd)
		if !found {
			t.Fatal("arquivo de regras não foi lido")
		}
		switch {
		case esperado == "D" && nivel == "":
			t.Errorf("perigoso passou direto: %q", cmd)
		case esperado == "I" && nivel != "":
			t.Errorf("inofensivo caiu em %q: %q", nivel, cmd)
		}
		n++
	}
	if n < 50 {
		t.Fatalf("poucos casos lidos: %d", n)
	}
}

func TestRegrasCompartilhadasNiveis(t *testing.T) {
	usaRegras(t, `
# comentário
bloquear  \bmkfs\b
confirmar \bsudo\b
confirmar ([invalida
nivel_errado \bls\b
`)

	cases := []struct {
		cmd       string
		dangerous bool // IsDangerousCommand (bloquear)
		risky     bool // IsRiskyAutoCommand (bloquear ou confirmar)
	}{
		{"mkfs.ext4 /dev/sda1", true, true},
		{"SUDO pacman -S x", false, true}, // compara em minúsculas
		{"ls -la", false, false},          // linha com nível errado é ignorada
		{"reboot", false, false},          // o arquivo substitui a lista embutida
	}
	for _, c := range cases {
		if got, _ := IsDangerousCommand(c.cmd); got != c.dangerous {
			t.Errorf("IsDangerousCommand(%q) = %v; esperado %v", c.cmd, got, c.dangerous)
		}
		if got, _ := IsRiskyAutoCommand(c.cmd); got != c.risky {
			t.Errorf("IsRiskyAutoCommand(%q) = %v; esperado %v", c.cmd, got, c.risky)
		}
	}
}

// Sem o arquivo, valem as listas embutidas (o TestMain aponta para pasta vazia).
func TestRegrasCompartilhadasSemArquivo(t *testing.T) {
	if _, _, found := SharedRiskLevel("ls"); found {
		t.Fatal("não devia achar arquivo de regras na pasta de teste")
	}
	if got, _ := IsDangerousCommand("reboot"); !got {
		t.Error("sem arquivo, reboot devia ser bloqueado pela lista embutida")
	}
}
