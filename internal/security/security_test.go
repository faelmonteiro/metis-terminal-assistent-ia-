package security

import "testing"

func TestIsSensitivePath(t *testing.T) {
	cases := []struct {
		path      string
		sensitive bool
	}{
		{"/etc/shadow", true},
		{"/etc/passwd", true},
		{"/root/.bashrc", true},
		{"~/.ssh/id_rsa", true},
		{"~/.config/claude/config.json", true},
		{"/tmp/normal_file.txt", false},
		{"/home/reator/Documents/code.py", false},
	}

	for _, c := range cases {
		got := IsSensitivePath(c.path)
		if got != c.sensitive {
			t.Errorf("IsSensitivePath(%q) = %v; esperado %v", c.path, got, c.sensitive)
		}
	}
}

func TestIsDangerousCommand(t *testing.T) {
	cases := []struct {
		cmd       string
		dangerous bool
	}{
		{"rm -rf /", true},
		{"rm -rf /*", true},
		{"rm -r -f /", true},
		{"rm -f -r /", true},
		{"rm -rf ~", true},
		{"mkfs.ext4 /dev/sda1", true},
		{"dd if=/dev/zero of=/dev/sda", true},
		{":(){ :|:& };:", true},
		{"reboot", true},
		{"ls -la", false},
		{"git status", false},
		{"cat /tmp/test.txt", false},
	}

	for _, c := range cases {
		got, _ := IsDangerousCommand(c.cmd)
		if got != c.dangerous {
			t.Errorf("IsDangerousCommand(%q) = %v; esperado %v", c.cmd, got, c.dangerous)
		}
	}
}

func TestIsRiskyAutoCommand(t *testing.T) {
	cases := []struct {
		cmd   string
		risky bool
	}{
		{"rm file.txt", true},
		{"dd if=/dev/zero of=file.bin", true},
		{"kill 1234", true},
		{"git add file.go", false}, // não deve ter falso positivo com "dd "
		{"sync", false},            // não deve ter falso positivo com "nc "
		{"async_test", false},
		{"ls -la", false},
		// sudo de qualquer tipo pede confirmação
		{"sudo pacman -Rns pacote", true},
		{"sudo systemctl restart nginx", true},
		// gravação em arquivo
		{"echo x > ~/.zshrc", true},
		{"echo x >> notas.txt", true},
		{"cat a.txt | tee b.txt", true},
		{"sed -i 's/a/b/' arquivo", true},
		{"sed -Ei 's/a/b/' arquivo", true},
		{"mv a b", true},
		{"truncate -s 0 log", true},
		// redirecionamentos de diagnóstico e '>' entre aspas continuam livres
		{"ls /x 2>&1", false},
		{"ls /x 2>/dev/null", false},
		{"journalctl -n 50 >/dev/null", false},
		{"awk '$3 > 50' arquivo", false},
		{"sed -n '1,5p' arquivo", false},
		{"grep -n \"->\" main.go", false},
		{"cat x > /dev/sda", true},
	}

	for _, c := range cases {
		got, _ := IsRiskyAutoCommand(c.cmd)
		if got != c.risky {
			t.Errorf("IsRiskyAutoCommand(%q) = %v; esperado %v", c.cmd, got, c.risky)
		}
	}
}
