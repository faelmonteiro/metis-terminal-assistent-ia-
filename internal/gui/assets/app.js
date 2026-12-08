    // Ponte janela -> Go. Cada método chama window.go<Nome>, registrado no Go
    // com w.Bind("go<Nome>", ...) em gui.go. internal/gui/bridge_test.go confere
    // que todo método chamado na página existe aqui e no Go: foi a falta dessa
    // checagem que deixou saveReport, resolveConfirm, cancelQuery e
    // clearConversation chamando o vazio.
    function goCall(name, ...args) {
      const fn = window['go' + name];
      if (typeof fn === 'function') return fn(...args);
      console.warn('[Metis] função do Go ausente: go' + name);
    }
    window.backend = {
      startQuery: (text, auto) => goCall('StartQuery', text, !!auto),
      cancelQuery: () => goCall('CancelQuery'),
      clearConversation: () => goCall('ClearConversation'),
      saveReport: (path) => goCall('SaveReport', path || ''),
      copyClipboard: (text) => goCall('CopyClipboard', text),
      sendKitty: (text) => goCall('SendKitty', text),
      sendKittyConfirmed: (text) => goCall('SendKittyConfirmed', text),
      resolveConfirm: (allowed) => goCall('ResolveConfirm', !!allowed),
      resolveStepLimit: (moreSteps, proceed) => goCall('ResolveStepLimit', moreSteps, !!proceed),
      close: () => goCall('Close'),
      windowReady: () => goCall('WindowReady'),
      selectTheme: (themeId) => goCall('SelectTheme', themeId),
      selectProviderModel: (provId, model) => goCall('SelectProviderModel', provId, model),
      addProviderModel: (provId, model) => goCall('AddProviderModel', provId, model),
      removeProviderModel: (provId, model) => goCall('RemoveProviderModel', provId, model),
      removeProviderModels: (provId, models) =>
        goCall('RemoveProviderModels', provId, typeof models === 'string' ? models : JSON.stringify(models)),
      syncScreen: (nLines) => goCall('SyncScreen', nLines),
      syncMetis: () => goCall('SyncMetis'),
      setWindowOpacity: (opacity) => goCall('SetWindowOpacity', parseInt(opacity, 10)),
      saveWindowOpacity: (opacity) => goCall('SaveWindowOpacity', parseInt(opacity, 10)),
      clearSelection: () => goCall('ClearSelection'),
    };

    let currentIndex = 0;
    let currentProvider = (window.__INITIAL_PROVIDER__) ? window.__INITIAL_PROVIDER__.toLowerCase() : "groq";
    let currentModel = (window.__INITIAL_MODEL__) || "qwen/qwen3.8-27b";
    let currentThemeId = (window.__INITIAL_THEME__ && window.__INITIAL_THEME__.id) || (function(){ try { return localStorage.getItem('metis_theme_id'); } catch(e){} })() || "metis_oracle";
    let currentWindowOpacity = (typeof window.__INITIAL_OPACITY__ === 'number') ? window.__INITIAL_OPACITY__ : (function(){ try { return parseInt(localStorage.getItem('metis_window_opacity')) || 85; } catch(e){} return 85; })();
    let currentThemeObj = window.__INITIAL_THEME__ || (function(){ try { return JSON.parse(localStorage.getItem('metis_theme_obj')); } catch(e){} })() || null;
    let lastCode = "";
    let extractedCommands = [];
    const turnCommands = new Map();
    let rawResponseAccumulator = "";
    let hasSelection = false;
    let selLines = 0;
    let screenLines = 30;
    let capturedScreen = "";
    let capturedSelection = "";
    let systemHost = window.__INITIAL_HOST__ || "terminal";
    let systemUser = window.__INITIAL_USER__ || "user";
    let systemPid = window.__INITIAL_PID__ || "---";
    let systemWinId = "";
    let systemTerminal = window.__INITIAL_TERM__ || "Terminal";

    function updatePidDisplay() {
      const pidEl = document.getElementById('diagAiPid');
      if (pidEl && systemPid && systemPid !== '---') {
        pidEl.innerText = systemPid;
        if (systemWinId) {
          pidEl.title = `Terminal: ${systemTerminal} • PID: ${systemPid} (Janela #${systemWinId})`;
        } else {
          pidEl.title = `Terminal: ${systemTerminal} • PID: ${systemPid}`;
        }
      }
      const termEl = document.getElementById('diagAiTerm');
      if (termEl && systemTerminal && systemTerminal !== '---') {
        termEl.innerText = systemTerminal;
        termEl.title = `Terminal conectado: ${systemTerminal}`;
      }
    }

    function setSystemHost(host, user, pid, winId, termName) {
      if (host) systemHost = host;
      if (user) systemUser = user;
      if (pid) systemPid = pid;
      if (winId) systemWinId = winId;
      if (termName) systemTerminal = termName;
      updatePidDisplay();
    }

    // Provedores sincronizados do Metis (config_models.json / .env)
    let loadedProviders = (window.__INITIAL_PROVIDERS_LIST__ && Array.isArray(window.__INITIAL_PROVIDERS_LIST__) && window.__INITIAL_PROVIDERS_LIST__.length > 0)
      ? window.__INITIAL_PROVIDERS_LIST__
      : [
          { id: "g4f", num: "1", name: "Web G4F", icon: "🌍", active_model: "gpt-4o", models: ["gpt-4o", "gpt-4o-mini", "deepseek-r1", "llama-3.3-70b", "qwen-2.5-coder-32b"] },
          { id: "ollama", num: "2", name: "Ollama Local", icon: "🤖", active_model: "llama3.2:3b", models: ["llama3.2:3b", "llama3.2-vision:11b", "qwen3.5:9b", "qwen3.5:4b", "qwen2.5-coder:7b"] },
          { id: "gemini", num: "3", name: "Gemini", icon: "✨", active_model: "gemini-2.0-flash", models: ["gemini-2.0-flash", "gemini-1.5-flash", "gemini-1.5-pro"] },
          { id: "groq", num: "4", name: "Groq", icon: "🚀", active_model: "qwen/qwen3.8-27b", models: ["qwen/qwen3.8-27b", "llama-3.3-70b-versatile"] },
          { id: "nvidia", num: "5", name: "NVIDIA", icon: "🟢", active_model: "meta/llama-3.2-11b-vision-instruct", models: ["meta/llama-3.2-11b-vision-instruct", "meta/llama-3.2-90b-vision-instruct"] },
          { id: "openrouter", num: "6", name: "OpenRouter", icon: "🪐", active_model: "", models: [] }
        ];

    // Temas oficiais e sincronizados do Metis
    let loadedThemes = {
      "metis_oracle": {
        id: "metis_oracle", name: "Metis Oracle", icon: "🏛️", category: "PADRÃO",
        description: "Dourado âmbar com azul espacial profundo e sobriedade analítica.",
        bg_main: "#080f1d", bg_card: "#0e1a30", bg_input: "#12223f", border: "#1e3557",
        border_glow: "#fad094", fg_text: "#f8fafc", fg_sub: "#94a3b8", accent_gold: "#fad094",
        accent_cyan: "#67e8f9", user_bubble: "#193155", ai_bubble: "#0e1a30",
        primary_btn_bg: "#d97706", primary_btn_hover: "#f59e0b", primary_btn_fg: "#ffffff",
        badge_bg: "#0e1c2e", badge_border: "#1c2e47"
      },
      "olympus_greek": {
        id: "olympus_greek", name: "Olimpo Sagrado", icon: "🏺", category: "MITOLOGIA GREGA",
        description: "Mármore e bronze de Delfos, ouro divino e a nobreza sábia de Atena.",
        bg_main: "#17120a", bg_card: "#231c11", bg_input: "#302617", border: "#5a4522",
        border_glow: "#d4af37", fg_text: "#fdfbf7", fg_sub: "#d6d3d1", accent_gold: "#d4af37",
        accent_cyan: "#93c5fd", user_bubble: "#3d301c", ai_bubble: "#231c11",
        primary_btn_bg: "#b48b18", primary_btn_hover: "#d4af37", primary_btn_fg: "#000000",
        badge_bg: "#2b2111", badge_border: "#5a4522"
      },
      "valhalla_nordic": {
        id: "valhalla_nordic", name: "Valhalla & Runas", icon: "⚡", category: "MITOLOGIA NÓRDICA",
        description: "Fiordes glaciais, aço forjado e luzes místicas da Aurora Boreal.",
        bg_main: "#061523", bg_card: "#0a2238", bg_input: "#0f2d4a", border: "#184a75",
        border_glow: "#38bdf8", fg_text: "#f0fdf4", fg_sub: "#a5f3fc", accent_gold: "#34d399",
        accent_cyan: "#38bdf8", user_bubble: "#143e66", ai_bubble: "#0a2238",
        primary_btn_bg: "#0284c7", primary_btn_hover: "#0ea5e9", primary_btn_fg: "#ffffff",
        badge_bg: "#0a2842", badge_border: "#184a75"
      },
      "dracula_synth": {
        id: "dracula_synth", name: "Dracula Synth", icon: "🧛", category: "CYBERPUNK",
        description: "Roxo cósmico, rosa neon vibrante e estética retrowave futurista.",
        bg_main: "#170b29", bg_card: "#23113d", bg_input: "#311754", border: "#5e248f",
        border_glow: "#f472b6", fg_text: "#fdf4ff", fg_sub: "#f0abfc", accent_gold: "#f472b6",
        accent_cyan: "#c084fc", user_bubble: "#441b75", ai_bubble: "#23113d",
        primary_btn_bg: "#9333ea", primary_btn_hover: "#a855f7", primary_btn_fg: "#ffffff",
        badge_bg: "#331354", badge_border: "#5e248f"
      },
      "nord_ocean": {
        id: "nord_ocean", name: "Nord Arctic", icon: "❄️", category: "MINIMALISTA",
        description: "Azul glacial ártico, tons frios serenos e clareza polar cristalina.",
        bg_main: "#0d1726", bg_card: "#142238", bg_input: "#1b2e4c", border: "#2a4873",
        border_glow: "#88c0d0", fg_text: "#eceff4", fg_sub: "#88c0d0", accent_gold: "#ebcb8b",
        accent_cyan: "#88c0d0", user_bubble: "#263f66", ai_bubble: "#142238",
        primary_btn_bg: "#434c5e", primary_btn_hover: "#5e81ac", primary_btn_fg: "#eceff4",
        badge_bg: "#182a44", badge_border: "#2a4873"
      },
      "matrix_emerald": {
        id: "matrix_emerald", name: "Matrix Emerald", icon: "🌲", category: "HACKER",
        description: "Preto e verde fosforoso com realces esmeralda luminosos de terminal.",
        bg_main: "#031409", bg_card: "#062210", bg_input: "#0a3017", border: "#155c2d",
        border_glow: "#10b981", fg_text: "#ecfdf5", fg_sub: "#6ee7b7", accent_gold: "#10b981",
        accent_cyan: "#34d399", user_bubble: "#0f421f", ai_bubble: "#062210",
        primary_btn_bg: "#059669", primary_btn_hover: "#10b981", primary_btn_fg: "#ffffff",
        badge_bg: "#0a3618", badge_border: "#155c2d"
      },
      "onyx_mono": {
        id: "onyx_mono", name: "Onyx Minimal", icon: "🌑", category: "MONOCROMÁTICO",
        description: "Preto carvão e cinza titânio puro para foco extremo sem distrações.",
        bg_main: "#121215", bg_card: "#1a1a1f", bg_input: "#24242b", border: "#363642",
        border_glow: "#e4e4e7", fg_text: "#fafafa", fg_sub: "#a1a1aa", accent_gold: "#f4f4f5",
        accent_cyan: "#a1a1aa", user_bubble: "#2f2f38", ai_bubble: "#1a1a1f",
        primary_btn_bg: "#27272a", primary_btn_hover: "#3f3f46", primary_btn_fg: "#ffffff",
        badge_bg: "#1e1e24", badge_border: "#363642"
      }
    };
    let selectedProvObj = null;

    const itemsData = [
      {
        getTitle: () => {
          if (hasSelection) {
            return `⚡ SELEÇÃO DO MOUSE (${selLines} LINHAS)`;
          }
          return `🖥️ SAÍDA DO TERMINAL (${screenLines} LINHAS)`;
        },
        getDesc: () => {
          if (hasSelection) {
            return `Texto selecionado no terminal detectado em tempo real (${selLines} linhas). Se selecionar outro trecho, atualiza na hora.`;
          }
          return `Nenhuma seleção ativa no mouse. Capturadas as últimas ${screenLines} linhas do buffer do Kitty. Selecione qualquer trecho no terminal para focar.`;
        },
        getBtn: () => {
          if (hasSelection) {
            return `Analisar Seleção (${selLines} lin) [Enter]`;
          }
          return `Analisar Terminal (${screenLines} lin) [Enter]`;
        },
        renderContent: () => {
          if (hasSelection && capturedSelection) {
            return `
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-shrink:0;">
                <span style="color:var(--accent-gold); font-weight:700; font-size:11px;">⚡ Pré-visualização da Seleção do Mouse:</span>
                <span style="font-size:10px; background:rgba(34,197,94,0.15); color:#22c55e; border:1px solid rgba(34,197,94,0.3); padding:1px 6px; border-radius:9999px; font-weight:700;">● Tempo Real</span>
              </div>
              <div style="color:var(--accent-cyan); white-space:pre-wrap; word-break:break-word; font-family:monospace; font-size:11.5px; line-height:1.5; background:rgba(0,0,0,0.3); padding:8px 10px; border-radius:5px; border:1px solid rgba(103,232,249,0.3); overflow-y:auto; overflow-x:auto; flex:1; min-height:0;">${escapeHtml(capturedSelection)}</div>
            `;
          }
          if (capturedScreen) {
            return `
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-shrink:0;">
                <span style="color:#22c55e; font-weight:700; font-size:11px;">🖥️ Últimas ${screenLines} linhas do terminal:</span>
                <span style="font-size:10px; color:var(--fg-sub);">(Selecione o erro no terminal com o mouse)</span>
              </div>
              <div style="color:var(--fg-text); white-space:pre-wrap; word-break:break-word; font-family:monospace; font-size:11.5px; line-height:1.5; background:rgba(0,0,0,0.3); padding:8px 10px; border-radius:5px; border:1px solid var(--border); overflow-y:auto; overflow-x:auto; flex:1; min-height:0;">${escapeHtml(capturedScreen)}</div>
            `;
          }
          return `
            <div style="display:flex; flex-direction:column; justify-content:center; align-items:center; height:100%; color:var(--fg-sub); font-size:11.5px; gap:6px; padding:20px 0;">
              <span style="font-size:18px; opacity:0.6;">🖥️</span>
              <span>Terminal ativo e pronto para análise</span>
            </div>
          `;
        }
      },
      {
        getTitle: () => "🤖 AGENTE AUTÔNOMO (/AUTO)",
        getDesc: () => "Diagnostica o erro do terminal e resolve problemas executando comandos passo a passo.",
        getBtn: () => "Iniciar /auto [Enter]",
        renderContent: () => {
          return `<div style="overflow-y:auto; flex:1; min-height:0;">• <span style="color:var(--accent-gold);">Diagnóstico:</span> Avalia traceback e contexto de erro<br/>• <span style="color:var(--accent-cyan);">Execução:</span> Propõe e roda comandos com segurança<br/>• <span style="color:#22c55e;">Passos:</span> Suporta <span style="color:var(--accent-gold);">-p &lt;passos&gt;</span> (ex: /auto -p 10)<br/>• <span style="color:#22c55e;">Linhas:</span> Suporta <span style="color:var(--accent-gold);">-&lt;linhas&gt;</span> ou <span style="color:var(--accent-gold);">-n &lt;linhas&gt;</span> (ex: -3 ou -n 30)</div>`;
        }
      },
      {
        getTitle: () => "🤖 IA LOCAL E WEB (OFFLINE & BRIDGE)",
        getDesc: () => "Escolha entre execução 100% privada no Ollama ou busca online pelo G4F.",
        getBtn: () => "Escolher IA Local / Web [Enter]",
        renderContent: () => {
          return `<div style="overflow-y:auto; flex:1; min-height:0;">• <span style="color:var(--accent-gold); font-weight:700;">🤖 Ollama Local:</span> <span style="color:var(--accent-cyan);">${escapeHtml(getProviderModel('ollama'))}</span> (100% Offline)<br/>• <span style="color:#34d399; font-weight:700;">🌍 Web G4F:</span> <span style="color:var(--accent-cyan);">${escapeHtml(getProviderModel('g4f'))}</span> (Bridge Web Gratuito)<br/>• <span style="color:var(--fg-sub);">Privacidade:</span> Ollama processa localmente sem internet<br/>• <span style="color:var(--fg-sub);">Fallback:</span> Se a Web falhar, chaveia automaticamente para o Ollama</div>`;
        }
      },
      {
        getTitle: () => "⚙️ GERENCIAR MODELOS &amp; PROVEDORES",
        getDesc: () => "Sincronizado diretamente com os servidores e modelos do Metis Suite.",
        getBtn: () => "Gerenciar Provedores [Enter]",
        renderContent: () => {
          let rows = [];
          loadedProviders.forEach(p => {
            const isAct = p.id.toLowerCase() === currentProvider.toLowerCase();
            const star = isAct ? ' <span style="color:#22c55e; font-weight:700;">(Ativo)</span>' : '';
            rows.push(`${p.icon} <b>${p.num}. ${p.name}:</b> <span style="color:var(--accent-cyan);">${escapeHtml(p.active_model)}</span>${star}`);
          });
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-shrink:0;">
              <span style="font-size:11px; color:var(--accent-gold); font-weight:700;">Modelos Configurados no Metis:</span>
              <button class="sync-metis-btn" style="padding:2px 8px; font-size:10.5px;" onclick="event.stopPropagation(); syncWithMetis();" title="Recarrega .env e config_models.json do Metis">
                <span class="sync-spin">🔄</span> <span class="sync-btn-label">Sincronizar com Metis</span>
              </button>
            </div>
            <div style="overflow-y:auto; flex:1; min-height:0;">${rows.join('<br/>')}</div>
          `;
        }
      },
      {
        getTitle: () => "📖 GUIA DE COMANDOS &amp; ATALHOS",
        getDesc: () => "Referência rápida das teclas de atalho, comandos e recursos do Metis.",
        getBtn: () => "Ver Ajuda Completa [Enter]",
        renderContent: () => {
          return `<div style="overflow-y:auto; flex:1; min-height:0;"><table class="help-table">
            <tr><td class="help-key">Ctrl + Shift + E</td><td class="help-desc">Abre o Metis flutuante no Kitty</td></tr>
            <tr><td class="help-key">Ctrl + Y</td><td class="help-desc">Copia código da resposta para clipboard</td></tr>
            <tr><td class="help-key">Ctrl + S</td><td class="help-desc">Injeta e executa código no Kitty ativo</td></tr>
            <tr><td class="help-key">1, 2, 3...</td><td class="help-desc">Copia o comando [n] gerado na resposta</td></tr>
            <tr><td class="help-key">Shift + Enter</td><td class="help-desc">Pula linha no texto da pergunta</td></tr>
            <tr><td class="help-key">Ctrl + C</td><td class="help-desc">Interrompe a resposta ou fecha o app</td></tr>
            <tr><td class="help-key">Ctrl + Q / Esc</td><td class="help-desc">Fechar assistente / Voltar ao menu</td></tr>
            <tr><td class="help-key">/auto [objetivo]</td><td class="help-desc">Agente autônomo (-p passos, ex: -p 10)</td></tr>
            <tr><td class="help-key">/s [pergunta]</td><td class="help-desc">Recaptura tela atualizada do terminal</td></tr>
            <tr><td class="help-key">/salvar</td><td class="help-desc">Exporta diagnóstico para ~/metis-docs/</td></tr>
            <tr><td class="help-key">/limpar</td><td class="help-desc">Limpa a conversa e tela do chat</td></tr>
            <tr><td class="help-key">/retry</td><td class="help-desc">Repete a última consulta com a IA</td></tr>
            <tr><td class="help-key">Ctrl+R / F5</td><td class="help-desc">Sincroniza provedores com o Metis</td></tr>
            <tr><td class="help-key">[6] (no Menu)</td><td class="help-desc">Volta ao Chat com histórico ativo</td></tr>
          </table></div>`;
        }
      }
    ];

    function hexToRgba(hex, alpha) {
      if (!hex || !hex.startsWith('#')) return hex;
      let c = hex.substring(1);
      if (c.length === 3) {
        c = c.split('').map(x => x + x).join('');
      }
      if (c.length === 6) {
        const num = parseInt(c, 16);
        const r = (num >> 16) & 255;
        const g = (num >> 8) & 255;
        const b = num & 255;
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
      return hex;
    }

    function setMetisTheme(theme, opacityVal) {
      if (!theme) return;
      currentThemeObj = theme;
      if (theme.id) currentThemeId = theme.id;

      if (typeof opacityVal === 'number' && opacityVal > 0) {
        currentWindowOpacity = opacityVal;
      } else if (typeof window.__INITIAL_OPACITY__ === 'number' && window.__INITIAL_OPACITY__ > 0) {
        currentWindowOpacity = window.__INITIAL_OPACITY__;
      } else if (!currentWindowOpacity) {
        currentWindowOpacity = 85;
      }

      const opVal = currentWindowOpacity;
      const alphaMain = Math.max(0.40, Math.min(1.0, opVal / 100.0));
      const alphaCard = Math.max(0.45, Math.min(1.0, alphaMain * 0.96));
      const alphaInput = Math.max(0.55, Math.min(1.0, alphaMain * 0.98));
      const alphaUser = Math.max(0.35, Math.min(1.0, alphaMain * 0.90));
      const alphaAi = Math.max(0.25, Math.min(1.0, alphaMain * 0.80));

      const root = document.documentElement;
      if (theme.bg_main) root.style.setProperty('--bg-main', hexToRgba(theme.bg_main, alphaMain));
      if (theme.bg_card) root.style.setProperty('--bg-card', hexToRgba(theme.bg_card, alphaCard));
      if (theme.bg_input) root.style.setProperty('--bg-input', hexToRgba(theme.bg_input, alphaInput));
      if (theme.border) root.style.setProperty('--border', theme.border);
      if (theme.border_glow) root.style.setProperty('--border-glow', theme.border_glow);
      if (theme.fg_text) root.style.setProperty('--fg-text', theme.fg_text);
      if (theme.fg_sub) root.style.setProperty('--fg-sub', theme.fg_sub);
      if (theme.accent_gold) root.style.setProperty('--accent-gold', theme.accent_gold);
      if (theme.accent_cyan) root.style.setProperty('--accent-cyan', theme.accent_cyan);
      if (theme.user_bubble) root.style.setProperty('--user-bubble', hexToRgba(theme.user_bubble, alphaUser));
      if (theme.ai_bubble) root.style.setProperty('--ai-bubble', hexToRgba(theme.ai_bubble, alphaAi));
      if (theme.primary_btn_bg) root.style.setProperty('--primary-btn-bg', theme.primary_btn_bg);
      if (theme.primary_btn_hover) root.style.setProperty('--primary-btn-hover', theme.primary_btn_hover);
      if (theme.primary_btn_fg) root.style.setProperty('--primary-btn-fg', theme.primary_btn_fg);
      if (theme.badge_bg) root.style.setProperty('--badge-bg', hexToRgba(theme.badge_bg, alphaCard));
      if (theme.badge_border) root.style.setProperty('--badge-border', theme.badge_border);
      if (theme.bg_card || theme.bg_main) root.style.setProperty('--bg-popup', hexToRgba(theme.bg_card || theme.bg_main, 0.97));

      // Atualiza badge de tema no cabeçalho
      const badgeIcon = document.getElementById('themeBadgeIcon');
      const badgeText = document.getElementById('themeBadgeText');
      if (badgeIcon && theme.icon) badgeIcon.innerText = theme.icon;
      if (badgeText && theme.name) badgeText.innerText = theme.name;

      // Fundo dinâmico da janela sem bordas externas usando transparência RGBA
      const appWin = document.querySelector('.app-window');
      if (appWin) {
        const cCard = hexToRgba(theme.bg_card || '#0e1a30', alphaCard);
        const cMain = hexToRgba(theme.bg_main || '#080f1d', alphaMain);
        appWin.style.background = `radial-gradient(circle at 50% 0%, ${cCard}, ${cMain} 80%)`;
        appWin.style.border = 'none';
        appWin.style.boxShadow = 'none';
      }

      // Aplica as cores e gradiente do tema na janela do menu de opções e modais
      applyModalTheme(theme, opVal);

      // Salva no localStorage para persistência e carregamento imediato
      try {
        if (theme.id) localStorage.setItem('metis_theme_id', theme.id);
        localStorage.setItem('metis_theme_obj', JSON.stringify(theme));
        localStorage.setItem('metis_window_opacity', String(opVal));
      } catch (e) {}

      syncOpacitySliderUI();
      renderThemesGrid();
      updatePreview();
    }

    function applyModalTheme(theme, opVal) {
      if (!theme) return;
      const op = (typeof opVal === 'number' && opVal > 0) ? opVal : (currentWindowOpacity || 85);
      const alphaMain = Math.max(0.40, Math.min(1.0, op / 100.0));
      const alphaCard = Math.max(0.45, Math.min(1.0, alphaMain * 0.96));

      const modalCont = document.querySelector('.provider-modal-container');
      if (modalCont) {
        const cCardModal = hexToRgba(theme.bg_card || '#0e1a30', alphaCard);
        const cMainModal = hexToRgba(theme.bg_main || '#080f1d', alphaMain);
        modalCont.style.background = `radial-gradient(circle at 50% 0%, ${cCardModal}, ${cMainModal} 85%)`;
        modalCont.style.borderColor = theme.border_glow || theme.border || 'var(--border-glow)';
        if (theme.border_glow) {
          modalCont.style.boxShadow = `0 12px 40px rgba(0, 0, 0, 0.65), 0 0 25px ${hexToRgba(theme.border_glow, 0.35)}`;
        }
      }

      const provModal = document.querySelector('.provider-modal');
      if (provModal) {
        provModal.style.background = hexToRgba(theme.bg_main || '#080f1d', Math.min(0.65, alphaMain * 0.75));
      }

      const confirmBox = document.querySelector('.confirm-modal-box');
      if (confirmBox) {
        const cCardModal = hexToRgba(theme.bg_card || '#0e1a30', Math.min(0.96, alphaCard * 1.05));
        const cMainModal = hexToRgba(theme.bg_main || '#080f1d', Math.min(0.96, alphaMain * 1.05));
        confirmBox.style.background = `radial-gradient(circle at 50% 0%, ${cCardModal}, ${cMainModal} 85%)`;
        confirmBox.style.borderColor = theme.border_glow || theme.accent_gold || '#f59e0b';
        if (theme.border_glow) {
          confirmBox.style.boxShadow = `0 0 35px ${hexToRgba(theme.border_glow, 0.4)}`;
        }
      }

      const deleteBox = document.querySelector('.delete-modal-box');
      if (deleteBox) {
        const cCardModal = hexToRgba(theme.bg_card || '#0e1a30', Math.min(0.96, alphaCard * 1.05));
        const cMainModal = hexToRgba(theme.bg_main || '#080f1d', Math.min(0.96, alphaMain * 1.05));
        deleteBox.style.background = `radial-gradient(circle at 50% 0%, ${cCardModal}, ${cMainModal} 85%)`;
      }
    }

    function setThemesList(themesMap) {
      if (themesMap && typeof themesMap === 'object') {
        loadedThemes = themesMap;
        renderThemesGrid();
      }
    }

    function getProviderModel(id) {
      const p = loadedProviders.find(x => x.id.toLowerCase() === id.toLowerCase());
      return p ? p.active_model : "padrão";
    }

    function escapeHtml(str) {
      if (!str) return '';
      return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function updatePreview() {
      const item = itemsData[currentIndex];
      if (!item) {
        return;
      }
      document.getElementById('diagTitle').innerHTML = item.getTitle();
      document.getElementById('diagDesc').innerHTML = item.getDesc();
      document.getElementById('codeSnippetBox').innerHTML = item.renderContent();
      document.getElementById('btnApply').innerText = item.getBtn();

      document.querySelectorAll('.action-btn').forEach((btn, idx) => {
        if (idx === currentIndex) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
      updatePidDisplay();
    }

    function setProvidersList(list) {
      if (Array.isArray(list) && list.length > 0) {
        loadedProviders = list;
      }
      if (selectedProvObj) {
        const fresh = loadedProviders.find(p => p.id.toLowerCase() === selectedProvObj.id.toLowerCase());
        if (fresh) {
          selectedProvObj = fresh;
          const subview = document.getElementById('modelsSubview');
          if (subview && subview.style.display === 'flex') {
            openModelsSubview(fresh);
          }
        }
      }
      renderProvidersGrid();
      updatePreview();
      updateChatHeaderModel();
    }

    function setSmartContext(hasSel, sLines, scLines, selText, screenText) {
      hasSelection = hasSel;
      selLines = sLines;
      screenLines = scLines || 30;
      capturedSelection = selText || "";
      capturedScreen = screenText || "";

      const btnText = document.getElementById('btnContextText');
      const btnIcon = document.getElementById('btnContextIcon');
      if (btnText && btnIcon) {
        if (hasSelection) {
          btnText.innerText = `Seleção (${selLines} lin)`;
          btnIcon.innerText = "⚡";
        } else {
          btnText.innerText = `Terminal (${screenLines} lin)`;
          btnIcon.innerText = "🖥️";
        }
      }
      updatePreview();
    }

    function clearActiveSelection(e) {
      if (e) e.stopPropagation();
      hasSelection = false;
      selLines = 0;
      capturedSelection = "";
      if (window.backend && window.backend.clearSelection) {
        window.backend.clearSelection();
      }
      updateRealtimeSelection(false, 0, "");
    }

    function updateRealtimeSelection(hasSel, sLines, selText) {
      hasSelection = hasSel;
      selLines = sLines;
      capturedSelection = selText || "";

      const btnText = document.getElementById('btnContextText');
      const btnIcon = document.getElementById('btnContextIcon');
      if (btnText && btnIcon) {
        if (hasSelection) {
          btnText.innerText = `Seleção (${selLines} lin)`;
          btnIcon.innerText = "⚡";
        } else {
          btnText.innerText = `Terminal (${screenLines} lin)`;
          btnIcon.innerText = "🖥️";
        }
      }

      // Se a janela estiver exibindo o Dashboard principal e na ação de Diagnóstico, atualiza o preview na hora
      const dash = document.getElementById('dashboardView');
      if (dash && dash.style.display !== 'none' && currentIndex === 0) {
        updatePreview();
      }

      // Atualiza o indicador visual de seleção no chat em tempo real
      const chatIndicator = document.getElementById('chatSelectionIndicator');
      const chatSelLines = document.getElementById('chatSelLines');
      const chatSelPreview = document.getElementById('chatSelPreview');
      const chatInput = document.getElementById('chatInput');

      if (chatIndicator) {
        if (hasSelection && capturedSelection) {
          chatIndicator.style.display = 'flex';
          if (chatSelLines) chatSelLines.innerText = selLines;
          if (chatSelPreview) {
            const firstLine = capturedSelection.split('\n')[0].trim();
            chatSelPreview.innerText = firstLine.length > 60 ? (firstLine.substring(0, 60) + '...') : firstLine;
          }
          if (chatInput && !chatInput.value.trim()) {
            chatInput.placeholder = "Pergunte sobre o trecho selecionado... [Enter para analisar]";
          }
        } else {
          chatIndicator.style.display = 'none';
          if (chatInput && !chatInput.value.trim()) {
            chatInput.placeholder = "Digite sua pergunta ou / para comandos... [Enter]";
          }
        }
      }
    }

    function setProvider(prov, model, latency) {
      currentProvider = prov.toLowerCase();
      currentModel = model;
      
      const p = loadedProviders.find(x => x.name.toLowerCase() === prov.toLowerCase() || x.id.toLowerCase() === prov.toLowerCase());
      if (p) {
        p.active_model = model;
      }

      const statusLabel = document.getElementById('statusLabel');
      if (statusLabel) {
        statusLabel.innerText = 'Testando...';
        statusLabel.style.color = 'var(--accent-gold)';
      }
      const dot = document.querySelector('.status-dot');
      if (dot) {
        dot.style.background = 'var(--accent-gold)';
        dot.style.boxShadow = '0 0 8px var(--accent-gold)';
      }

      const badge = document.getElementById('statusBadge');
      if (badge) {
        badge.title = `${prov} (${model}) • ${latency || 'testando...'} • Clique para trocar provedor/modelo`;
      }

      // Atualiza caixa de informações da IA no card do terminal (estilo dww.png)
      const diagModel = document.getElementById('diagAiModel');
      if (diagModel) {
        const fullModelText = `${prov} (${model})`;
        diagModel.innerText = fullModelText;
        diagModel.title = fullModelText;
      }

      const diagLat = document.getElementById('diagAiLatency');
      if (diagLat) {
        diagLat.innerText = latency ? (latency.startsWith('~') ? latency : `~${latency}`) : 'testando...';
      }

      const diagStatusVal = document.getElementById('diagAiStatusVal');
      if (diagStatusVal) {
        diagStatusVal.innerHTML = `<span style="color:var(--accent-gold);">● Testando...</span>`;
      }

      renderProvidersGrid();
      updatePreview();
    }

    function setProviderStatus(name, model, isOnline, errorMsg, latency) {
      currentProvider = name.toLowerCase();
      currentModel = model;

      const dot = document.querySelector('.status-dot');
      const badge = document.getElementById('statusBadge');
      const statusLabel = document.getElementById('statusLabel');
      
      const p = loadedProviders.find(x => x.name.toLowerCase() === name.toLowerCase() || x.id.toLowerCase() === name.toLowerCase());
      if (p) {
        p.active_model = model;
        p.isOnline = isOnline;
        p.latency = latency;
        p.errorMsg = errorMsg;
      }

      // Atualiza caixa de informações da IA no card do terminal (estilo dww.png)
      const diagModel = document.getElementById('diagAiModel');
      if (diagModel) {
        const fullModelText = `${name} (${model})`;
        diagModel.innerText = fullModelText;
        diagModel.title = fullModelText;
      }

      const diagLat = document.getElementById('diagAiLatency');
      const latStr = name.toLowerCase() === 'ollama' ? `Local (~${latency}ms)` : `~${latency}ms`;
      if (diagLat) {
        diagLat.innerText = isOnline ? latStr : '---';
      }

      const diagStatusVal = document.getElementById('diagAiStatusVal');
      if (diagStatusVal) {
        if (isOnline) {
          diagStatusVal.innerHTML = `<span style="color:#22c55e;">● OK</span>`;
        } else {
          diagStatusVal.innerHTML = `<span style="color:#ef4444;">● Offline</span>`;
        }
      }

      if (isOnline) {
        if (dot) {
          dot.style.background = '#22c55e';
          dot.style.boxShadow = '0 0 8px #22c55e';
        }
        if (statusLabel) {
          statusLabel.innerText = 'Online';
          statusLabel.style.color = '#22c55e';
        }
        if (badge) badge.title = `${name} (${model}) • Conexão ativa (${latStr}) • Clique para trocar provedor/modelo`;
      } else {
        if (dot) {
          dot.style.background = '#ef4444';
          dot.style.boxShadow = '0 0 8px #ef4444';
        }
        if (statusLabel) {
          statusLabel.innerText = 'Offline';
          statusLabel.style.color = '#ef4444';
        }
        if (badge) badge.title = `${name} (${model}) • Erro: ${errorMsg || 'Falha na conexão'} • Clique para trocar provedor/modelo`;
      }

      renderProvidersGrid();
      updatePreview();
    }

    function showDashboard() {
      document.getElementById('dashboardView').style.display = 'grid';
      document.getElementById('inputSectionWrapper').style.display = 'block';
      document.getElementById('chatView').style.display = 'none';
      document.getElementById('providerModal').style.display = 'none';
      document.getElementById('cmdInput').focus();
    }

    function showChat() {
      document.getElementById('dashboardView').style.display = 'none';
      document.getElementById('inputSectionWrapper').style.display = 'none';
      document.getElementById('chatView').style.display = 'flex';
      document.getElementById('providerModal').style.display = 'none';
      setTimeout(() => {
        const ci = document.getElementById('chatInput');
        if (ci) ci.focus();
      }, 50);
    }

    let viewBeforeModal = 'dashboard';

    function showProvidersModal() {
      const chatView = document.getElementById('chatView');
      viewBeforeModal = (chatView && chatView.style.display === 'flex') ? 'chat' : 'dashboard';
      switchModalTab('providers');
      if (currentThemeObj) {
        applyModalTheme(currentThemeObj, currentWindowOpacity);
      }
      document.getElementById('providerModal').style.display = 'flex';
    }

    function showThemesModal() {
      const chatView = document.getElementById('chatView');
      viewBeforeModal = (chatView && chatView.style.display === 'flex') ? 'chat' : 'dashboard';
      switchModalTab('themes');
      if (currentThemeObj) {
        applyModalTheme(currentThemeObj, currentWindowOpacity);
      }
      document.getElementById('providerModal').style.display = 'flex';
    }

    function closeModal() {
      document.getElementById('providerModal').style.display = 'none';
      isMultiSelectMode = false;
      if (typeof selectedModelsForBatch !== 'undefined') {
        selectedModelsForBatch.clear();
      }
      if (viewBeforeModal === 'chat') {
        showChat();
      } else {
        showDashboard();
      }
    }

    function syncOpacitySliderUI() {
      const slider = document.getElementById('opacitySlider');
      const disp = document.getElementById('opacityValueDisplay');
      const op = (typeof currentWindowOpacity === 'number' && currentWindowOpacity >= 30 && currentWindowOpacity <= 100) ? currentWindowOpacity : 60;
      if (slider) slider.value = op;
      if (disp) disp.innerText = op + '%';
    }

    function onOpacitySliderInput(val) {
      const intVal = parseInt(val, 10);
      if (isNaN(intVal) || intVal < 30 || intVal > 100) return;
      currentWindowOpacity = intVal;
      const disp = document.getElementById('opacityValueDisplay');
      if (disp) disp.innerText = intVal + '%';

      // 1. Atualiza transparência das variáveis CSS em tempo real
      if (currentThemeObj) {
        setMetisTheme(currentThemeObj, intVal);
      }

      // 2. Notifica o backend em Go para atualizar a janela GTK em tempo real
      window.backend.setWindowOpacity(intVal);
    }

    function onOpacitySliderChange(val) {
      const intVal = parseInt(val, 10);
      if (isNaN(intVal) || intVal < 30 || intVal > 100) return;
      currentWindowOpacity = intVal;
      window.backend.saveWindowOpacity(intVal);
    }

    function showHelpModal() {
      const chatView = document.getElementById('chatView');
      viewBeforeModal = (chatView && chatView.style.display === 'flex') ? 'chat' : 'dashboard';
      const grid = document.getElementById('providersGrid');
      grid.innerHTML = itemsData[4].renderContent();
      document.getElementById('providersGrid').style.display = 'flex';
      document.getElementById('themesGrid').style.display = 'none';
      document.getElementById('modelsSubview').style.display = 'none';
      document.getElementById('modalTitle').innerHTML = '📖 Guia de Comandos &amp; Atalhos';
      document.getElementById('providerModal').style.display = 'flex';
    }

    function switchModalTab(tab) {
      document.getElementById('modelsSubview').style.display = 'none';

      if (tab === 'providers') {
        document.getElementById('tabBtnProviders').classList.add('active');
        document.getElementById('tabBtnThemes').classList.remove('active');
        document.getElementById('modalTitle').innerHTML = '⚙️ Provedores &amp; Servidores (Metis)';
        document.getElementById('providersGrid').style.display = 'flex';
        const tv = document.getElementById('themesView');
        if (tv) tv.style.display = 'none';
        renderProvidersGrid();
      } else {
        document.getElementById('tabBtnThemes').classList.add('active');
        document.getElementById('tabBtnProviders').classList.remove('active');
        document.getElementById('modalTitle').innerHTML = '🎨 Temas &amp; Transparência (Metis)';
        document.getElementById('providersGrid').style.display = 'none';
        const tv = document.getElementById('themesView');
        if (tv) tv.style.display = 'flex';
        document.getElementById('themesGrid').style.display = 'grid';
        syncOpacitySliderUI();
        renderThemesGrid();
      }
    }

    function showLocalWebModal() {
      showProvidersModal();
      const grid = document.getElementById('providersGrid');
      grid.innerHTML = '';

      const localWebProvs = [
        loadedProviders.find(p => p.id === 'g4f') || { id: "g4f", num: "1", name: "Web G4F", icon: "🌍", active_model: "gpt-4o", models: ["gpt-4o", "gpt-4o-mini", "deepseek-r1"] },
        loadedProviders.find(p => p.id === 'ollama') || { id: "ollama", num: "2", name: "Ollama Local", icon: "🤖", active_model: "llama3.2:3b", models: ["llama3.2:3b", "qwen2.5-coder:7b"] }
      ];

      localWebProvs.forEach((p, idx) => {
        const isSelected = p.id.toLowerCase() === currentProvider.toLowerCase();
        const div = document.createElement('div');
        div.className = 'provider-card' + (isSelected ? ' selected' : '');
        div.innerHTML = `
          <div class="provider-card-left">
            <span class="provider-card-name">${p.icon} [${idx + 1}] ${escapeHtml(p.name)}</span>
            <span class="provider-card-model">${escapeHtml(p.active_model)}</span>
            <span style="font-size: 10.5px; color: var(--fg-sub);">${p.id === 'ollama' ? '🔒 100% Offline' : '🌐 Web Bridge'}</span>
          </div>
          <div class="provider-card-right">
            ${isSelected ? '<span style="color:#22c55e; font-size:11px; font-weight:700;">● Ativo</span>' : ''}
            <span class="provider-card-arrow">›</span>
          </div>
        `;
        div.onclick = () => {
          openModelsSubview(p);
        };
        grid.appendChild(div);
      });

      document.getElementById('providersGrid').style.display = 'flex';
      document.getElementById('themesGrid').style.display = 'none';
      document.getElementById('modelsSubview').style.display = 'none';
      document.getElementById('modalTitle').innerHTML = '🤖 Escolha a IA Local ou Web (Metis)';
      document.getElementById('providerModal').style.display = 'flex';
    }

    function renderProvidersGrid() {
      const grid = document.getElementById('providersGrid');
      grid.innerHTML = '';

      loadedProviders.forEach(p => {
        const isSelected = p.id.toLowerCase() === currentProvider.toLowerCase();
        const div = document.createElement('div');
        div.className = 'provider-card' + (isSelected ? ' selected' : '');
        let statusBadgeHtml = '';
        if (p.isOnline === true) {
          statusBadgeHtml = `<span style="color:#22c55e; font-size:10.5px; font-weight:700;">● ${p.latency}ms</span>`;
        } else if (p.isOnline === false) {
          statusBadgeHtml = `<span style="color:#ef4444; font-size:10.5px; font-weight:700;">⚠️ Offline</span>`;
        } else if (isSelected) {
          statusBadgeHtml = `<span style="color:#22c55e; font-size:10.5px;">● Ativo</span>`;
        }

        div.innerHTML = `
          <div class="provider-card-left">
            <span class="provider-card-name">${p.icon} ${p.num}. ${escapeHtml(p.name)}</span>
            <span class="provider-card-model">${escapeHtml(p.active_model)}</span>
          </div>
          <div class="provider-card-right">
            ${statusBadgeHtml}
            <span class="provider-card-arrow">›</span>
          </div>
        `;
        div.onclick = () => {
          openModelsSubview(p);
        };
        grid.appendChild(div);
      });
    }

    function renderThemesGrid() {
      const grid = document.getElementById('themesGrid');
      grid.innerHTML = '';

      const themesArray = Object.values(loadedThemes);
      if (themesArray.length === 0) return;

      themesArray.forEach(t => {
        const isSelected = t.id.toLowerCase() === currentThemeId.toLowerCase();
        const card = document.createElement('div');
        card.className = 'theme-card' + (isSelected ? ' selected' : '');
        card.innerHTML = `
          <div class="theme-card-header">
            <span>${t.icon || '🎨'} ${escapeHtml(t.name)}</span>
            <span class="theme-card-category">${escapeHtml(t.category || 'TEMA')}</span>
          </div>
          <div class="theme-card-desc">${escapeHtml(t.description || '')}</div>
          <div class="theme-palette-preview">
            <div class="theme-palette-dot" style="background: ${t.bg_main};" title="Fundo Principal"></div>
            <div class="theme-palette-dot" style="background: ${t.bg_card};" title="Fundo de Cards"></div>
            <div class="theme-palette-dot" style="background: ${t.border_glow};" title="Glow / Borda"></div>
            <div class="theme-palette-dot" style="background: ${t.accent_gold};" title="Destaque Principal"></div>
            <div class="theme-palette-dot" style="background: ${t.accent_cyan};" title="Destaque Secundário"></div>
          </div>
          ${isSelected ? '<div style="color:#22c55e; font-size:10.5px; font-weight:700; margin-top:2px;">✓ Tema Ativo</div>' : ''}
        `;
        card.onclick = () => {
          selectTheme(t.id);
        };
        grid.appendChild(card);
      });
    }

    function selectTheme(themeId) {
      window.backend.selectTheme(themeId);
      if (loadedThemes[themeId]) {
        setMetisTheme(loadedThemes[themeId], currentWindowOpacity);
        applyModalTheme(loadedThemes[themeId], currentWindowOpacity);
      }
    }

    let isMultiSelectMode = false;
    let selectedModelsForBatch = new Set();

    function toggleMultiSelectMode() {
      isMultiSelectMode = !isMultiSelectMode;
      if (!isMultiSelectMode) {
        selectedModelsForBatch.clear();
      }
      if (selectedProvObj) {
        openModelsSubview(selectedProvObj);
      }
    }

    function toggleModelSelection(modelName) {
      if (selectedModelsForBatch.has(modelName)) {
        selectedModelsForBatch.delete(modelName);
      } else {
        selectedModelsForBatch.add(modelName);
      }
      updateBulkBar();
      const list = document.getElementById('modelsList');
      if (list) {
        const items = list.querySelectorAll('.model-item-btn');
        items.forEach(it => {
          const nameEl = it.querySelector('.model-item-name');
          const cb = it.querySelector('.model-checkbox');
          if (nameEl && cb) {
            const m = nameEl.innerText.trim();
            const checked = selectedModelsForBatch.has(m);
            cb.checked = checked;
            it.classList.toggle('checked-for-delete', checked);
          }
        });
      }
    }

    function toggleSelectAllModels(checked) {
      if (!selectedProvObj || !selectedProvObj.models) return;
      if (checked) {
        selectedProvObj.models.forEach(m => selectedModelsForBatch.add(m));
      } else {
        selectedModelsForBatch.clear();
      }
      updateBulkBar();
      const list = document.getElementById('modelsList');
      if (list) {
        const items = list.querySelectorAll('.model-item-btn');
        items.forEach(it => {
          const cb = it.querySelector('.model-checkbox');
          if (cb) cb.checked = checked;
          it.classList.toggle('checked-for-delete', checked);
        });
      }
    }

    function updateBulkBar() {
      const count = selectedModelsForBatch.size;
      const countEl = document.getElementById('bulkSelectedCount');
      const numEl = document.getElementById('bulkDeleteNum');
      const delBtn = document.getElementById('btnBulkDelete');
      const allCb = document.getElementById('bulkSelectAllCheckbox');

      if (countEl) countEl.innerText = `${count} selecionado(s)`;
      if (numEl) numEl.innerText = count;
      if (delBtn) delBtn.disabled = (count === 0);
      if (allCb && selectedProvObj && selectedProvObj.models) {
        allCb.checked = (selectedProvObj.models.length > 0 && count === selectedProvObj.models.length);
      }
    }

    function deleteSelectedModels() {
      if (!selectedProvObj || selectedModelsForBatch.size === 0) return;
      openDeleteModal(selectedProvObj.id, Array.from(selectedModelsForBatch));
    }

    function openModelsSubview(provObj) {
      if (selectedProvObj && selectedProvObj.id !== provObj.id) {
        selectedModelsForBatch.clear();
      }
      selectedProvObj = provObj;
      document.getElementById('providersGrid').style.display = 'none';
      document.getElementById('themesGrid').style.display = 'none';
      document.getElementById('modelsSubview').style.display = 'flex';
      document.getElementById('modalTitle').innerHTML = `${provObj.icon} ${provObj.name} • Escolher Modelo`;
      document.getElementById('modelsSubtitle').innerHTML = `Modelos disponíveis (${provObj.models ? provObj.models.length : 0}):`;

      const toggleBtn = document.getElementById('btnToggleMultiSelect');
      const bulkBar = document.getElementById('bulkActionBar');
      if (toggleBtn) {
        toggleBtn.classList.toggle('active', isMultiSelectMode);
        toggleBtn.innerText = isMultiSelectMode ? '✖ Cancelar Seleção' : '☑️ Selecionar Vários';
      }
      if (bulkBar) {
        bulkBar.style.display = isMultiSelectMode ? 'flex' : 'none';
      }
      updateBulkBar();

      const list = document.getElementById('modelsList');
      list.innerHTML = '';

      if (provObj.models && provObj.models.length > 0) {
        provObj.models.forEach(m => {
          const isCurrent = m === provObj.active_model;
          const isChecked = selectedModelsForBatch.has(m);
          const btn = document.createElement('div');
          btn.className = 'model-item-btn' + (isCurrent ? ' active' : '') + (isChecked ? ' checked-for-delete' : '');
          if (isMultiSelectMode) {
            btn.innerHTML = `
              <div class="model-item-left">
                <input type="checkbox" class="model-checkbox" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); toggleModelSelection('${escapeHtml(m)}');" />
                <span class="model-item-name">${escapeHtml(m)}</span>
              </div>
              <div class="model-item-right">
                ${isCurrent ? '<span class="model-active-badge">✓ Atual</span>' : ''}
                <button class="model-delete-btn" title="Remover modelo obsoleto da lista" onclick="event.stopPropagation(); removeModel('${escapeHtml(provObj.id)}', '${escapeHtml(m)}');">🗑️</button>
              </div>
            `;
            btn.onclick = () => {
              toggleModelSelection(m);
            };
          } else {
            btn.innerHTML = `
              <div class="model-item-left">
                <span class="model-item-bullet">${isCurrent ? '●' : '○'}</span>
                <span class="model-item-name">${escapeHtml(m)}</span>
              </div>
              <div class="model-item-right">
                ${isCurrent ? '<span class="model-active-badge">✓ Atual</span>' : '<span class="model-select-label">Selecionar</span>'}
                <button class="model-delete-btn" title="Remover modelo obsoleto da lista" onclick="event.stopPropagation(); removeModel('${escapeHtml(provObj.id)}', '${escapeHtml(m)}');">🗑️</button>
              </div>
            `;
            btn.onclick = () => {
              selectModel(provObj.id, m);
            };
          }
          list.appendChild(btn);
        });
      } else {
        const emptyDiv = document.createElement('div');
        emptyDiv.style.cssText = 'padding: 20px; text-align: center; color: var(--fg-sub); font-size: 11.5px; font-style: italic; background: var(--bg-card); border-radius: 8px; border: 1px dashed var(--border); margin: 8px 0;';
        emptyDiv.innerHTML = 'Nenhum modelo configurado para este provedor.<br><span style="color:var(--accent-cyan);">Digite o identificador do modelo abaixo e clique em "Usar Modelo" para adicioná-lo.</span>';
        list.appendChild(emptyDiv);
      }

      const customInput = document.getElementById('customModelInput');
      customInput.value = '';
      if (!isMultiSelectMode) {
        customInput.focus();
      }

      const handleAddOrSelect = () => {
        const val = customInput.value.trim();
        if (val) {
          if (window.backend && window.backend.addProviderModel) {
            window.backend.addProviderModel(provObj.id, val);
          }
          selectModel(provObj.id, val);
        }
      };

      document.getElementById('btnSaveCustomModel').onclick = handleAddOrSelect;

      customInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
          handleAddOrSelect();
        }
      };
    }

    function backToProvidersList() {
      isMultiSelectMode = false;
      selectedModelsForBatch.clear();
      switchModalTab('providers');
    }

    let isSyncingMetis = false;

    function syncWithMetis() {
      if (isSyncingMetis) return;
      isSyncingMetis = true;

      const btns = document.querySelectorAll('.sync-metis-btn');
      btns.forEach(btn => {
        btn.classList.add('syncing');
        const txt = btn.querySelector('.sync-btn-label') || btn.querySelector('#syncBtnText') || btn.querySelector('span:not(.sync-spin)');
        if (txt) {
          txt.innerText = 'Sincronizando...';
        } else {
          btn.innerHTML = '<span class="sync-spin">🔄</span> <span class="sync-btn-label">Sincronizando...</span>';
        }
      });

      if (window.backend && typeof window.backend.syncMetis === 'function') {
        window.backend.syncMetis();
      } else {
        setTimeout(onMetisSynced, 600);
      }

      // Timeout de salvaguarda
      setTimeout(() => {
        if (isSyncingMetis) {
          onMetisSynced();
        }
      }, 5000);
    }

    function onMetisSynced() {
      isSyncingMetis = false;
      const btns = document.querySelectorAll('.sync-metis-btn');
      btns.forEach(btn => {
        btn.classList.remove('syncing');
        btn.classList.add('synced');
        const txt = btn.querySelector('.sync-btn-label') || btn.querySelector('#syncBtnText') || btn.querySelector('span:not(.sync-spin)');
        if (txt) {
          txt.innerText = '✓ Sincronizado!';
        } else {
          btn.innerHTML = '<span class="sync-spin">🔄</span> <span class="sync-btn-label">✓ Sincronizado!</span>';
        }
      });

      // Se a subview de modelos de um provedor estiver aberta, atualiza a lista
      if (selectedProvObj) {
        const fresh = loadedProviders.find(p => p.id.toLowerCase() === selectedProvObj.id.toLowerCase());
        if (fresh) {
          selectedProvObj = fresh;
          const subview = document.getElementById('modelsSubview');
          if (subview && subview.style.display === 'flex') {
            openModelsSubview(fresh);
          }
        }
      }

      renderProvidersGrid();
      updatePreview();
      updateChatHeaderModel();

      setTimeout(() => {
        const resetBtns = document.querySelectorAll('.sync-metis-btn');
        resetBtns.forEach(btn => {
          btn.classList.remove('synced');
          const txt = btn.querySelector('.sync-btn-label') || btn.querySelector('#syncBtnText') || btn.querySelector('span:not(.sync-spin)');
          if (txt) {
            txt.innerText = 'Sincronizar com Metis';
          } else {
            btn.innerHTML = '<span class="sync-spin">🔄</span> <span class="sync-btn-label">Sincronizar com Metis</span>';
          }
        });
      }, 2000);
    }

    function selectModel(provId, modelName) {
      if (window.backend && window.backend.selectProviderModel) {
        window.backend.selectProviderModel(provId, modelName);
      }
      const p = loadedProviders.find(x => x.id.toLowerCase() === provId.toLowerCase());
      if (p) {
        p.active_model = modelName;
        if (!p.models.includes(modelName)) {
          p.models.unshift(modelName);
        }
      }
      const provDisplayName = p ? p.name : provId;
      setProvider(provDisplayName, modelName, provId === 'ollama' ? 'local' : '120ms');

      // Fecha o modal sem disparar requisição automática
      document.getElementById('providerModal').style.display = 'none';

      // Se o usuário estava no chat, restaura a tela de chat e exibe aviso amigável
      const chatView = document.getElementById('chatView');
      const isChatVisible = (viewBeforeModal === 'chat') || (chatView && chatView.style.display === 'flex');

      if (isChatVisible) {
        showChat();
        const respArea = document.getElementById('responseArea');
        if (respArea) {
          const pill = document.createElement('div');
          pill.className = 'chat-model-switch-pill';
          pill.style.cssText = 'text-align: center; margin: 12px auto; padding: 6px 14px; background: var(--bg-card); border: 1px solid var(--border-glow); border-radius: 20px; font-size: 11.5px; color: var(--accent-gold); max-width: fit-content; box-shadow: 0 2px 8px rgba(0,0,0,0.2);';
          pill.innerHTML = `🔄 Modelo alterado para <strong>${escapeHtml(provDisplayName)}</strong> (<code style="color:var(--accent-cyan); font-family:monospace;">${escapeHtml(modelName)}</code>). Digite sua mensagem para consultar este modelo.`;
          respArea.appendChild(pill);
          respArea.scrollTop = respArea.scrollHeight;
        }
        const ci = document.getElementById('chatInput');
        if (ci) {
          ci.focus();
        }
      } else {
        // Se estava no Dashboard, volta para ele, atualiza o preview e foca no campo de input
        showDashboard();
        updatePreview();
        const cmdInput = document.getElementById('cmdInput');
        if (cmdInput) {
          cmdInput.focus();
        }
      }
    }

    let pendingDeleteProvId = null;
    let pendingDeleteModels = [];

    function removeModel(provId, modelName) {
      openDeleteModal(provId, [modelName]);
    }

    function openDeleteModal(provId, modelsArray) {
      pendingDeleteProvId = provId;
      pendingDeleteModels = Array.isArray(modelsArray) ? modelsArray : [modelsArray];

      const p = loadedProviders.find(x => x.id.toLowerCase() === provId.toLowerCase());
      const provDisplayName = p ? `${p.icon} ${p.name}` : provId;

      const provEl = document.getElementById('deleteModalProvName');
      const titleEl = document.getElementById('deleteModalTitle');
      const labelEl = document.getElementById('deleteModalTargetLabel');
      const modelBadgeEl = document.getElementById('deleteModalModelName');
      const modelsListEl = document.getElementById('deleteModalModelsList');
      const confirmBtn = document.getElementById('btnDeleteConfirm');
      const hintEl = document.getElementById('deleteModalHint');

      if (provEl) provEl.innerText = provDisplayName;

      const isSingle = (pendingDeleteModels.length === 1);

      if (isSingle) {
        if (titleEl) titleEl.innerText = 'Remover Modelo Obsoleto';
        if (labelEl) labelEl.innerText = 'Modelo a ser removido:';
        if (modelBadgeEl) {
          modelBadgeEl.style.display = 'block';
          modelBadgeEl.innerText = pendingDeleteModels[0];
        }
        if (modelsListEl) modelsListEl.style.display = 'none';
        if (confirmBtn) confirmBtn.innerHTML = '🗑️ Remover Modelo [Enter]';
        if (hintEl) hintEl.innerText = 'O modelo será removido da lista de sugestões ativas. Se você precisar dele novamente no futuro, basta digitá-lo no campo de modelo customizado.';
      } else {
        const total = pendingDeleteModels.length;
        if (titleEl) titleEl.innerText = `Remover ${total} Modelos Obsoletos`;
        if (labelEl) labelEl.innerText = `Modelos a serem removidos (${total}):`;
        if (modelBadgeEl) modelBadgeEl.style.display = 'none';
        if (modelsListEl) {
          modelsListEl.style.display = 'flex';
          modelsListEl.innerHTML = '';
          pendingDeleteModels.forEach(m => {
            const badge = document.createElement('div');
            badge.className = 'delete-target-model-badge';
            badge.style.marginTop = '0';
            badge.innerText = m;
            modelsListEl.appendChild(badge);
          });
        }
        if (confirmBtn) confirmBtn.innerHTML = `🗑️ Remover ${total} Modelos [Enter]`;
        if (hintEl) hintEl.innerText = `Todos os ${total} modelos selecionados serão removidos permanentemente das sugestões deste provedor no Metis.`;
      }

      const modal = document.getElementById('deleteModelModal');
      if (modal) {
        modal.style.display = 'flex';
        if (confirmBtn) confirmBtn.focus();
      }
    }

    function closeDeleteModelModal() {
      const modal = document.getElementById('deleteModelModal');
      if (modal) modal.style.display = 'none';
      pendingDeleteProvId = null;
      pendingDeleteModels = [];
    }

    function confirmDeleteModelAction() {
      const provId = pendingDeleteProvId;
      const models = pendingDeleteModels;
      closeDeleteModelModal();

      if (!provId || !models || models.length === 0) return;

      if (models.length === 1) {
        if (window.backend && window.backend.removeProviderModel) {
          window.backend.removeProviderModel(provId, models[0]);
        }
      } else {
        if (window.backend && window.backend.removeProviderModels) {
          window.backend.removeProviderModels(provId, models);
        } else if (window.backend && window.backend.removeProviderModel) {
          models.forEach(m => window.backend.removeProviderModel(provId, m));
        }
      }

      const lowerModels = new Set(models.map(m => (m || '').trim().toLowerCase()));
      const p = loadedProviders.find(x => x.id.toLowerCase() === provId.toLowerCase());
      if (p && p.models) {
        p.models = p.models.filter(x => !lowerModels.has((x || '').trim().toLowerCase()));
        if (p.active_model && lowerModels.has(p.active_model.trim().toLowerCase())) {
          p.active_model = p.models.length > 0 ? p.models[0] : "";
          if (window.backend && window.backend.selectProviderModel && p.active_model) {
            window.backend.selectProviderModel(provId, p.active_model);
          }
        }
      }

      // Limpa a seleção em lote
      selectedModelsForBatch.clear();

      if (selectedProvObj && selectedProvObj.id.toLowerCase() === provId.toLowerCase()) {
        openModelsSubview(p || selectedProvObj);
      }
      renderProvidersGrid();
      updatePreview();
      updateChatHeaderModel();
    }

    // Renderizador Markdown estruturado com suporte aos Cards do Explain
    function renderStructuredResponse(rawText, turnNum) {
      let html = '';
      extractedCommands = [];

      // Limpa comandos deste turno antes de re-parsar (evita duplicatas durante streaming)
      turnCommands.set(turnNum, []);

      const lines = rawText.split('\n');
      let inCodeBlock = false;
      let currentCode = [];
      let cmdIndex = 0;

      for (let i = 0; i < lines.length; i++) {
        let line = lines[i];

        if (line.trim().startsWith('```')) {
          if (!inCodeBlock) {
            inCodeBlock = true;
            currentCode = [];
          } else {
            inCodeBlock = false;
            cmdIndex++;
            const codeStr = currentCode.join('\n');
            extractedCommands.push(codeStr);
            if (cmdIndex === 1) {
              lastCode = codeStr;
            }

            // Armazena comandos por turno para preservar histórico
            turnCommands.get(turnNum).push(codeStr);

            const safeCode = escapeHtml(codeStr);
            html += `
              <div class="cmd-card">
                <div class="cmd-card-header">
                  <span class="cmd-card-title">[${cmdIndex}] bash</span>
                  <div class="cmd-card-actions">
                    <button class="mini-btn copy-btn" onclick="copySpecificCode(${turnNum}, ${cmdIndex - 1}, this)" data-turn="${turnNum}" data-idx="${cmdIndex - 1}">📋 Copiar [${cmdIndex}]</button>
                    <button class="mini-btn inject-btn" onclick="sendSpecificCode(${turnNum}, ${cmdIndex - 1})" data-turn="${turnNum}" data-idx="${cmdIndex - 1}">🚀 Injetar</button>
                  </div>
                </div>
                <div class="cmd-card-body">${safeCode}</div>
              </div>
            `;
          }
          continue;
        }

        if (inCodeBlock) {
          currentCode.push(line);
          continue;
        }

        // Seções Especiais
        if (line.includes('### ⚠️') || line.includes('### ❌') || line.includes('### Falha')) {
          html += `<div class="section-badge diag-badge">⚠️ Falha na Conexão</div><br/>`;
          continue;
        }
        if (line.includes('### ⏱️') || line.includes('### Timeout')) {
          html += `<div class="section-badge diag-badge">⏱️ Timeout de Conexão (60s)</div><br/>`;
          continue;
        }
        if (line.includes('### 🎯 Diagnóstico') || line.includes('### Diagnóstico') || line.startsWith('### 🎯')) {
          html += `<div class="section-badge diag-badge">🎯 Diagnóstico</div><br/>`;
          continue;
        }
        if (line.includes('### 🛠️ Solução Recomendada') || line.includes('### Solução') || line.startsWith('### 🛠️')) {
          html += `<div class="section-badge sol-badge">🛠️ Solução Recomendada</div><br/>`;
          continue;
        }
        if (line.includes('### ⚡ Ações e Comandos Executados') || line.includes('### ⚡') || line.includes('### Ações e Comandos')) {
          html += `<div class="section-badge action-badge">⚡ Ações e Comandos Executados</div><br/>`;
          continue;
        }
        if (line.includes('### 🏁 Conclusão') || line.includes('### 🏁') || line.includes('### Conclusão e Estado Final')) {
          html += `<div class="section-badge done-badge">🏁 Conclusão e Estado Final</div><br/>`;
          continue;
        }
        if (line.includes('### 💡 Dicas') || line.includes('### Dicas e Próximos Passos') || line.startsWith('### 💡')) {
          html += `<div class="section-badge tips-badge">💡 Dicas &amp; Próximos Passos</div><br/>`;
          continue;
        }

        // Citações (> ...)
        if (line.trim().startsWith('>')) {
          let quoteText = escapeHtml(line.trim().substring(1).trim());
          quoteText = quoteText.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:var(--accent-gold);">$1</strong>');
          quoteText = quoteText.replace(/`([^`]+)`/g, '<code style="color:var(--accent-cyan); background:var(--bg-card); padding:1px 4px; border-radius:3px; font-family:monospace;">$1</code>');
          html += `<div class="cmd-quote">${quoteText}</div>`;
          continue;
        }

        // Títulos em negrito (**1. ...**)
        if (line.trim().startsWith('**') && line.trim().endsWith('**')) {
          let titleText = escapeHtml(line.trim().replace(/^\*\*|\*\*$/g, ''));
          html += `<div style="font-weight:700; color:var(--accent-gold); margin-top:8px;">${titleText}</div>`;
          continue;
        }

        // Linhas comuns
        let processed = escapeHtml(line);
        // Inline code `...`
        processed = processed.replace(/`([^`]+)`/g, '<span style="color:var(--accent-cyan); background:var(--bg-card); padding:1px 4px; border-radius:3px; font-family:monospace;">$1</span>');
        // Bold **...**
        processed = processed.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:var(--fg-text);">$1</strong>');

        if (processed.trim() === '') {
          html += '<br/>';
        } else {
          html += `<div>${processed}</div>`;
        }
      }

      if (inCodeBlock && currentCode.length > 0) {
        html += `<pre style="background:var(--bg-main); padding:8px; border-radius:4px; color:var(--accent-cyan); font-family:monospace;">${escapeHtml(currentCode.join('\n'))}</pre>`;
      }

      return html;
    }

    let isStreaming = false;
    let turnCount = 0;
    let currentTurnAccumulator = "";
    let currentAssistantContent = null;

    function appendResponseChunk(chunk) {
      currentTurnAccumulator += chunk;
      rawResponseAccumulator += chunk;
      if (currentAssistantContent) {
        currentAssistantContent.innerHTML = renderStructuredResponse(currentTurnAccumulator, turnCount);
      } else {
        const resp = document.getElementById('responseArea');
        resp.innerHTML = renderStructuredResponse(currentTurnAccumulator, turnCount);
      }
      const resp = document.getElementById('responseArea');
      resp.scrollTop = resp.scrollHeight;
    }

    let activeTurnStartTime = 0;
    let activeTimerInterval = null;

    // Aviso curto do sistema no chat (ex.: resultado do /salvar), sem virar turno da IA.
    function showSystemNotice(msg) {
      const respArea = document.getElementById('responseArea');
      if (!respArea) return;
      showChat();
      const div = document.createElement('div');
      div.className = 'chat-msg';
      div.style.cssText = 'text-align:center; color:var(--accent-gold); font-size:12px; padding:6px 0; white-space:pre-wrap; word-break:break-all;';
      div.innerText = msg;
      respArea.appendChild(div);
      respArea.scrollTop = respArea.scrollHeight;
      const ci = document.getElementById('chatInput');
      if (ci && !ci.disabled) ci.focus();
    }

    function onStreamFinished() {
      isStreaming = false;
      if (activeTimerInterval) {
        clearInterval(activeTimerInterval);
        activeTimerInterval = null;
      }
      if (activeTurnStartTime > 0 && turnCount > 0) {
        const totalMs = Math.round(performance.now() - activeTurnStartTime);
        let timeStr = "";
        if (totalMs < 1000) {
          timeStr = `${totalMs}ms`;
        } else {
          timeStr = `${(totalMs / 1000).toFixed(1)}s`;
        }
        const timerVal = document.getElementById(`turn_timer_val_${turnCount}`);
        if (timerVal) {
          timerVal.innerText = timeStr;
        }
        activeTurnStartTime = 0;
      }

      const ci = document.getElementById('chatInput');
      if (ci) {
        ci.disabled = false;
        ci.focus();
      }
      const sendBtn = document.getElementById('btnSendChat');
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '➤';
      }
      const stopBtn = document.getElementById('btnStop');
      if (stopBtn) {
        stopBtn.style.display = 'none';
      }
    }

    function stopCurrentQuery() {
      if (isStreaming) {
        if (activeTimerInterval) {
          clearInterval(activeTimerInterval);
          activeTimerInterval = null;
        }
        if (window.backend && window.backend.cancelQuery) {
          window.backend.cancelQuery();
        }
        appendResponseChunk("\n\n*⏹️ Operação interrompida pelo usuário (Ctrl+C).*");
        onStreamFinished();
      }
    }

    function clearChatMessages() {
      turnCount = 0;
      currentTurnAccumulator = "";
      rawResponseAccumulator = "";
      extractedCommands = [];
      turnCommands.clear();
      lastCode = "";
      const respArea = document.getElementById('responseArea');
      respArea.innerHTML = `
        <div style="text-align: center; color: var(--fg-sub); padding: 30px 0; font-size: 12.5px;">
          <div style="font-size: 24px; margin-bottom: 6px;">🧹</div>
          <div>Conversa limpa. Digite uma dúvida abaixo para iniciar um novo diagnóstico.</div>
        </div>
      `;
      // Esconde botão "Voltar ao Chat" no dashboard
      const btnBackChat = document.getElementById('btnBackToChat');
      if (btnBackChat) btnBackChat.style.display = 'none';
      if (window.backend && window.backend.clearConversation) {
        window.backend.clearConversation();
      }
      const ci = document.getElementById('chatInput');
      if (ci) {
        ci.value = '';
        ci.focus();
      }
    }

    function copySpecificCode(turnNum, idx, btn) {
      const commands = turnCommands.get(turnNum);
      if (commands && idx >= 0 && idx < commands.length) {
        const cmd = commands[idx];
        if (window.backend && window.backend.copyClipboard) {
          window.backend.copyClipboard(cmd);
        }
        // Feedback visual: muda o texto do botão temporariamente
        if (btn) {
          const originalText = btn.innerText;
          btn.innerText = '✓ Copiado!';
          btn.style.background = 'var(--accent-green, #22c55e)';
          btn.style.borderColor = 'var(--accent-green, #22c55e)';
          setTimeout(() => {
            btn.innerText = originalText;
            btn.style.background = '';
            btn.style.borderColor = '';
          }, 1500);
        }
      }
    }

    function sendSpecificCode(turnNum, idx) {
      const commands = turnCommands.get(turnNum);
      if (commands && idx >= 0 && idx < commands.length) {
        const cmd = commands[idx];
        if (window.backend && window.backend.sendKitty) {
          window.backend.sendKitty(cmd);
        }
      }
    }

    function parseQueryForDisplay(text) {
      let isAuto = false;
      let isSync = false;
      let isSel = false;
      let parsedLines = 0;
      let parsedSteps = 0;

      const words = (text || "").trim().split(/\s+/);
      const remaining = [];

      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (!w) continue;

        if (w === '/auto' || w === '/resolver' || w === '/fix' || w === '/corrigir') {
          isAuto = true;
          continue;
        }
        if (w === '/s' || w === '/sync' || w === '/tela') {
          isSync = true;
          continue;
        }
        if (w === '/sel' || w === '/selecao' || w === '/mouse') {
          isSel = true;
          continue;
        }
        if (w === '-p' || w === '--passos' || w === '--steps' || w === '-steps') {
          if (i + 1 < words.length && /^[0-9]+$/.test(words[i + 1])) {
            parsedSteps = parseInt(words[i + 1], 10);
            i++;
            continue;
          }
        }
        if (/^-(p|steps|passos)=([0-9]+)$/.test(w)) {
          parsedSteps = parseInt(w.split('=')[1], 10);
          continue;
        }
        if (/^-p([0-9]+)$/.test(w)) {
          parsedSteps = parseInt(w.slice(2), 10);
          continue;
        }
        if (w === '-n' || w === '--lines' || w === '-lines') {
          if (i + 1 < words.length && /^[0-9]+$/.test(words[i + 1])) {
            parsedLines = parseInt(words[i + 1], 10);
            i++;
            continue;
          }
        }
        if (/^-(n|lines)=([0-9]+)$/.test(w)) {
          parsedLines = parseInt(w.split('=')[1], 10);
          continue;
        }
        if (/^-n([0-9]+)$/.test(w)) {
          parsedLines = parseInt(w.slice(2), 10);
          continue;
        }
        if (/^-[0-9]+$/.test(w)) {
          parsedLines = parseInt(w.slice(1), 10);
          continue;
        }

        remaining.push(w);
      }

      return {
        isAuto,
        isSync,
        isSel,
        parsedLines,
        parsedSteps,
        cleanQuestion: remaining.join(' ').trim()
      };
    }

    function startQuery(text, auto) {
      if (isStreaming) return;
      let userText = (text !== undefined && text !== null) ? text.trim() : "";
      let isDefaultDiag = false;

      const isAutoMode = auto ||
        userText.startsWith('/auto') ||
        userText.startsWith('/resolver') ||
        userText.startsWith('/fix') ||
        userText.startsWith('/corrigir');

      // Se o usuário não digitou texto específico, assume o diagnóstico inteligente do terminal/seleção
      if (!userText) {
        isDefaultDiag = true;
        userText = hasSelection ?
          "Analisar o trecho selecionado no terminal com o mouse" :
          "Diagnosticar e analisar a tela recente do terminal";
      }

      if (userText === '/copiar' || userText === '/copy') {
        if (lastCode && window.backend && window.backend.copyClipboard) {
          window.backend.copyClipboard(lastCode);
        }
        return;
      }
      if (userText === '/enviar' || userText === '/send') {
        if (lastCode && window.backend && window.backend.sendKitty) {
          window.backend.sendKitty(lastCode);
        }
        return;
      }
      if (userText === '/limpar' || userText === '/clear') {
        clearChatMessages();
        return;
      }
      // /salvar [caminho] não é pergunta: salva direto, sem passar pela IA.
      const firstWord = userText.split(/\s+/)[0];
      if (firstWord === '/salvar' || firstWord === '/save' || firstWord === '/export') {
        if (window.backend && window.backend.saveReport) {
          window.backend.saveReport(userText.slice(firstWord.length).trim());
        }
        return;
      }
      if (userText === '/ajuda' || userText === '/help') {
        executeAction(4);
        return;
      }

      showChat();
      turnCount++;
      isStreaming = true;
      currentTurnAccumulator = "";
      extractedCommands = [];
      lastCode = "";

      const respArea = document.getElementById('responseArea');

      // Se for a primeira mensagem, limpa o texto padrão "Aguardando resposta..."
      if (turnCount === 1) {
        respArea.innerHTML = "";
        // Mostra botão "Voltar ao Chat" no dashboard
        const btnBackChat = document.getElementById('btnBackToChat');
        if (btnBackChat) btnBackChat.style.display = 'flex';
      }

      // Adiciona bolha de mensagem do Usuário
      const userMsgDiv = document.createElement('div');
      userMsgDiv.className = 'chat-msg';

      const parsed = parseQueryForDisplay(userText);
      let mainText = parsed.cleanQuestion;

      if (!mainText) {
        if (parsed.isAuto || isAutoMode) {
          mainText = "Diagnosticar e resolver o problema passo a passo";
        } else if (parsed.isSync) {
          mainText = "Sincronizar e analisar a tela atualizada";
        } else if (parsed.isSel) {
          mainText = "Analisar o trecho selecionado no terminal";
        } else if (parsed.parsedLines > 0) {
          mainText = `Analisar as últimas ${parsed.parsedLines} ${parsed.parsedLines === 1 ? 'linha' : 'linhas'} do terminal`;
        } else if (isDefaultDiag) {
          mainText = (hasSelection && capturedSelection) ? "Analisar o trecho selecionado no terminal" : "Diagnosticar e analisar a tela recente";
        } else {
          mainText = userText;
        }
      }

      let badgesHtml = '';
      if (parsed.isAuto || isAutoMode) {
        badgesHtml += `<span class="chat-tag-badge">🤖 Modo Autônomo</span>`;
      }
      if (parsed.parsedLines > 0) {
        badgesHtml += `<span class="chat-tag-badge">📄 ${parsed.parsedLines} ${parsed.parsedLines === 1 ? 'linha' : 'linhas'}</span>`;
      }
      if (parsed.parsedSteps > 0) {
        badgesHtml += `<span class="chat-tag-badge">⚡ máx ${parsed.parsedSteps} passos</span>`;
      }
      if (hasSelection && capturedSelection) {
        badgesHtml += `<span class="chat-tag-badge gold">⚡ Anexo: Seleção (${selLines} lin)</span>`;
      }

      let displayContent = `<div>${escapeHtml(mainText)}</div>`;
      if (badgesHtml) {
        displayContent += `<div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:6px;">${badgesHtml}</div>`;
      }
      userMsgDiv.innerHTML = `
        <div class="chat-msg-user">
          <div class="chat-msg-user-header" title="${escapeHtml(systemUser)}@${escapeHtml(systemHost)}">
            <span>👤 ${escapeHtml(systemUser)}</span>
            <span style="color:var(--accent-gold); opacity:0.75; font-size:10.5px; font-weight:normal;">• ${escapeHtml(systemTerminal || "Terminal")}</span>
          </div>
          <div>${displayContent}</div>
        </div>
      `;
      respArea.appendChild(userMsgDiv);

      // Adiciona bolha de resposta do Assistente com loader animado e reloginho da IA
      const assistantMsgDiv = document.createElement('div');
      assistantMsgDiv.className = 'chat-msg';
      assistantMsgDiv.innerHTML = `
        <div class="chat-msg-assistant" id="turn_assistant_${turnCount}">
          <div class="chat-msg-assistant-header">
            <span>🤖 ${escapeHtml(currentProvider)}</span>
            <span style="color:var(--accent-gold); opacity:0.85;">• ${escapeHtml(currentModel)}</span>
          </div>
          <div class="chat-msg-assistant-body" id="content_turn_${turnCount}">
            <div style="display: flex; align-items: center; gap: 8px; color: var(--accent-cyan); padding: 4px 0;">
              <span style="font-size: 15px;">⚡</span>
              <span>Consultando <b>${escapeHtml(currentProvider)}</b> (<span style="color:var(--accent-gold);">${escapeHtml(currentModel)}</span>)...</span>
            </div>
          </div>
          <div class="chat-msg-assistant-footer">
            <span class="ai-turn-timer" id="turn_timer_${turnCount}">⏱️ <span id="turn_timer_val_${turnCount}">0.0s</span></span>
          </div>
        </div>
      `;
      respArea.appendChild(assistantMsgDiv);

      // Inicia cronômetro da resposta
      if (activeTimerInterval) {
        clearInterval(activeTimerInterval);
      }
      const currentTurnNum = turnCount;
      activeTurnStartTime = performance.now();
      activeTimerInterval = setInterval(() => {
        const elapsed = (performance.now() - activeTurnStartTime) / 1000;
        const el = document.getElementById(`turn_timer_val_${currentTurnNum}`);
        if (el) {
          el.innerText = `${elapsed.toFixed(1)}s`;
        }
      }, 100);

      currentAssistantContent = document.getElementById(`content_turn_${turnCount}`);
      respArea.scrollTop = respArea.scrollHeight;

      const ci = document.getElementById('chatInput');
      if (ci) {
        ci.disabled = true;
      }
      const sendBtn = document.getElementById('btnSendChat');
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = '⏳';
      }
      const stopBtn = document.getElementById('btnStop');
      if (stopBtn) {
        stopBtn.style.display = 'inline-flex';
      }

      // Oculta indicador de seleção pendente ao despachar a pergunta
      const selIndicator = document.getElementById('chatSelectionIndicator');
      if (selIndicator) {
        selIndicator.style.display = 'none';
      }
      hasSelection = false;
      capturedSelection = '';

      if (window.backend && window.backend.startQuery) {
        const queryToSend = (turnCount === 1 && isDefaultDiag) ? "" : userText;
        window.backend.startQuery(queryToSend, isAutoMode);
      }
    }

    /* Sistema de Comandos Slash (/) e Autocomplete */
    const slashCommands = [
      {
        cmd: "/sel",
        aliases: ["/selecao", "/mouse"],
        label: "/sel [pergunta]",
        desc: "Pergunta focando no trecho selecionado no terminal com mouse",
        icon: "⚡",
        badge: "Mouse",
        run: (inputEl) => {
          hideAllSlashPopups();
          const q = inputEl.value.replace(/^\/sel(ecao)?\s*/i, '').trim();
          inputEl.value = '';
          startQuery(q, false);
        }
      },
      {
        cmd: "/s",
        aliases: ["/sync", "/tela"],
        label: "/s",
        desc: "Recaptura tela recente do terminal Kitty",
        icon: "🔄",
        badge: "Sincronizar",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          startQuery('/s', false);
        }
      },
      {
        cmd: "/auto",
        aliases: ["/resolver", "/fix", "/corrigir"],
        label: "/auto [objetivo]",
        desc: "Modo autônomo multi-passos (ex: /auto -p 10)",
        icon: "🤖",
        badge: "Multi-Step",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '/auto ';
          inputEl.focus();
        }
      },
      {
        cmd: "/copiar",
        aliases: ["/copy"],
        label: "/copiar",
        desc: "Copia o primeiro código gerado (Ctrl+Y)",
        icon: "📋",
        badge: "Ctrl+Y",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          if (lastCode && window.backend && window.backend.copyClipboard) {
            window.backend.copyClipboard(lastCode);
          }
        }
      },
      {
        cmd: "/enviar",
        aliases: ["/send"],
        label: "/enviar",
        desc: "Injeta código diretamente no Kitty (Ctrl+S)",
        icon: "🚀",
        badge: "Ctrl+S",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          if (lastCode && window.backend && window.backend.sendKitty) {
            window.backend.sendKitty(lastCode);
          }
        }
      },
      {
        cmd: "/retry",
        aliases: ["/refazer"],
        label: "/retry",
        desc: "Refaz a última pergunta/consulta à IA",
        icon: "🔁",
        badge: "Refazer",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          startQuery('/retry', false);
        }
      },
      {
        cmd: "/salvar",
        aliases: ["/save", "/export"],
        label: "/salvar",
        desc: "Salva conversa em Markdown (~/metis-docs/)",
        icon: "💾",
        badge: "Salvar .md",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          if (window.backend && window.backend.saveReport) {
            window.backend.saveReport('');
          } else {
            startQuery('/salvar', false);
          }
        }
      },
      {
        cmd: "/limpar",
        aliases: ["/clear"],
        label: "/limpar",
        desc: "Limpa a conversa e inicia novo diagnóstico",
        icon: "🧹",
        badge: "Limpar",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          clearChatMessages();
        }
      },
      {
        cmd: "/ajuda",
        aliases: ["/help"],
        label: "/ajuda",
        desc: "Abre o guia completo de atalhos e comandos",
        icon: "📖",
        badge: "Ajuda",
        run: (inputEl) => {
          hideAllSlashPopups();
          inputEl.value = '';
          executeAction(4);
        }
      }
    ];

    let activeSlashIndex = 0;
    let currentFilteredCommands = [];

    const AUTO_CONFIRM_DESC = 'O modo autônomo requer sua aprovação antes de executar este comando no terminal Kitty.';
    let pendingInjectCmd = null;

    // Comando perigoso no botão "Injetar": pede confirmação antes de digitar no Kitty.
    function showInjectConfirm(cmd, reason) {
      const modal = document.getElementById('confirmModal');
      if (!modal) return;
      pendingInjectCmd = cmd;
      document.getElementById('confirmReason').innerText = reason || 'Comando potencialmente perigoso';
      document.getElementById('confirmCmd').innerText = '$ ' + cmd;
      const desc = document.getElementById('confirmDesc');
      if (desc) desc.innerText = 'Este comando pode apagar ou alterar o sistema. Se você confirmar, ele será apenas digitado no Kitty (sem Enter), para você revisar antes de rodar.';
      const yesBtn = document.getElementById('btnConfirmYes');
      if (yesBtn) yesBtn.innerText = '⚠ Injetar mesmo assim';
      modal.style.display = 'flex';
      // Foco no Cancelar: Enter sozinho não deve liberar um comando destrutivo.
      const noBtn = document.getElementById('btnConfirmNo');
      if (noBtn) noBtn.focus();
    }

    function showConfirmModal(cmd, reason) {
      const modal = document.getElementById('confirmModal');
      if (!modal) return;
      pendingInjectCmd = null;
      const desc = document.getElementById('confirmDesc');
      if (desc) desc.innerText = AUTO_CONFIRM_DESC;
      const yesBtnLabel = document.getElementById('btnConfirmYes');
      if (yesBtnLabel) yesBtnLabel.innerText = '✔ Permitir [Enter]';
      document.getElementById('confirmReason').innerText = reason || 'Comando com potencial de alteração do sistema';
      document.getElementById('confirmCmd').innerText = '$ ' + cmd;
      modal.style.display = 'flex';
      const yesBtn = document.getElementById('btnConfirmYes');
      if (yesBtn) yesBtn.focus();
    }

    function closeConfirmModal(allowed) {
      const modal = document.getElementById('confirmModal');
      if (modal) modal.style.display = 'none';
      if (pendingInjectCmd !== null) {
        const cmd = pendingInjectCmd;
        pendingInjectCmd = null;
        if (allowed && window.backend && window.backend.sendKittyConfirmed) {
          window.backend.sendKittyConfirmed(cmd);
        }
        return;
      }
      if (window.backend && window.backend.resolveConfirm) {
        window.backend.resolveConfirm(allowed);
      }
    }

    function showStepLimitModal(currentSteps, maxSteps) {
      const modal = document.getElementById('stepLimitModal');
      const countEl = document.getElementById('stepLimitCount');
      const inputEl = document.getElementById('customStepsInput');
      if (countEl) countEl.innerText = currentSteps;
      if (inputEl) inputEl.value = '';
      if (modal) {
        modal.style.display = 'flex';
        const yesBtn = document.getElementById('btnStepLimitYes');
        if (yesBtn) setTimeout(() => yesBtn.focus(), 50);
      }
    }

    function closeStepLimitModalUI() {
      const modal = document.getElementById('stepLimitModal');
      if (modal) modal.style.display = 'none';
    }

    function closeStepLimitModal(moreSteps, proceed) {
      closeStepLimitModalUI();
      window.backend.resolveStepLimit(moreSteps, proceed);
    }

    function handleCustomStepLimit() {
      const inputEl = document.getElementById('customStepsInput');
      const val = (inputEl ? inputEl.value : '').trim();
      let steps = 3;
      if (val) {
        const clean = val.replace(/^-p=?/i, '').replace(/^\+/, '').trim();
        const parsed = parseInt(clean, 10);
        if (!isNaN(parsed) && parsed > 0) {
          steps = parsed;
        }
      }
      closeStepLimitModal(steps, true);
    }

    function hideAllSlashPopups() {
      const p1 = document.getElementById('slashPopup');
      const p2 = document.getElementById('cmdSlashPopup');
      if (p1) p1.style.display = 'none';
      if (p2) p2.style.display = 'none';
      activeSlashIndex = 0;
      currentFilteredCommands = [];
    }

    function setupSlashAutocomplete(inputEl, popupEl) {
      if (!inputEl || !popupEl) return;

      function renderSlashList(val) {
        if (!val.startsWith('/')) {
          hideAllSlashPopups();
          return;
        }

        const filter = val.slice(1).toLowerCase().trim();
        currentFilteredCommands = slashCommands.filter(c => {
          if (!filter) return true;
          return c.cmd.toLowerCase().includes(filter) ||
                 c.aliases.some(a => a.toLowerCase().includes(filter)) ||
                 c.desc.toLowerCase().includes(filter);
        });

        if (currentFilteredCommands.length === 0) {
          popupEl.style.display = 'none';
          return;
        }

        if (activeSlashIndex >= currentFilteredCommands.length) {
          activeSlashIndex = 0;
        }

        popupEl.innerHTML = '';
        currentFilteredCommands.forEach((c, idx) => {
          const item = document.createElement('div');
          item.className = 'slash-popup-item' + (idx === activeSlashIndex ? ' active' : '');
          item.innerHTML = `
            <span class="slash-item-icon">${c.icon}</span>
            <div class="slash-item-content">
              <div class="slash-item-cmd">${escapeHtml(c.label)}</div>
              <div class="slash-item-desc">${escapeHtml(c.desc)}</div>
            </div>
            <span class="slash-item-badge">${escapeHtml(c.badge)}</span>
          `;
          item.addEventListener('mouseenter', () => {
            activeSlashIndex = idx;
            Array.from(popupEl.children).forEach((child, i) => {
              if (i === idx) child.classList.add('active');
              else child.classList.remove('active');
            });
          });
          item.addEventListener('mousedown', (e) => {
            e.preventDefault();
            c.run(inputEl);
          });
          popupEl.appendChild(item);
        });

        popupEl.style.display = 'flex';
      }

      inputEl.addEventListener('input', () => {
        renderSlashList(inputEl.value);
      });

      inputEl.addEventListener('keydown', (e) => {
        if (popupEl.style.display === 'flex' && currentFilteredCommands.length > 0) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            activeSlashIndex = (activeSlashIndex + 1) % currentFilteredCommands.length;
            renderSlashList(inputEl.value);
            const activeEl = popupEl.children[activeSlashIndex];
            if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            activeSlashIndex = (activeSlashIndex - 1 + currentFilteredCommands.length) % currentFilteredCommands.length;
            renderSlashList(inputEl.value);
            const activeEl = popupEl.children[activeSlashIndex];
            if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
            return;
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            const cmdObj = currentFilteredCommands[activeSlashIndex];
            if (cmdObj) {
              cmdObj.run(inputEl);
            }
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            hideAllSlashPopups();
            return;
          }
        }
      });

      inputEl.addEventListener('blur', () => {
        setTimeout(hideAllSlashPopups, 180);
      });
    }

    function executeAction(index) {
      if (index === 0) {
        const customQuery = document.getElementById('cmdInput').value.trim();
        startQuery(customQuery, false);
        if (customQuery) {
          document.getElementById('cmdInput').value = '';
        }
      } else if (index === 1) {
        const inputVal = document.getElementById('cmdInput').value.trim();
        if (inputVal) {
          startQuery(inputVal.startsWith('/auto') ? inputVal : ('/auto ' + inputVal), true);
          document.getElementById('cmdInput').value = '';
        } else {
          startQuery('/auto Diagnosticar e resolver o problema atual do terminal passo a passo', true);
        }
      } else if (index === 2) {
        showLocalWebModal();
      } else if (index === 3) {
        showProvidersModal();
      } else if (index === 4) {
        showHelpModal();
      } else if (index === 5) {
        showChat();
      }
    }

    // Teclado
    document.addEventListener('keydown', (e) => {
      // 0. Confirmação de Segurança (Modo Autônomo)
      const confModal = document.getElementById('confirmModal');
      if (confModal && confModal.style.display === 'flex') {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (pendingInjectCmd !== null) {
            // Na injeção, Enter aciona o botão focado (Cancelar por padrão).
            closeConfirmModal(document.activeElement === document.getElementById('btnConfirmYes'));
          } else {
            closeConfirmModal(true);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeConfirmModal(false);
          return;
        }
        return;
      }

      // 0.1 Confirmação de Exclusão de Modelo Obsoleto
      const delModal = document.getElementById('deleteModelModal');
      if (delModal && delModal.style.display === 'flex') {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmDeleteModelAction();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeDeleteModelModal();
          return;
        }
        return;
      }

      // 0.2 Modal de Limite de Passos Atingido (Modo Autônomo)
      const stepModal = document.getElementById('stepLimitModal');
      if (stepModal && stepModal.style.display === 'flex') {
        if (e.key === 'Enter') {
          e.preventDefault();
          const customInput = document.getElementById('customStepsInput');
          if (document.activeElement === customInput && customInput.value.trim() !== '') {
            handleCustomStepLimit();
          } else {
            closeStepLimitModal(3, true); // padrão +3 passos
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeStepLimitModal(0, false);
          return;
        }
        return;
      }

      // 1. Tratamento Global de Ctrl+C (Interromper IA ou Encerrar Metis)
      if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
        // Se há texto selecionado pelo usuário (no chat, código ou campo de texto), permite cópia nativa
        const windowSel = window.getSelection() ? window.getSelection().toString() : "";
        let inputSel = false;
        if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
          const el = document.activeElement;
          if (el.selectionStart !== undefined && el.selectionEnd !== undefined && el.selectionStart !== el.selectionEnd) {
            inputSel = true;
          }
        }

        if ((windowSel && windowSel.length > 0) || inputSel) {
          return; // Permite cópia de texto selecionado
        }

        // Se a IA está respondendo/gerando, interrompe a IA imediatamente
        if (isStreaming) {
          e.preventDefault();
          stopCurrentQuery();
          return;
        }

        // Se a IA não está gerando (conversa concluída ou dashboard), encerra o aplicativo
        e.preventDefault();
        if (window.backend && window.backend.close) {
          window.backend.close();
        }
        return;
      }

      if (document.getElementById('providerModal').style.display === 'flex') {
        if (e.key === 'Escape') {
          if (document.getElementById('modelsSubview').style.display === 'flex') {
            backToProvidersList();
          } else {
            closeModal();
          }
        } else if ((e.ctrlKey && e.key === 'r') || e.key === 'F5') {
          e.preventDefault();
          syncWithMetis();
        }
        return;
      }

      if (document.getElementById('chatView').style.display === 'flex') {
        if (e.key === 'Escape') {
          showDashboard();
        } else if (e.key === 'Enter') {
          if (document.activeElement !== document.getElementById('chatInput')) {
            const chatIn = document.getElementById('chatInput');
            const val = chatIn ? chatIn.value.trim() : "";
            if (val || hasSelection || capturedSelection) {
              e.preventDefault();
              if (chatIn) chatIn.value = '';
              startQuery(val, false);
              return;
            }
          }
        } else if (e.ctrlKey && e.key === 'y') {
          e.preventDefault();
          if (lastCode && window.backend && window.backend.copyClipboard) {
            window.backend.copyClipboard(lastCode);
          }
        } else if (e.ctrlKey && e.key === 's') {
          e.preventDefault();
          if (lastCode && window.backend && window.backend.sendKitty) {
            window.backend.sendKitty(lastCode);
          }
        } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
          if (document.activeElement !== document.getElementById('chatInput')) {
            const cmdIdx = parseInt(e.key) - 1;
            if (cmdIdx < extractedCommands.length) {
              copySpecificCode(cmdIdx);
            }
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        // Esc = Voltar ao menu quando estiver no Chat; senão fecha o assistente
        const chatV = document.getElementById('chatView');
        if (chatV && chatV.style.display === 'flex') {
          e.preventDefault();
          showDashboard();
        } else {
          if (window.backend && window.backend.close) {
            window.backend.close();
          }
        }
      } else if (e.ctrlKey && (e.key === 'q' || e.key === 'c')) {
        if (window.backend && window.backend.close) {
          window.backend.close();
        }
      } else if (e.key === 'ArrowUp') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          if (currentIndex > 0) {
            currentIndex--;
            updatePreview();
          }
        }
      } else if (e.key === 'ArrowDown') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          if (currentIndex < itemsData.length - 1) {
            currentIndex++;
            updatePreview();
          }
        }
      } else if (e.key === '1' || e.key === 'F1') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          currentIndex = 0;
          updatePreview();
          executeAction(0);
        }
      } else if (e.key === '2' || e.key === 'F2') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          currentIndex = 1;
          updatePreview();
          executeAction(1);
        }
      } else if (e.key === '3' || e.key === 'F3') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          currentIndex = 2;
          updatePreview();
          executeAction(2);
        }
      } else if (e.key === '4' || e.key === 'F4') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          currentIndex = 3;
          updatePreview();
          executeAction(3);
        }
      } else if (e.key === '5' || e.key === 'F5') {
        if (document.activeElement !== document.getElementById('cmdInput')) {
          e.preventDefault();
          currentIndex = 4;
          updatePreview();
          executeAction(4);
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        document.getElementById('cmdInput').focus();
      } else if (e.key === 'Enter') {
        const cmdPopup = document.getElementById('cmdSlashPopup');
        if (cmdPopup && cmdPopup.style.display === 'flex') {
          return;
        }
        const inputVal = document.getElementById('cmdInput').value.trim();
        if (inputVal) {
          startQuery(inputVal, inputVal.startsWith('/auto'));
          document.getElementById('cmdInput').value = '';
        } else {
          executeAction(currentIndex);
        }
      }
    });

    document.querySelectorAll('.action-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentIndex = parseInt(btn.getAttribute('data-index'));
        updatePreview();
        executeAction(currentIndex);
      });
    });

    const btnApply = document.getElementById('btnApply');
    if (btnApply) {
      btnApply.addEventListener('click', () => {
        const inputVal = document.getElementById('cmdInput').value.trim();
        if (inputVal) {
          startQuery(inputVal, inputVal.startsWith('/auto'));
          document.getElementById('cmdInput').value = '';
        } else {
          executeAction(currentIndex);
        }
      });
    }

    const btnCopy = document.getElementById('btnCopy');
    if (btnCopy) {
      btnCopy.addEventListener('click', () => {
        if (lastCode && window.backend && window.backend.copyClipboard) {
          window.backend.copyClipboard(lastCode);
        }
      });
    }

    const btnSendKitty = document.getElementById('btnSendKitty');
    if (btnSendKitty) {
      btnSendKitty.addEventListener('click', () => {
        if (lastCode && window.backend && window.backend.sendKitty) {
          window.backend.sendKitty(lastCode);
        }
      });
    }

    const btnSyncChat = document.getElementById('btnSyncChat');
    if (btnSyncChat) {
      btnSyncChat.addEventListener('click', () => {
        startQuery('/s', false);
      });
    }

    const btnRetry = document.getElementById('btnRetry');
    if (btnRetry) {
      btnRetry.addEventListener('click', () => {
        startQuery('/retry', false);
      });
    }

    const btnSave = document.getElementById('btnSave');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        if (window.backend && window.backend.saveReport) {
          window.backend.saveReport('');
        } else {
          startQuery('/salvar', false);
        }
      });
    }

    const btnBack = document.getElementById('btnBack');
    if (btnBack) {
      btnBack.addEventListener('click', () => {
        showDashboard();
      });
    }

    const chatInputEl = document.getElementById('chatInput');
    if (chatInputEl) {
      chatInputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const slashPopup = document.getElementById('slashPopup');
          if (slashPopup && slashPopup.style.display === 'flex') {
            return;
          }
          e.preventDefault();
          const val = chatInputEl.value.trim();
          if (val || hasSelection || capturedSelection) {
            chatInputEl.value = '';
            startQuery(val, false);
          }
        }
      });
    }

    const btnSendChat = document.getElementById('btnSendChat');
    if (btnSendChat) {
      btnSendChat.addEventListener('click', () => {
        const val = document.getElementById('chatInput').value.trim();
        if (val || hasSelection || capturedSelection) {
          document.getElementById('chatInput').value = '';
          startQuery(val, false);
        }
      });
    }

    const btnClearChat = document.getElementById('btnClearChat');
    if (btnClearChat) {
      btnClearChat.addEventListener('click', () => {
        clearChatMessages();
      });
    }

    const btnStopEl = document.getElementById('btnStop');
    if (btnStopEl) {
      btnStopEl.addEventListener('click', () => {
        stopCurrentQuery();
      });
    }

    // Inicializa o sistema de autocomplete para Comandos Slash (/) no Chat e no Dashboard
    setupSlashAutocomplete(document.getElementById('chatInput'), document.getElementById('slashPopup'));
    setupSlashAutocomplete(document.getElementById('cmdInput'), document.getElementById('cmdSlashPopup'));

    // Aplica tema inicial de imediato caso já disponível
    if (window.__INITIAL_THEME__) {
      setMetisTheme(window.__INITIAL_THEME__, window.__INITIAL_OPACITY__);
    } else if (typeof currentThemeObj === 'object' && currentThemeObj) {
      setMetisTheme(currentThemeObj, typeof currentWindowOpacity === 'number' ? currentWindowOpacity : 85);
    }

    // Eventos do Slider de Transparência da Janela
    const opSliderEl = document.getElementById('opacitySlider');
    if (opSliderEl) {
      opSliderEl.addEventListener('input', (e) => onOpacitySliderInput(e.target.value));
      opSliderEl.addEventListener('change', (e) => onOpacitySliderChange(e.target.value));
    }

    // Fechamento suave do modal ao clicar na área externa (backdrop blur)
    const provModalEl = document.getElementById('providerModal');
    if (provModalEl) {
      provModalEl.addEventListener('click', (e) => {
        if (e.target === provModalEl) {
          closeModal();
        }
      });
    }

    syncOpacitySliderUI();

    renderThemesGrid();
    renderProvidersGrid();
    updatePreview();
    updatePidDisplay();
    document.addEventListener('DOMContentLoaded', updatePidDisplay);
    window.addEventListener('load', updatePidDisplay);

    requestAnimationFrame(() => {
      if (window.backend && window.backend.windowReady) {
        window.backend.windowReady();
      }
    });
