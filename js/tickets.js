// ============================================================
// ⚡ LIGHT TICKETS — CONSOLE RECORDER + SUPPORT WIDGET (ADMIN LMS)
// ============================================================

const LightTickets = (() => {
  // 👇 Campaign / App identifier for Light Ticket Hub
  const TICKET_ORIGIN = "Admin LMS";

  const MAX_LOG_ENTRIES = 100;
  const MAX_DEBUG_CHARS = 24000; // Safely under SharePoint multi-line text limits
  const logBuffer = [];
  let isMounted = false;
  let selectedCategory = "Bug";

  // ----------------------------------------------------------
  // 1. ROLLING CONSOLE & RUNTIME ERROR CAPTURE
  // ----------------------------------------------------------
  function safeSerialize(arg) {
    if (arg instanceof Error) {
      return `${arg.name}: ${arg.message}${arg.stack ? "\n" + arg.stack : ""}`;
    }
    if (typeof arg === "string") return arg;
    if (arg === null || arg === undefined) return String(arg);
    if (typeof arg !== "object") return String(arg);

    try {
      const seen = new WeakSet();
      const json = JSON.stringify(arg, (key, val) => {
        if (/token|auth|secret|password/i.test(key)) return "[REDACTED]";
        if (typeof val === "object" && val !== null) {
          if (seen.has(val)) return "[Circular]";
          seen.add(val);
        }
        return val;
      });
      return json && json.length > 400
        ? json.slice(0, 400) + "...[truncated]"
        : json;
    } catch {
      return Object.prototype.toString.call(arg);
    }
  }

  function pushLog(level, args) {
    const time = new Date().toLocaleTimeString("en-US", { hour12: false });
    const message = Array.from(args).map(safeSerialize).join(" ");
    logBuffer.push(`[${time}] [${level.toUpperCase()}] ${message}`);
    if (logBuffer.length > MAX_LOG_ENTRIES) {
      logBuffer.shift();
    }
  }

  // Install console hooks immediately on script load
  ["log", "info", "warn", "error"].forEach((level) => {
    if (typeof console[level] !== "function") return;
    const original = console[level].bind(console);
    console[level] = (...args) => {
      pushLog(level, args);
      original(...args);
    };
  });

  window.addEventListener("error", (event) => {
    pushLog("uncaught", [
      `${event.message} (${event.filename || "inline"}:${event.lineno}:${event.colno})`,
    ]);
  });

  window.addEventListener("unhandledrejection", (event) => {
    pushLog("promise_reject", [event.reason]);
  });

  // ----------------------------------------------------------
  // 2. TICKET ID GENERATOR & ADMIN LMS DEBUG SNAPSHOT BUILDER
  // ----------------------------------------------------------
  function safeGet(fn, fallback = "N/A") {
    try {
      const val = fn();
      return val === undefined ? fallback : val;
    } catch {
      return fallback;
    }
  }

  function generateTicketId() {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `LT-${yy}${mm}${dd}-${rand}`;
  }

  function getActiveViewName() {
    const stateView = safeGet(
      () => (typeof State !== "undefined" && State?.currentView) || null,
      null,
    );
    const activeNav = document.querySelector(".nav-item.active");
    const titleEl = document.querySelector(
      "#main-content .view-title, .main-content .view-title",
    );
    const domView =
      (activeNav && activeNav.textContent.trim().replace(/\s+/g, " ")) ||
      (titleEl && titleEl.textContent.trim()) ||
      window.location.hash ||
      null;

    let label =
      domView && stateView && domView.toLowerCase() !== stateView.toLowerCase()
        ? `${domView} (${stateView})`
        : domView || stateView || "Unknown";

    // Append active sub-tab / mode context for Admin LMS views
    const extras = [];
    if (stateView === "myleads") {
      const mlTab = safeGet(() => window._currentMyLeadsTab || null, null);
      if (mlTab) extras.push(`tab:${mlTab}`);
      if (safeGet(() => window._adminAgentViewMode === true, false)) {
        extras.push("Agent Preview");
      }
    } else if (stateView === "triage") {
      const trTab = safeGet(() => window._currentTriageTab || null, null);
      if (trTab) extras.push(`tab:${trTab}`);
    } else if (stateView === "automation") {
      const wave = safeGet(
        () =>
          (typeof Automation !== "undefined" && Automation?.currentWave) ||
          null,
        null,
      );
      if (wave) extras.push(`wave:${wave}`);
    }

    if (extras.length > 0) {
      label += ` [${extras.join(" · ")}]`;
    }

    return label;
  }

  function getUserRole(user) {
    if (typeof isAdmin === "function" && safeGet(() => isAdmin(), false)) {
      return safeGet(() => window._adminAgentViewMode === true, false)
        ? "Admin (Agent View Preview)"
        : "Admin";
    }
    if (
      typeof isContractorUser === "function" &&
      safeGet(() => isContractorUser(), false)
    ) {
      return "Contractor";
    }
    const stateRole = safeGet(
      () => (typeof State !== "undefined" && State?.role) || null,
      null,
    );
    if (stateRole) {
      return stateRole.charAt(0).toUpperCase() + stateRole.slice(1);
    }
    return user?.role || "Agent";
  }

  function buildDebugOutput() {
    const user = safeGet(
      () => (typeof State !== "undefined" && State?.currentUser) || {},
      {},
    );

    const activeFilters = safeGet(() => {
      if (typeof State === "undefined" || !State?.filters) return null;
      return {
        search: State.filters.search || "",
        status: State.filters.status || "all",
        assignedTo: State.filters.assignedTo || "all",
        batch: State.filters.batch || "all",
        type: State.filters.type || "all",
        state: State.filters.state || "all",
        sort: State.filters.sort || "newest",
      };
    }, null);

    const snapshot = {
      capturedAt: new Date().toISOString(),
      localTime: new Date().toLocaleString(),
      timeZone: safeGet(
        () => Intl.DateTimeFormat().resolvedOptions().timeZone,
        "Unknown",
      ),
      origin: TICKET_ORIGIN,
      appVersion: safeGet(
        () =>
          (typeof Config !== "undefined" && Config?.rules?.appVersion) || "N/A",
        "N/A",
      ),
      url: window.location.href,
      activeView: getActiveViewName(),
      user: {
        name: user?.name || "Unknown",
        email: user?.email || "Unknown",
        role: getUserRole(user),
        isContractor: safeGet(
          () =>
            typeof isContractorUser === "function" ? isContractorUser() : false,
          false,
        ),
        isSuspended: safeGet(
          () => Boolean(typeof State !== "undefined" && State?.isSuspended),
          false,
        ),
        suspensionUntil: safeGet(
          () =>
            typeof State !== "undefined" && State?.suspensionUntil
              ? new Date(State.suspensionUntil).toISOString()
              : null,
          null,
        ),
      },
      appState: {
        currentView: safeGet(
          () => (typeof State !== "undefined" && State?.currentView) || "N/A",
          "N/A",
        ),
        myLeadsTab: safeGet(() => window._currentMyLeadsTab || "None", "None"),
        adminAgentViewMode: safeGet(
          () => Boolean(window._adminAgentViewMode),
          false,
        ),
        triageTab: safeGet(() => window._currentTriageTab || "None", "None"),
        editingLeadId: safeGet(
          () => (typeof State !== "undefined" && State?.editingLeadId) || null,
          null,
        ),
        loading: safeGet(
          () => Boolean(typeof State !== "undefined" && State?.loading),
          false,
        ),
        leadsInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.leads)
              ? State.leads.length
              : "N/A",
          "N/A",
        ),
        otherLeadsInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.otherLeads)
              ? State.otherLeads.length
              : "N/A",
          "N/A",
        ),
        smsHistoryInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.smsHistory)
              ? State.smsHistory.length
              : "N/A",
          "N/A",
        ),
        activityLogsInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.activityLog)
              ? State.activityLog.length
              : "N/A",
          "N/A",
        ),
        contractorsInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.contractors)
              ? State.contractors.length
              : "N/A",
          "N/A",
        ),
        todaySalesInRAM: safeGet(
          () =>
            typeof State !== "undefined" && Array.isArray(State?.todaySales)
              ? State.todaySales.length
              : "N/A",
          "N/A",
        ),
        selectedLeadsCount: safeGet(
          () =>
            typeof State !== "undefined" && State?.selectedLeads instanceof Set
              ? State.selectedLeads.size
              : 0,
          0,
        ),
        automation: {
          currentWave: safeGet(
            () =>
              (typeof Automation !== "undefined" && Automation?.currentWave) ||
              "N/A",
            "N/A",
          ),
          isBlastRunning: safeGet(
            () =>
              Boolean(
                typeof Automation !== "undefined" && Automation?.isBlastRunning,
              ),
            false,
          ),
        },
        activeFilters,
        syncWatermarks: {
          leads: safeGet(
            () =>
              localStorage.getItem("RaimakAdminLeadsLastSyncDate") || "None",
            "None",
          ),
          activity: safeGet(
            () =>
              localStorage.getItem("RaimakAdminActivityLastSyncDate") ||
              (typeof State !== "undefined" && State?.lastSyncDate) ||
              "None",
            "None",
          ),
          sms: safeGet(
            () =>
              localStorage.getItem("RaimakAdminSMSLastSyncDate") ||
              (typeof State !== "undefined" && State?.lastSmsSyncDate) ||
              "None",
            "None",
          ),
          otherLeads: safeGet(
            () =>
              localStorage.getItem("RaimakAdminOtherLeadsLastSyncDate") ||
              (typeof State !== "undefined" && State?.lastOtherLeadsSyncDate) ||
              "None",
            "None",
          ),
        },
        perfMode: safeGet(
          () => Boolean(document.body?.classList?.contains("perf-mode")),
          false,
        ),
        online: safeGet(() => navigator.onLine, true),
      },
      environment: {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
        userAgent: navigator.userAgent || "Unknown",
      },
    };

    const headerBlock =
      "=== SYSTEM SNAPSHOT ===\n" +
      JSON.stringify(snapshot, null, 2) +
      `\n\n=== CONSOLE OUTPUT (last ${logBuffer.length} entries) ===\n`;

    const logsBlock =
      logBuffer.length > 0
        ? logBuffer.join("\n")
        : "(No console messages captured)";

    const combined = headerBlock + logsBlock;
    if (combined.length <= MAX_DEBUG_CHARS) return combined;

    const available = Math.max(0, MAX_DEBUG_CHARS - headerBlock.length - 40);
    return (
      headerBlock + "...[older logs trimmed]\n" + logsBlock.slice(-available)
    );
  }

  // ----------------------------------------------------------
  // 3. WIDGET MOUNTING & UI LOGIC
  // ----------------------------------------------------------
  function init() {
    if (isMounted || document.getElementById("lt-root")) return;

    const tmpl = document.getElementById("tmpl-light-tickets");
    if (!tmpl) {
      console.warn("LightTickets: #tmpl-light-tickets not found in DOM.");
      return;
    }

    document.body.appendChild(tmpl.content.cloneNode(true));
    isMounted = true;

    const root = document.getElementById("lt-root");
    const fab = document.getElementById("lt-fab");
    const panel = document.getElementById("lt-panel");
    const closeBtn = document.getElementById("lt-close-btn");
    const form = document.getElementById("lt-form");
    const successBox = document.getElementById("lt-success");
    const bodyInput = document.getElementById("lt-body-input");
    const charCount = document.getElementById("lt-char-count");
    const agentPreview = document.getElementById("lt-agent-preview");
    const originTag = document.getElementById("lt-origin-tag");
    const debugPreview = document.getElementById("lt-debug-preview");
    const logCount = document.getElementById("lt-log-count");
    const submitBtn = document.getElementById("lt-submit-btn");
    const createdIdEl = document.getElementById("lt-created-id");
    const newBtn = document.getElementById("lt-new-btn");
    const doneBtn = document.getElementById("lt-done-btn");
    const pills = root.querySelectorAll(".lt-pill");

    originTag.textContent = `// ${TICKET_ORIGIN.toUpperCase()} SUPPORT`;

    function refreshLiveMeta() {
      const email = safeGet(
        () =>
          (typeof State !== "undefined" &&
            (State?.currentUser?.email || State?.currentUser?.name)) ||
          "Not signed in",
        "Not signed in",
      );
      agentPreview.textContent = `Agent: ${email}`;
      logCount.textContent = `${logBuffer.length} log${logBuffer.length === 1 ? "" : "s"}`;
      debugPreview.textContent = buildDebugOutput();
    }

    function setOpen(open) {
      root.classList.toggle("is-open", open);
      fab.setAttribute("aria-expanded", String(open));
      panel.setAttribute("aria-hidden", String(!open));

      if (open) {
        refreshLiveMeta();
        if (form.style.display !== "none") {
          setTimeout(() => bodyInput.focus(), 120);
        }
      }
    }

    function resetForm() {
      form.reset();
      charCount.textContent = "0 / 4000";
      selectedCategory = "Bug";
      pills.forEach((p) =>
        p.classList.toggle("active", p.dataset.type === "Bug"),
      );
      successBox.style.display = "none";
      form.style.display = "flex";
      refreshLiveMeta();
    }

    fab.addEventListener("click", () => {
      setOpen(!root.classList.contains("is-open"));
    });

    closeBtn.addEventListener("click", () => setOpen(false));
    doneBtn.addEventListener("click", () => {
      setOpen(false);
      setTimeout(resetForm, 250);
    });
    newBtn.addEventListener("click", () => {
      resetForm();
      bodyInput.focus();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && root.classList.contains("is-open")) {
        setOpen(false);
      }
    });

    pills.forEach((pill) => {
      pill.addEventListener("click", () => {
        selectedCategory = pill.dataset.type;
        pills.forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
      });
    });

    bodyInput.addEventListener("input", () => {
      charCount.textContent = `${bodyInput.value.length} / 4000`;
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      const rawText = bodyInput.value.trim();
      if (!rawText) {
        bodyInput.focus();
        return;
      }

      const agentEmail = safeGet(
        () =>
          (typeof State !== "undefined" &&
            (State?.currentUser?.email || State?.currentUser?.name)) ||
          "unknown@raimak.com",
        "unknown@raimak.com",
      );

      const ticketId = generateTicketId();
      const debugDump = buildDebugOutput();

      const payload = {
        Title: ticketId,
        Agent: agentEmail,
        Body: `[${selectedCategory}] ${rawText}`,
        Status: "Unresolved",
        Origin: TICKET_ORIGIN,
        DebugOutput: debugDump,
      };

      submitBtn.disabled = true;
      submitBtn.textContent = "Sending...";

      try {
        await Graph.createSupportTicket(payload);

        createdIdEl.textContent = ticketId;
        form.style.display = "none";
        successBox.style.display = "block";

        if (typeof UI !== "undefined" && UI.showToast) {
          UI.showToast(`Ticket ${ticketId} submitted!`, "success");
        }
      } catch (err) {
        console.error("LightTickets submission failed:", err);
        if (typeof UI !== "undefined" && UI.showToast) {
          UI.showToast(
            "Failed to submit ticket: " + (err?.message || "Unknown error"),
            "error",
          );
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Ticket";
      }
    });
  }

  return { init, buildDebugOutput, getLogs: () => [...logBuffer] };
})();
