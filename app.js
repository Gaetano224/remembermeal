(() => {
  "use strict";

  const MEALS = [
    { key: "colazione", label: "Colazione", badgeClass: "badge-colazione", dotClass: "dot-colazione" },
    { key: "pranzo", label: "Pranzo", badgeClass: "badge-pranzo", dotClass: "dot-pranzo" },
    { key: "cena", label: "Cena", badgeClass: "badge-cena", dotClass: "dot-cena" }
  ];

  const MEAL_ORDER = { colazione: 1, pranzo: 2, cena: 3 };

  const SYMPTOM_CHIPS = [
    "Nessun sintomo",
    "Gonfiore",
    "Acidità",
    "Pesantezza",
    "Nausea",
    "Mal di testa",
    "Stanchezza"
  ];

  const MOOD_CHIPS = [
    "Sereno",
    "Felice",
    "Neutro",
    "Stanco",
    "Stressato",
    "Ansioso",
    "Irritabile"
  ];

  const CONTEXT_CHIPS = [
    "A casa",
    "Al lavoro",
    "Al ristorante",
    "In compagnia",
    "Solo/a",
    "Di fretta",
    "Con calma"
  ];

  const DEFAULT_SETTINGS = {
    colazione_enabled: true,
    colazione_time: "08:00",
    pranzo_enabled: true,
    pranzo_time: "14:00",
    cena_enabled: true,
    cena_time: "23:00",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Rome"
  };

  const LOCAL_KEYS = {
    DEMO_USER: "diario_demo_user",
    ENTRIES: "diario_demo_entries",
    SETTINGS: "diario_demo_settings",
    LOCAL_FIRED: "diario_local_notif_fired",
    LAST_EMAIL: "remembermeal_last_email",
    REMEMBER_ME: "remembermeal_remember_me"
  };

  const config = window.APP_CONFIG || {};
  const hasSupabaseConfig = Boolean(
    config.SUPABASE_URL &&
    config.SUPABASE_ANON_KEY &&
    window.supabase &&
    typeof window.supabase.createClient === "function"
  );

  const authStorageAdapter = {
    getItem(key) {
      return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
    },
    setItem(key, value) {
      const keep = window.localStorage.getItem(LOCAL_KEYS.REMEMBER_ME) !== "false";
      if (keep) {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      }
    },
    removeItem(key) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    }
  };

  const supabaseClient = hasSupabaseConfig
    ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: "remembermeal-auth",
          storage: authStorageAdapter
        }
      })
    : null;

  const state = {
    mode: hasSupabaseConfig ? "cloud" : "demo",
    authTab: "login",
    user: null,
    activeTab: "diary",
    diaryDate: toISODate(new Date()),
    diaryEntries: {}, // { colazione: {...}, pranzo: {...}, cena: {...} }
    reportPeriod: "daily", // daily | weekly | monthly
    reportViewMode: "table", // table | cards
    reportAnchorDate: toISODate(new Date()),
    reportEntries: [],
    filteredReportEntries: [],
    filterMeal: "all",
    filterSearch: "",
    settings: { ...DEFAULT_SETTINGS },
    swRegistration: null,
    pushSubscription: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.add("hidden");
    }, 3200);
  }

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Date helpers (local timezone safe)
  function toISODate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseISODate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(iso, delta) {
    const dt = parseISODate(iso);
    dt.setDate(dt.getDate() + delta);
    return toISODate(dt);
  }

  function addMonths(iso, delta) {
    const dt = parseISODate(iso);
    dt.setDate(1);
    dt.setMonth(dt.getMonth() + delta);
    return toISODate(dt);
  }

  function formatItalianDateFull(iso) {
    const dt = parseISODate(iso);
    return new Intl.DateTimeFormat("it-IT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(dt);
  }

  function formatItalianDateShort(iso) {
    const dt = parseISODate(iso);
    return new Intl.DateTimeFormat("it-IT", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }).format(dt);
  }

  function getPeriodRange(period, anchorIso) {
    const anchor = parseISODate(anchorIso);
    if (period === "daily") {
      return {
        start: anchorIso,
        end: anchorIso,
        label: formatItalianDateFull(anchorIso)
      };
    }

    if (period === "weekly") {
      // Lunedì -> Domenica
      const day = anchor.getDay(); // 0=Dom, 1=Lun...
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const startDt = new Date(anchor);
      startDt.setDate(anchor.getDate() + diffToMonday);
      const endDt = new Date(startDt);
      endDt.setDate(startDt.getDate() + 6);

      const fmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
      const fmtYear = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
      return {
        start: toISODate(startDt),
        end: toISODate(endDt),
        label: `${fmt.format(startDt)} – ${fmtYear.format(endDt)}`
      };
    }

    // monthly
    const startDt = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const endDt = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const label = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(startDt);
    return {
      start: toISODate(startDt),
      end: toISODate(endDt),
      label
    };
  }

  // Storage abstraction (Supabase Cloud OR Demo LocalStorage)
  const Store = {
    async getEntriesInRange(startDate, endDate) {
      if (state.mode === "cloud") {
        const { data, error } = await supabaseClient
          .from("meal_entries")
          .select("*")
          .eq("user_id", state.user.id)
          .gte("entry_date", startDate)
          .lte("entry_date", endDate)
          .order("entry_date", { ascending: true });
        if (error) throw error;
        return sortEntries(data || []);
      }

      const all = readLocalJSON(LOCAL_KEYS.ENTRIES, []);
      return sortEntries(
        all.filter((e) => e.entry_date >= startDate && e.entry_date <= endDate)
      );
    },

    async saveMealEntry(entry) {
      const cleaned = {
        entry_date: entry.entry_date,
        meal_type: entry.meal_type,
        food: (entry.food || "").trim(),
        symptoms: (entry.symptoms || "").trim(),
        mood: (entry.mood || "").trim(),
        context: (entry.context || "").trim()
      };

      const isEmpty = !cleaned.food && !cleaned.symptoms && !cleaned.mood && !cleaned.context;

      if (state.mode === "cloud") {
        if (isEmpty) {
          const { error } = await supabaseClient
            .from("meal_entries")
            .delete()
            .eq("user_id", state.user.id)
            .eq("entry_date", cleaned.entry_date)
            .eq("meal_type", cleaned.meal_type);
          if (error) throw error;
          return null;
        }

        const payload = {
          user_id: state.user.id,
          ...cleaned,
          updated_at: new Date().toISOString()
        };
        const { data, error } = await supabaseClient
          .from("meal_entries")
          .upsert(payload, { onConflict: "user_id,entry_date,meal_type" })
          .select()
          .single();
        if (error) throw error;
        return data;
      }

      // Demo local storage
      let all = readLocalJSON(LOCAL_KEYS.ENTRIES, []);
      all = all.filter(
        (e) => !(e.entry_date === cleaned.entry_date && e.meal_type === cleaned.meal_type)
      );
      if (!isEmpty) {
        all.push({
          id: `${cleaned.entry_date}-${cleaned.meal_type}`,
          ...cleaned,
          updated_at: new Date().toISOString()
        });
      }
      localStorage.setItem(LOCAL_KEYS.ENTRIES, JSON.stringify(all));
      return isEmpty ? null : cleaned;
    },

    async getSettings() {
      const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Rome";
      if (state.mode === "cloud") {
        const { data, error } = await supabaseClient
          .from("notification_settings")
          .select("*")
          .eq("user_id", state.user.id)
          .maybeSingle();
        if (error) throw error;
        if (!data) return { ...DEFAULT_SETTINGS, timezone: detectedTz };
        return {
          colazione_enabled: Boolean(data.colazione_enabled),
          colazione_time: (data.colazione_time || "08:00").slice(0, 5),
          pranzo_enabled: Boolean(data.pranzo_enabled),
          pranzo_time: (data.pranzo_time || "14:00").slice(0, 5),
          cena_enabled: Boolean(data.cena_enabled),
          cena_time: (data.cena_time || "23:00").slice(0, 5),
          timezone: data.timezone || detectedTz
        };
      }

      const saved = readLocalJSON(LOCAL_KEYS.SETTINGS, null);
      return saved ? { ...DEFAULT_SETTINGS, ...saved, timezone: detectedTz } : { ...DEFAULT_SETTINGS, timezone: detectedTz };
    },

    async saveSettings(settings) {
      if (state.mode === "cloud") {
        const payload = {
          user_id: state.user.id,
          colazione_enabled: settings.colazione_enabled,
          colazione_time: settings.colazione_time,
          pranzo_enabled: settings.pranzo_enabled,
          pranzo_time: settings.pranzo_time,
          cena_enabled: settings.cena_enabled,
          cena_time: settings.cena_time,
          timezone: settings.timezone,
          updated_at: new Date().toISOString()
        };
        const { error } = await supabaseClient
          .from("notification_settings")
          .upsert(payload, { onConflict: "user_id" });
        if (error) throw error;
        return;
      }

      localStorage.setItem(LOCAL_KEYS.SETTINGS, JSON.stringify(settings));
    },

    async savePushSubscription(sub) {
      if (state.mode !== "cloud") return;
      const json = sub.toJSON();
      const payload = {
        user_id: state.user.id,
        endpoint: json.endpoint,
        p256dh: json.keys?.p256dh || "",
        auth: json.keys?.auth || "",
        user_agent: navigator.userAgent.slice(0, 240)
      };
      const { error } = await supabaseClient
        .from("push_subscriptions")
        .upsert(payload, { onConflict: "endpoint" });
      if (error) throw error;
    },

    async deletePushSubscription(endpoint) {
      if (state.mode !== "cloud" || !endpoint) return;
      await supabaseClient
        .from("push_subscriptions")
        .delete()
        .eq("user_id", state.user.id)
        .eq("endpoint", endpoint);
    }
  };

  function readLocalJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function sortEntries(entries) {
    return [...entries].sort((a, b) => {
      if (a.entry_date !== b.entry_date) {
        return a.entry_date.localeCompare(b.entry_date);
      }
      return (MEAL_ORDER[a.meal_type] || 9) - (MEAL_ORDER[b.meal_type] || 9);
    });
  }

  // Auth UI
  function setupAuthUI() {
    if (!hasSupabaseConfig) {
      $("config-notice").classList.remove("hidden");
      $("demo-divider").classList.remove("hidden");
      $("demo-login-btn").classList.remove("hidden");
    }

    const savedEmail = localStorage.getItem(LOCAL_KEYS.LAST_EMAIL);
    if (savedEmail && !$("auth-email").value) {
      $("auth-email").value = savedEmail;
    }
    const rememberBox = $("auth-remember");
    if (rememberBox) {
      rememberBox.checked = localStorage.getItem(LOCAL_KEYS.REMEMBER_ME) !== "false";
    }

    $("tab-login").addEventListener("click", () => setAuthTab("login"));
    $("tab-signup").addEventListener("click", () => setAuthTab("signup"));

    $("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("auth-email").value.trim();
      const password = $("auth-password").value;
      const remember = $("auth-remember") ? $("auth-remember").checked : true;
      const errorBox = $("auth-error");
      errorBox.classList.add("hidden");

      if (!email || !password || password.length < 6) {
        errorBox.textContent = "Inserisci un'email valida e una password di almeno 6 caratteri.";
        errorBox.classList.remove("hidden");
        return;
      }

      localStorage.setItem(LOCAL_KEYS.REMEMBER_ME, String(remember));
      if (remember) {
        localStorage.setItem(LOCAL_KEYS.LAST_EMAIL, email);
      } else {
        localStorage.removeItem(LOCAL_KEYS.LAST_EMAIL);
      }

      if (!hasSupabaseConfig) {
        // Login in demo locale usando l'email inserita
        enterDemoMode(email);
        return;
      }

      const submitBtn = $("auth-submit");
      submitBtn.disabled = true;
      try {
        if (state.authTab === "login") {
          const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
          if (error) throw error;
          if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
            try {
              const cred = new window.PasswordCredential({ id: email, password });
              await navigator.credentials.store(cred);
            } catch {}
          }
          await onAuthenticated(data.user, "cloud");
        } else {
          const { data, error } = await supabaseClient.auth.signUp({ email, password });
          if (error) throw error;
          if (data.session && data.user) {
            await onAuthenticated(data.user, "cloud");
          } else {
            showToast("Account creato! Controlla la tua email per confermare, poi accedi.");
            setAuthTab("login");
          }
        }
      } catch (err) {
        errorBox.textContent = translateAuthError(err.message);
        errorBox.classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
      }
    });

    $("demo-login-btn").addEventListener("click", () => {
      const email = $("auth-email").value.trim() || "demo@locale.it";
      enterDemoMode(email);
    });
  }

  function setAuthTab(tab) {
    state.authTab = tab;
    $("tab-login").classList.toggle("active", tab === "login");
    $("tab-signup").classList.toggle("active", tab === "signup");
    $("tab-login").setAttribute("aria-selected", String(tab === "login"));
    $("tab-signup").setAttribute("aria-selected", String(tab === "signup"));
    $("auth-submit").textContent = tab === "login" ? "Accedi" : "Crea account";
    $("auth-password").setAttribute("autocomplete", tab === "login" ? "current-password" : "new-password");
    $("auth-error").classList.add("hidden");
  }

  function translateAuthError(msg) {
    if (!msg) return "Errore durante l'autenticazione.";
    if (/Invalid login credentials/i.test(msg)) return "Email o password non corretti.";
    if (/User already registered/i.test(msg)) return "Questa email è già registrata. Prova ad accedere.";
    if (/Email not confirmed/i.test(msg)) return "Conferma prima il link ricevuto via email.";
    return msg;
  }

  function enterDemoMode(email) {
    const demoUser = { id: "demo-local", email };
    localStorage.setItem(LOCAL_KEYS.DEMO_USER, JSON.stringify(demoUser));
    onAuthenticated(demoUser, "demo");
  }

  async function onAuthenticated(user, mode) {
    state.user = user;
    state.mode = mode;

    $("auth-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    $("user-email-label").textContent = user.email || "";
    $("mode-badge").classList.toggle("hidden", mode !== "demo");

    await Promise.all([loadDiaryForDate(state.diaryDate), loadSettings()]);
    await initPushState();
    startLocalReminderTicker();
  }

  async function handleLogout() {
    if (state.mode === "cloud" && supabaseClient) {
      await supabaseClient.auth.signOut();
    } else {
      localStorage.removeItem(LOCAL_KEYS.DEMO_USER);
    }
    state.user = null;
    $("app-view").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    showToast("Disconnessione effettuata.");
  }

  // Navigation
  function setupNavigation() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = btn.dataset.tab;
        switchTab(target);
      });
    });

    $("logout-btn").addEventListener("click", handleLogout);
  }

  async function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    $("panel-diary").classList.toggle("hidden", tab !== "diary");
    $("panel-report").classList.toggle("hidden", tab !== "report");
    $("panel-settings").classList.toggle("hidden", tab !== "settings");

    if (tab === "diary") {
      await loadDiaryForDate(state.diaryDate);
    } else if (tab === "report") {
      await loadReportData();
    } else if (tab === "settings") {
      await loadSettings();
      await refreshPushUI();
    }
  }

  // TAB 1: DIARIO
  function setupDiaryUI() {
    $("diary-date-input").addEventListener("change", (e) => {
      if (e.target.value) {
        loadDiaryForDate(e.target.value);
      }
    });
    $("diary-prev-day").addEventListener("click", () => {
      loadDiaryForDate(addDays(state.diaryDate, -1));
    });
    $("diary-next-day").addEventListener("click", () => {
      loadDiaryForDate(addDays(state.diaryDate, 1));
    });
    $("diary-today").addEventListener("click", () => {
      loadDiaryForDate(toISODate(new Date()));
    });
  }

  async function loadDiaryForDate(isoDate) {
    state.diaryDate = isoDate;
    $("diary-date-input").value = isoDate;
    $("diary-date-human").textContent = formatItalianDateFull(isoDate);

    try {
      const entries = await Store.getEntriesInRange(isoDate, isoDate);
      const byMeal = {};
      for (const e of entries) {
        byMeal[e.meal_type] = e;
      }
      state.diaryEntries = byMeal;
      renderMealCards();
    } catch (err) {
      console.error(err);
      showToast("Errore nel caricamento del diario.");
    }
  }

  function renderMealCards() {
    const container = $("meals-container");
    container.innerHTML = "";

    MEALS.forEach((meal) => {
      const entry = state.diaryEntries[meal.key] || {
        food: "",
        symptoms: "",
        mood: "",
        context: ""
      };
      const hasData = Boolean(entry.food || entry.symptoms || entry.mood || entry.context);

      const card = document.createElement("article");
      card.className = "card meal-card";
      card.dataset.meal = meal.key;

      card.innerHTML = `
        <div class="meal-card-header">
          <div class="meal-title-wrap">
            <span class="meal-dot ${meal.dotClass}"></span>
            <h2>${meal.label}</h2>
          </div>
          <span class="badge ${hasData ? "badge-ok" : ""}" data-status-badge="${meal.key}">
            ${hasData ? "Compilato" : "Vuoto"}
          </span>
        </div>

        <div class="field">
          <label for="food-${meal.key}">Cosa hai mangiato</label>
          <textarea id="food-${meal.key}" placeholder="Es. Yogurt greco, avena e caffè...">${escapeHTML(entry.food)}</textarea>
        </div>

        <div class="field">
          <label for="symptoms-${meal.key}">Sintomi</label>
          <input type="text" id="symptoms-${meal.key}" value="${escapeHTML(entry.symptoms)}" placeholder="Es. Gonfiore, acidità, nessuno..." />
          <div class="chips-wrap" data-chips-for="symptoms-${meal.key}">
            ${renderChipsHTML(SYMPTOM_CHIPS, entry.symptoms)}
          </div>
        </div>

        <div class="field">
          <label for="mood-${meal.key}">Umore</label>
          <input type="text" id="mood-${meal.key}" value="${escapeHTML(entry.mood)}" placeholder="Es. Sereno, stanco, stressato..." />
          <div class="chips-wrap" data-chips-for="mood-${meal.key}">
            ${renderChipsHTML(MOOD_CHIPS, entry.mood)}
          </div>
        </div>

        <div class="field">
          <label for="context-${meal.key}">Contesto</label>
          <input type="text" id="context-${meal.key}" value="${escapeHTML(entry.context)}" placeholder="Es. A casa con calma, al lavoro di fretta..." />
          <div class="chips-wrap" data-chips-for="context-${meal.key}">
            ${renderChipsHTML(CONTEXT_CHIPS, entry.context)}
          </div>
        </div>

        <div class="meal-card-footer">
          <span class="save-state" data-save-state="${meal.key}"></span>
          <div style="display:flex; gap:0.45rem;">
            <button type="button" class="btn btn-ghost btn-sm" data-clear-meal="${meal.key}">Svuota</button>
            <button type="button" class="btn btn-primary btn-sm" data-save-meal="${meal.key}">Salva</button>
          </div>
        </div>
      `;

      container.appendChild(card);

      // Chip toggle handlers
      card.querySelectorAll(".chips-wrap").forEach((wrap) => {
        const inputId = wrap.dataset.chipsFor;
        const inputEl = $(inputId);
        wrap.addEventListener("click", (e) => {
          const chip = e.target.closest(".chip");
          if (!chip) return;
          toggleChipValue(inputEl, chip.dataset.value);
          syncChipSelection(wrap, inputEl.value);
          markDirty(meal.key);
        });
        inputEl.addEventListener("input", () => {
          syncChipSelection(wrap, inputEl.value);
          markDirty(meal.key);
        });
      });

      $(`food-${meal.key}`).addEventListener("input", () => markDirty(meal.key));

      card.querySelector(`[data-save-meal="${meal.key}"]`).addEventListener("click", () => {
        saveMealFromCard(meal.key);
      });

      card.querySelector(`[data-clear-meal="${meal.key}"]`).addEventListener("click", () => {
        $(`food-${meal.key}`).value = "";
        $(`symptoms-${meal.key}`).value = "";
        $(`mood-${meal.key}`).value = "";
        $(`context-${meal.key}`).value = "";
        card.querySelectorAll(".chips-wrap").forEach((w) => syncChipSelection(w, ""));
        saveMealFromCard(meal.key);
      });
    });
  }

  function renderChipsHTML(list, currentVal) {
    const activeTokens = splitTokens(currentVal);
    return list
      .map((item) => {
        const selected = activeTokens.some((t) => t.toLowerCase() === item.toLowerCase());
        return `<button type="button" class="chip ${selected ? "selected" : ""}" data-value="${escapeHTML(item)}">${escapeHTML(item)}</button>`;
      })
      .join("");
  }

  function splitTokens(val) {
    return String(val || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function toggleChipValue(inputEl, value) {
    const tokens = splitTokens(inputEl.value);
    const idx = tokens.findIndex((t) => t.toLowerCase() === value.toLowerCase());
    if (idx >= 0) {
      tokens.splice(idx, 1);
    } else {
      tokens.push(value);
    }
    inputEl.value = tokens.join(", ");
  }

  function syncChipSelection(wrap, value) {
    const tokens = splitTokens(value).map((t) => t.toLowerCase());
    wrap.querySelectorAll(".chip").forEach((chip) => {
      chip.classList.toggle("selected", tokens.includes(chip.dataset.value.toLowerCase()));
    });
  }

  function markDirty(mealKey) {
    const el = document.querySelector(`[data-save-state="${mealKey}"]`);
    if (el) el.textContent = "Modifiche non salvate";
  }

  async function saveMealFromCard(mealKey) {
    const btn = document.querySelector(`[data-save-meal="${mealKey}"]`);
    const stateEl = document.querySelector(`[data-save-state="${mealKey}"]`);
    const badgeEl = document.querySelector(`[data-status-badge="${mealKey}"]`);

    const entry = {
      entry_date: state.diaryDate,
      meal_type: mealKey,
      food: $(`food-${mealKey}`).value,
      symptoms: $(`symptoms-${mealKey}`).value,
      mood: $(`mood-${mealKey}`).value,
      context: $(`context-${mealKey}`).value
    };

    btn.disabled = true;
    try {
      const saved = await Store.saveMealEntry(entry);
      if (saved) {
        state.diaryEntries[mealKey] = saved;
        badgeEl.textContent = "Compilato";
        badgeEl.className = "badge badge-ok";
        stateEl.textContent = "Salvato";
        showToast(`${capitalize(mealKey)} salvata.`);
      } else {
        delete state.diaryEntries[mealKey];
        badgeEl.textContent = "Vuoto";
        badgeEl.className = "badge";
        stateEl.textContent = "Svuotato";
        showToast(`${capitalize(mealKey)} rimossa.`);
      }
    } catch (err) {
      console.error(err);
      showToast("Errore durante il salvataggio.");
    } finally {
      btn.disabled = false;
    }
  }

  function capitalize(str) {
    return str ? str.charAt(0).toUpperCase() + str.slice(1) : "";
  }

  // TAB 2: REPORT, TABELLA & PDF
  function setupReportUI() {
    document.querySelectorAll("[data-period]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reportPeriod = btn.dataset.period;
        document.querySelectorAll("[data-period]").forEach((b) =>
          b.classList.toggle("active", b.dataset.period === state.reportPeriod)
        );
        loadReportData();
      });
    });

    document.querySelectorAll("[data-viewmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reportViewMode = btn.dataset.viewmode;
        document.querySelectorAll("[data-viewmode]").forEach((b) =>
          b.classList.toggle("active", b.dataset.viewmode === state.reportViewMode)
        );
        renderReport();
      });
    });

    $("report-prev").addEventListener("click", () => shiftReportPeriod(-1));
    $("report-next").addEventListener("click", () => shiftReportPeriod(1));
    $("report-today").addEventListener("click", () => {
      state.reportAnchorDate = toISODate(new Date());
      loadReportData();
    });

    $("filter-meal").addEventListener("change", (e) => {
      state.filterMeal = e.target.value;
      renderReport();
    });

    $("filter-search").addEventListener("input", (e) => {
      state.filterSearch = e.target.value.trim().toLowerCase();
      renderReport();
    });

    $("export-pdf-btn").addEventListener("click", exportCurrentViewToPDF);
    $("print-btn").addEventListener("click", () => {
      updatePrintHeader();
      window.print();
    });
  }

  function shiftReportPeriod(direction) {
    if (state.reportPeriod === "daily") {
      state.reportAnchorDate = addDays(state.reportAnchorDate, direction);
    } else if (state.reportPeriod === "weekly") {
      state.reportAnchorDate = addDays(state.reportAnchorDate, direction * 7);
    } else {
      state.reportAnchorDate = addMonths(state.reportAnchorDate, direction);
    }
    loadReportData();
  }

  async function loadReportData() {
    const range = getPeriodRange(state.reportPeriod, state.reportAnchorDate);
    $("report-range-label").textContent = range.label;

    try {
      state.reportEntries = await Store.getEntriesInRange(range.start, range.end);
      renderReport();
    } catch (err) {
      console.error(err);
      showToast("Errore nel caricamento dello storico.");
    }
  }

  function getFilteredReportEntries() {
    return state.reportEntries.filter((e) => {
      if (state.filterMeal !== "all" && e.meal_type !== state.filterMeal) {
        return false;
      }
      if (state.filterSearch) {
        const hay = `${e.food} ${e.symptoms} ${e.mood} ${e.context} ${e.meal_type} ${e.entry_date}`.toLowerCase();
        if (!hay.includes(state.filterSearch)) return false;
      }
      return true;
    });
  }

  function renderReport() {
    const rows = getFilteredReportEntries();
    state.filteredReportEntries = rows;

    // Summary stats
    const uniqueDays = new Set(rows.map((r) => r.entry_date)).size;
    const withSymptoms = rows.filter(
      (r) => r.symptoms && !/^nessun sintomo$/i.test(r.symptoms.trim())
    ).length;

    $("report-summary").innerHTML = `
      <div class="stat-card">
        <div class="stat-value">${uniqueDays}</div>
        <div class="stat-label">Giorni con annotazioni</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${rows.length}</div>
        <div class="stat-label">Pasti registrati</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${withSymptoms}</div>
        <div class="stat-label">Pasti con sintomi annotati</div>
      </div>
    `;

    updatePrintHeader();

    const container = $("report-content");
    if (rows.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <p><strong>Nessuna annotazione trovata</strong> per il periodo o i filtri selezionati.</p>
        </div>
      `;
      return;
    }

    if (state.reportViewMode === "table") {
      renderReportTable(container, rows);
    } else {
      renderReportCards(container, rows);
    }
  }

  function renderReportTable(container, rows) {
    const bodyHTML = rows
      .map((r) => {
        const mealMeta = MEALS.find((m) => m.key === r.meal_type) || MEALS[0];
        return `
          <tr data-jump-date="${r.entry_date}" title="Clicca per aprire questa data nel diario" style="cursor:pointer;">
            <td class="cell-date">${escapeHTML(formatItalianDateShort(r.entry_date))}</td>
            <td><span class="badge ${mealMeta.badgeClass}">${mealMeta.label}</span></td>
            <td>${r.food ? escapeHTML(r.food) : '<span class="cell-empty">—</span>'}</td>
            <td>${r.symptoms ? escapeHTML(r.symptoms) : '<span class="cell-empty">—</span>'}</td>
            <td>${r.mood ? escapeHTML(r.mood) : '<span class="cell-empty">—</span>'}</td>
            <td>${r.context ? escapeHTML(r.context) : '<span class="cell-empty">—</span>'}</td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="table-scroll">
        <table class="diary-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Pasto</th>
              <th>Cosa ho mangiato</th>
              <th>Sintomi</th>
              <th>Umore</th>
              <th>Contesto</th>
            </tr>
          </thead>
          <tbody>${bodyHTML}</tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("tr[data-jump-date]").forEach((tr) => {
      tr.addEventListener("click", () => {
        state.diaryDate = tr.dataset.jumpDate;
        switchTab("diary");
      });
    });
  }

  function renderReportCards(container, rows) {
    const grouped = new Map();
    for (const r of rows) {
      if (!grouped.has(r.entry_date)) grouped.set(r.entry_date, []);
      grouped.get(r.entry_date).push(r);
    }

    const html = Array.from(grouped.entries())
      .map(([date, dayRows]) => {
        const cards = dayRows
          .map((r) => {
            const mealMeta = MEALS.find((m) => m.key === r.meal_type) || MEALS[0];
            return `
              <div class="mini-meal">
                <div><span class="badge ${mealMeta.badgeClass}">${mealMeta.label}</span></div>
                ${r.food ? `<div class="mini-row"><strong>Cosa ho mangiato</strong>${escapeHTML(r.food)}</div>` : ""}
                ${r.symptoms ? `<div class="mini-row"><strong>Sintomi</strong>${escapeHTML(r.symptoms)}</div>` : ""}
                ${r.mood ? `<div class="mini-row"><strong>Umore</strong>${escapeHTML(r.mood)}</div>` : ""}
                ${r.context ? `<div class="mini-row"><strong>Contesto</strong>${escapeHTML(r.context)}</div>` : ""}
              </div>
            `;
          })
          .join("");

        return `
          <div class="day-group">
            <div class="day-group-header">${escapeHTML(formatItalianDateFull(date))}</div>
            <div class="day-group-body">${cards}</div>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `<div class="report-cards">${html}</div>`;
  }

  function periodLabelItalian(p) {
    if (p === "daily") return "Giornaliero";
    if (p === "weekly") return "Settimanale";
    return "Mensile";
  }

  function updatePrintHeader() {
    const range = getPeriodRange(state.reportPeriod, state.reportAnchorDate);
    const filterInfo = [];
    if (state.filterMeal !== "all") filterInfo.push(`Pasto: ${capitalize(state.filterMeal)}`);
    if (state.filterSearch) filterInfo.push(`Ricerca: "${state.filterSearch}"`);
    const suffix = filterInfo.length ? ` | ${filterInfo.join(" · ")}` : "";
    $("print-meta").textContent = `Report ${periodLabelItalian(state.reportPeriod)} — ${range.label}${suffix}`;
  }

  function exportCurrentViewToPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast("Libreria PDF non disponibile offline: uso la stampa del browser.");
      updatePrintHeader();
      window.print();
      return;
    }

    const rows = state.filteredReportEntries;
    const range = getPeriodRange(state.reportPeriod, state.reportAnchorDate);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

    // Header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(47, 111, 94);
    doc.text("Diario Alimentare", 14, 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(80, 92, 86);

    const periodText = `Vista: ${periodLabelItalian(state.reportPeriod)} (${range.label})`;
    const filters = [];
    if (state.filterMeal !== "all") filters.push(`Pasto: ${capitalize(state.filterMeal)}`);
    if (state.filterSearch) filters.push(`Filtro: "${state.filterSearch}"`);
    const metaLine = [
      periodText,
      state.user?.email ? `Utente: ${state.user.email}` : "",
      ...filters
    ]
      .filter(Boolean)
      .join("   |   ");

    doc.text(metaLine, 14, 23);

    const exportedAt = new Intl.DateTimeFormat("it-IT", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date());
    doc.setFontSize(8.5);
    doc.text(`Esportato il ${exportedAt}`, 283, 16, { align: "right" });

    if (rows.length === 0) {
      doc.setFontSize(11);
      doc.setTextColor(60, 60, 60);
      doc.text("Nessuna annotazione registrata per il periodo selezionato.", 14, 38);
    } else {
      const tableBody = rows.map((r) => [
        formatItalianDateShort(r.entry_date),
        capitalize(r.meal_type),
        r.food || "—",
        r.symptoms || "—",
        r.mood || "—",
        r.context || "—"
      ]);

      doc.autoTable({
        startY: 29,
        head: [["Data", "Pasto", "Cosa ho mangiato", "Sintomi", "Umore", "Contesto"]],
        body: tableBody,
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 9,
          cellPadding: 3,
          valign: "top",
          textColor: [28, 38, 33],
          lineColor: [220, 226, 220],
          lineWidth: 0.2
        },
        headStyles: {
          fillColor: [47, 111, 94],
          textColor: [255, 255, 255],
          fontStyle: "bold"
        },
        alternateRowStyles: {
          fillColor: [247, 250, 247]
        },
        columnStyles: {
          0: { cellWidth: 28 },
          1: { cellWidth: 24 },
          2: { cellWidth: 74 },
          3: { cellWidth: 50 },
          4: { cellWidth: 38 },
          5: { cellWidth: 55 }
        },
        didDrawPage: (data) => {
          const pageCount = doc.internal.getNumberOfPages();
          doc.setFontSize(8.5);
          doc.setTextColor(120, 128, 124);
          doc.text(
            `Pagina ${data.pageNumber} di ${pageCount}`,
            283,
            202,
            { align: "right" }
          );
        }
      });
    }

    const fileName = `diario-alimentare-${state.reportPeriod}-${range.start}.pdf`;
    doc.save(fileName);
    showToast(`PDF esportato: ${fileName}`);
  }

  // TAB 3: IMPOSTAZIONI & NOTIFICHE PUSH
  function setupSettingsUI() {
    $("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Rome";
      const updated = {
        colazione_enabled: $("notif-colazione-enabled").checked,
        colazione_time: $("notif-colazione-time").value || "08:00",
        pranzo_enabled: $("notif-pranzo-enabled").checked,
        pranzo_time: $("notif-pranzo-time").value || "14:00",
        cena_enabled: $("notif-cena-enabled").checked,
        cena_time: $("notif-cena-time").value || "23:00",
        timezone: tz
      };
      try {
        await Store.saveSettings(updated);
        state.settings = updated;
        showToast("Orari delle notifiche salvati!");
      } catch (err) {
        console.error(err);
        showToast("Errore nel salvataggio degli orari.");
      }
    });

    $("push-toggle-btn").addEventListener("click", handlePushToggle);
    $("push-test-btn").addEventListener("click", sendTestNotification);
  }

  async function loadSettings() {
    try {
      const s = await Store.getSettings();
      state.settings = s;
      $("notif-colazione-enabled").checked = s.colazione_enabled;
      $("notif-colazione-time").value = s.colazione_time;
      $("notif-pranzo-enabled").checked = s.pranzo_enabled;
      $("notif-pranzo-time").value = s.pranzo_time;
      $("notif-cena-enabled").checked = s.cena_enabled;
      $("notif-cena-time").value = s.cena_time;
      $("timezone-label").textContent = s.timezone;
    } catch (err) {
      console.error(err);
    }
  }

  async function initPushState() {
    if ("serviceWorker" in navigator) {
      try {
        state.swRegistration = await navigator.serviceWorker.register("./sw.js");
        if (state.swRegistration.pushManager) {
          state.pushSubscription = await state.swRegistration.pushManager.getSubscription();
        }
      } catch (err) {
        console.warn("Service worker non registrato:", err);
      }
    }
    await refreshPushUI();
  }

  async function refreshPushUI() {
    const pill = $("push-status-pill");
    const toggleBtn = $("push-toggle-btn");

    if (!("Notification" in window)) {
      pill.textContent = "Non supportate dal browser";
      pill.className = "badge badge-warn";
      toggleBtn.disabled = true;
      return;
    }

    if (Notification.permission === "denied") {
      pill.textContent = "Permesso bloccato nel browser";
      pill.className = "badge badge-warn";
      toggleBtn.textContent = "Sblocca dalle impostazioni browser";
      toggleBtn.disabled = true;
      return;
    }

    toggleBtn.disabled = false;

    if (state.pushSubscription) {
      pill.textContent = "Notifiche Push attive (anche a browser chiuso)";
      pill.className = "badge badge-ok";
      toggleBtn.textContent = "Disattiva su questo dispositivo";
    } else if (Notification.permission === "granted" && (!hasSupabaseConfig || !config.VAPID_PUBLIC_KEY)) {
      pill.textContent = "Attive a browser aperto (manca chiave VAPID)";
      pill.className = "badge badge-warn";
      toggleBtn.textContent = "Riconfigura notifiche";
    } else {
      pill.textContent = "Non attive su questo dispositivo";
      pill.className = "badge";
      toggleBtn.textContent = "Attiva notifiche su questo dispositivo";
    }
  }

  async function handlePushToggle() {
    if (!("Notification" in window)) {
      showToast("Questo browser non supporta le notifiche.");
      return;
    }

    if (state.pushSubscription) {
      try {
        const endpoint = state.pushSubscription.endpoint;
        await state.pushSubscription.unsubscribe();
        await Store.deletePushSubscription(endpoint);
        state.pushSubscription = null;
        await refreshPushUI();
        showToast("Notifiche push disattivate su questo dispositivo.");
      } catch (err) {
        console.error(err);
        showToast("Errore nella disattivazione.");
      }
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      await refreshPushUI();
      showToast("Permesso notifiche non concesso.");
      return;
    }

    if (state.swRegistration && state.swRegistration.pushManager && config.VAPID_PUBLIC_KEY && state.mode === "cloud") {
      try {
        const sub = await state.swRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.VAPID_PUBLIC_KEY)
        });
        await Store.savePushSubscription(sub);
        await Store.saveSettings(state.settings);
        state.pushSubscription = sub;
        showToast("Notifiche Push attivate! Le riceverai anche a browser chiuso.");
      } catch (err) {
        console.error(err);
        showToast("Errore attivazione Web Push: verifica VAPID_PUBLIC_KEY in config.js.");
      }
    } else {
      showToast("Permesso concesso! Per riceverle a browser chiuso configura Supabase + VAPID.");
    }

    await refreshPushUI();
  }

  async function sendTestNotification() {
    if (!("Notification" in window)) {
      showToast("Notifiche non supportate.");
      return;
    }

    let permission = Notification.permission;
    if (permission === "default") {
      permission = await Notification.requestPermission();
    }
    if (permission !== "granted") {
      showToast("Concedi il permesso alle notifiche per inviare la prova.");
      return;
    }

    const title = "Diario Alimentare — Prova";
    const options = {
      body: "Perfetto! Le notifiche promemoria funzionano correttamente.",
      icon: "./icon.svg",
      badge: "./icon.svg"
    };

    if (state.swRegistration && state.swRegistration.showNotification) {
      await state.swRegistration.showNotification(title, options);
    } else {
      new Notification(title, options);
    }
  }

  // Fallback locale quando l'app è aperta (utile in Demo o se VAPID non è configurato)
  let reminderTimer = null;
  function startLocalReminderTicker() {
    if (reminderTimer) clearInterval(reminderTimer);
    reminderTimer = setInterval(checkLocalReminders, 30000);
  }

  function checkLocalReminders() {
    if (!state.user || !("Notification" in window) || Notification.permission !== "granted") return;
    // Se pushSubscription è attiva in cloud, evita doppie notifiche con il backend
    if (state.pushSubscription && state.mode === "cloud") return;

    const now = new Date();
    const today = toISODate(now);
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const fired = readLocalJSON(LOCAL_KEYS.LOCAL_FIRED, {});

    MEALS.forEach((m) => {
      const enabled = state.settings[`${m.key}_enabled`];
      const targetTime = state.settings[`${m.key}_time`];
      const fireKey = `${today}-${m.key}-${targetTime}`;
      if (enabled && targetTime === hhmm && !fired[fireKey]) {
        fired[fireKey] = true;
        localStorage.setItem(LOCAL_KEYS.LOCAL_FIRED, JSON.stringify(fired));
        const title = `Promemoria ${m.label}`;
        const options = {
          body: `Ricordati di segnare cosa hai mangiato a ${m.label.toLowerCase()}, sintomi, umore e contesto.`,
          icon: "./icon.svg"
        };
        if (state.swRegistration && state.swRegistration.showNotification) {
          state.swRegistration.showNotification(title, options);
        } else {
          new Notification(title, options);
        }
      }
    });
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  // Bootstrap
  async function init() {
    setupAuthUI();
    setupNavigation();
    setupDiaryUI();
    setupReportUI();
    setupSettingsUI();

    if (hasSupabaseConfig) {
      const { data } = await supabaseClient.auth.getSession();
      if (data && data.session && data.session.user) {
        await onAuthenticated(data.session.user, "cloud");
      }
      supabaseClient.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") {
          state.user = null;
          $("app-view").classList.add("hidden");
          $("auth-view").classList.remove("hidden");
        }
      });
    } else {
      const savedDemo = readLocalJSON(LOCAL_KEYS.DEMO_USER, null);
      if (savedDemo) {
        await onAuthenticated(savedDemo, "demo");
      }
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
