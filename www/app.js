/* TissueBOX Mobile — Clean Native-Feeling Android App */
(() => {
  "use strict";

  const SUPABASE_URL = "https://yaujdcrmczlubdzglmzg.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Ecx45d3ZilDXdDCyg4IBEA_1wuT8FDJ";
  const SESSION_KEY = "tissuebox_mobile_session_v1";
  const SCOPE_KEY = "tissuebox_mobile_scope_v1";
  const ONBOARDING_KEY = "tissuebox_onboarding_done_v1";

  const state = {
    session: loadSession(),
    scope: localStorage.getItem(SCOPE_KEY) === "private" ? "private" : "regular",
    videos: [],
    folders: [],
    links: [], // { folder_id, video_id }
    thumbs: new Map(), // videoId -> dataURL/url
    selectedFolder: "__all__",
    search: "",
    activeCard: null
  };

  const $ = (id) => document.getElementById(id);

  function tables() {
    return state.scope === "regular"
      ? {
          videos: "tissuebox_regular_videos",
          folders: "tissuebox_regular_folders",
          links: "tissuebox_regular_folder_videos",
          thumbnails: "tissuebox_regular_thumbnail_batch",
          apply: "tissuebox_regular_apply_operation"
        }
      : {
          videos: "tissuebox_videos",
          folders: "tissuebox_folders",
          links: "tissuebox_folder_videos",
          thumbnails: "tissuebox_thumbnail_batch",
          apply: "tissuebox_apply_operation"
        };
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return s && s.accessToken && s.userId ? s : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
  }

  async function api(path, { method = "GET", body, accessToken, headers = {} } = {}) {
    const h = {
      apikey: SUPABASE_KEY,
      Accept: "application/json",
      ...headers
    };
    if (accessToken) h.Authorization = `Bearer ${accessToken}`;
    if (body !== undefined) h["Content-Type"] = "application/json";
    const res = await fetch(`${SUPABASE_URL}${path}`, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) {
      const msg = (data && (data.msg || data.message || data.error_description || data.error)) || `Hata (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function ensureValidSession() {
    if (!state.session) return null;
    if (state.session.expiresAt > Date.now() + 30000) return state.session;
    if (!state.session.refreshToken) {
      saveSession(null);
      return null;
    }
    try {
      const data = await api("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: state.session.refreshToken }
      });
      const updated = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        userId: data.user.id,
        email: data.user.email,
        expiresAt: Date.now() + Math.max(60, data.expires_in - 60) * 1000
      };
      saveSession(updated);
      return updated;
    } catch (_) {
      return state.session; // Keep trying on offline glitches
    }
  }

  function applyTheme() {
    const isPrivate = state.scope === "private";
    document.documentElement.dataset.theme = isPrivate ? "orange" : "blue";
    $("drawer-logo").src = isPrivate ? "icon-128.png" : "icon-blue-128.png";
    $("scope-regular").classList.toggle("active", !isPrivate);
    $("scope-private").classList.toggle("active", isPrivate);
  }

  function showStatus(msg, autoHideMs = 0) {
    const el = $("status-bar");
    if (!msg) {
      el.classList.add("hidden");
      return;
    }
    el.textContent = msg;
    el.classList.remove("hidden");
    if (autoHideMs > 0) {
      setTimeout(() => el.classList.add("hidden"), autoHideMs);
    }
  }

  function showOnboarding() {
    $("login-view").classList.add("hidden");
    $("app-view").classList.add("hidden");
    $("onboarding-view").classList.remove("hidden");
  }

  function finishOnboarding() {
    try { localStorage.setItem(ONBOARDING_KEY, "1"); } catch (_) {}
    $("onboarding-view").classList.add("hidden");
    if (state.session) loadLibrary();
    else showLogin();
  }

  async function verifyBiometricForPrivate() {
    const plugin = globalThis.Capacitor && globalThis.Capacitor.Plugins && globalThis.Capacitor.Plugins.NativeBiometric;
    if (!plugin || typeof plugin.verifyIdentity !== "function") {
      return true; // Fallback if running outside native biometric build
    }
    try {
      const avail = typeof plugin.isAvailable === "function" ? await plugin.isAvailable() : { isAvailable: true };
      if (!avail || avail.isAvailable === false) return true;
      await plugin.verifyIdentity({
        reason: "Gizli kütüphaneye geçmek için kimliğini doğrula",
        title: "Gizli Kütüphane",
        subtitle: "Parmak izi veya ekran kilidi",
        negativeButtonText: "İptal",
        useFallback: true
      });
      return true;
    } catch (_) {
      showStatus("Parmak izi doğrulaması iptal edildi.", 2500);
      return false;
    }
  }

  function showLogin() {
    $("app-view").classList.add("hidden");
    $("login-view").classList.remove("hidden");
  }

  function showApp() {
    $("login-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    $("user-email").textContent = state.session?.email || "";
    applyTheme();
  }

  function openDrawer() {
    $("drawer-backdrop").classList.remove("hidden");
    $("drawer").classList.add("open");
  }

  function closeDrawer() {
    $("drawer-backdrop").classList.add("hidden");
    $("drawer").classList.remove("open");
  }

  function formatDuration(sec) {
    const s = Number(sec || 0);
    if (!Number.isFinite(s) || s <= 0) return "";
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = Math.floor(s % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function getDomain(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (_) {
      return "";
    }
  }

  async function fetchAll(path, accessToken) {
    const rows = [];
    for (let offset = 0; offset < 5000; offset += 500) {
      const sep = path.includes("?") ? "&" : "?";
      const page = await api(`${path}${sep}limit=500&offset=${offset}`, { accessToken });
      if (!Array.isArray(page)) break;
      rows.push(...page);
      if (page.length < 500) break;
    }
    return rows;
  }

  async function loadLibrary() {
    const session = await ensureValidSession();
    if (!session) {
      showLogin();
      return;
    }
    showApp();
    showStatus("Senkronize ediliyor...");
    try {
      const t = tables();
      const [videos, folders, links] = await Promise.all([
        fetchAll(`/rest/v1/${t.videos}?select=id,title,url,canonical_url,source,duration_seconds,quality_label,added_at,deleted_at,availability&order=added_at.desc`, session.accessToken),
        fetchAll(`/rest/v1/${t.folders}?select=id,name,created_at&order=created_at.asc`, session.accessToken),
        fetchAll(`/rest/v1/${t.links}?select=folder_id,video_id`, session.accessToken)
      ]);
      state.videos = videos;
      state.folders = folders;
      state.links = links;
      showStatus("");
      renderDrawer();
      renderVideos();
      loadThumbnailsInBackground(session);
    } catch (err) {
      showStatus(`Yüklenemedi: ${err.message}`, 4500);
    }
  }

  async function loadThumbnailsInBackground(session) {
    const t = tables();
    const visible = getFilteredVideos().slice(0, 60);
    const missing = visible.filter((v) => !state.thumbs.has(String(v.id))).map((v) => v.id);
    for (let i = 0; i < missing.length; i += 8) {
      const batch = missing.slice(i, i + 8);
      try {
        const rows = await api(`/rest/v1/rpc/${t.thumbnails}`, {
          method: "POST",
          accessToken: session.accessToken,
          body: { video_ids: batch }
        });
        if (Array.isArray(rows)) {
          for (const r of rows) {
            const src = r.thumbnail || r.thumbnail_fallback || "";
            if (src) {
              state.thumbs.set(String(r.id), src);
              const img = document.querySelector(`img[data-vid="${CSS.escape(String(r.id))}"]`);
              if (img) {
                img.src = src;
                img.classList.remove("hidden");
                const ph = img.nextElementSibling;
                if (ph && ph.classList.contains("thumb-placeholder")) ph.classList.add("hidden");
              }
            }
          }
        }
      } catch (_) {}
    }
  }

  function folderVideoIds(folderId) {
    const set = new Set();
    for (const l of state.links) {
      if (String(l.folder_id) === String(folderId)) set.add(String(l.video_id));
    }
    return set;
  }

  function allLinkedVideoIds() {
    const set = new Set();
    for (const l of state.links) set.add(String(l.video_id));
    return set;
  }

  function getFilteredVideos() {
    const active = state.videos.filter((v) => !v.deleted_at);
    const trashed = state.videos.filter((v) => !!v.deleted_at);
    const linked = allLinkedVideoIds();

    let list = [];
    if (state.selectedFolder === "__all__") list = active;
    else if (state.selectedFolder === "__unsorted__") list = active.filter((v) => !linked.has(String(v.id)));
    else if (state.selectedFolder === "__trash__") list = trashed;
    else {
      const ids = folderVideoIds(state.selectedFolder);
      list = active.filter((v) => ids.has(String(v.id)));
    }

    const q = state.search.trim().toLowerCase();
    if (q) {
      list = list.filter((v) =>
        String(v.title || "").toLowerCase().includes(q) ||
        String(v.url || "").toLowerCase().includes(q) ||
        String(v.source || "").toLowerCase().includes(q)
      );
    }
    return list;
  }

  function renderDrawer() {
    const active = state.videos.filter((v) => !v.deleted_at);
    const trashed = state.videos.filter((v) => !!v.deleted_at);
    const linked = allLinkedVideoIds();

    $("cnt-all").textContent = active.length;
    $("cnt-unsorted").textContent = active.filter((v) => !linked.has(String(v.id))).length;
    $("cnt-trash").textContent = trashed.length;

    document.querySelectorAll(".drawer-item[data-folder]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.folder === state.selectedFolder);
    });

    const wrap = $("drawer-folders");
    wrap.innerHTML = "";
    for (const f of state.folders) {
      const ids = folderVideoIds(f.id);
      const count = active.filter((v) => ids.has(String(v.id))).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "drawer-item" + (String(state.selectedFolder) === String(f.id) ? " active" : "");
      const nameSpan = document.createElement("span");
      nameSpan.textContent = f.name || "Klasör";
      const cntSpan = document.createElement("span");
      cntSpan.className = "drawer-count";
      cntSpan.textContent = count;
      btn.appendChild(nameSpan);
      btn.appendChild(cntSpan);
      btn.addEventListener("click", () => {
        state.selectedFolder = String(f.id);
        renderDrawer();
        renderVideos();
        closeDrawer();
      });
      wrap.appendChild(btn);
    }

    // Also update Add Video folder dropdown
    const sel = $("add-folder");
    sel.innerHTML = '<option value="">Klasörsüz</option>';
    for (const f of state.folders) {
      const opt = document.createElement("option");
      opt.value = f.id;
      opt.textContent = f.name || "Klasör";
      if (String(state.selectedFolder) === String(f.id)) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderVideos() {
    let label = "Tüm Videolar";
    if (state.selectedFolder === "__unsorted__") label = "Klasörsüz";
    else if (state.selectedFolder === "__trash__") label = "Çöp Kutusu";
    else if (state.selectedFolder !== "__all__") {
      const found = state.folders.find((f) => String(f.id) === String(state.selectedFolder));
      if (found) label = found.name || "Klasör";
    }
    $("current-folder-name").textContent = label;

    const list = getFilteredVideos();
    $("current-count").textContent = list.length;

    const grid = $("video-grid");
    grid.innerHTML = "";
    $("empty-state").classList.toggle("hidden", list.length > 0);

    for (const v of list) {
      const card = document.createElement("article");
      card.className = "video-card";

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "thumb-wrap";
      const cached = state.thumbs.get(String(v.id));
      const img = document.createElement("img");
      img.dataset.vid = String(v.id);
      img.loading = "lazy";
      if (cached) img.src = cached;
      else img.classList.add("hidden");

      const ph = document.createElement("div");
      ph.className = "thumb-placeholder" + (cached ? " hidden" : "");
      ph.textContent = getDomain(v.url) || "VIDEO";

      thumbWrap.appendChild(img);
      thumbWrap.appendChild(ph);

      const dur = formatDuration(v.duration_seconds);
      if (dur) {
        const badge = document.createElement("span");
        badge.className = "dur-badge";
        badge.textContent = dur;
        thumbWrap.appendChild(badge);
      }

      const body = document.createElement("div");
      body.className = "card-body";

      const title = document.createElement("div");
      title.className = "card-title";
      title.textContent = v.title || v.url || "Video";

      const meta = document.createElement("div");
      meta.className = "card-meta";
      const domain = document.createElement("span");
      domain.className = "card-domain";
      domain.textContent = v.source || getDomain(v.url);

      const more = document.createElement("button");
      more.type = "button";
      more.className = "card-more";
      more.textContent = "⋮";
      more.addEventListener("click", (e) => {
        e.stopPropagation();
        openCardSheet(v);
      });

      meta.appendChild(domain);
      meta.appendChild(more);
      body.appendChild(title);
      body.appendChild(meta);

      card.appendChild(thumbWrap);
      card.appendChild(body);

      card.addEventListener("click", () => {
        if (v.url) window.open(v.url, "_blank", "noopener,noreferrer");
      });

      grid.appendChild(card);
    }
  }

  function openAddSheet() {
    $("add-error").classList.add("hidden");
    $("add-url").value = "";
    $("add-title").value = "";
    $("add-backdrop").classList.remove("hidden");
    $("add-sheet").classList.remove("hidden");
  }

  function closeAddSheet() {
    $("add-backdrop").classList.add("hidden");
    $("add-sheet").classList.add("hidden");
  }

  function openCardSheet(video) {
    state.activeCard = video;
    $("card-sheet-title").textContent = video.title || video.url || "Video";
    $("card-trash-btn").textContent = video.deleted_at ? "Geri Yükle" : "Çöp Kutusuna Taşı";
    $("card-backdrop").classList.remove("hidden");
    $("card-sheet").classList.remove("hidden");
  }

  function closeCardSheet() {
    state.activeCard = null;
    $("card-backdrop").classList.add("hidden");
    $("card-sheet").classList.add("hidden");
  }

  function uuid() {
    return (crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
  }

  // Event bindings
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("login-submit");
    const errEl = $("login-error");
    errEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Giriş yapılıyor...";
    try {
      const data = await api("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: {
          email: $("login-email").value.trim(),
          password: $("login-password").value
        }
      });
      saveSession({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        userId: data.user.id,
        email: data.user.email,
        expiresAt: Date.now() + Math.max(60, data.expires_in - 60) * 1000
      });
      await loadLibrary();
    } catch (err) {
      errEl.textContent = err.message || "Giriş başarısız.";
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Giriş Yap";
    }
  });

  $("menu-btn").addEventListener("click", openDrawer);
  $("drawer-backdrop").addEventListener("click", closeDrawer);

  document.querySelectorAll(".drawer-item[data-folder]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedFolder = btn.dataset.folder;
      renderDrawer();
      renderVideos();
      closeDrawer();
    });
  });

  // Left-edge swipe gesture to open drawer smoothly like a native app
  let touchStartX = null;
  let touchStartY = null;
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0];
    if (!t || touchStartX === null) return;
    const dx = t.clientX - touchStartX;
    const dy = Math.abs(t.clientY - touchStartY);
    if (touchStartX < 36 && dx > 60 && dy < 50 && !$("app-view").classList.contains("hidden")) {
      openDrawer();
    } else if ($("drawer").classList.contains("open") && dx < -60 && dy < 50) {
      closeDrawer();
    }
    touchStartX = null;
  }, { passive: true });

  $("scope-regular").addEventListener("click", () => {
    if (state.scope === "regular") return;
    state.scope = "regular";
    localStorage.setItem(SCOPE_KEY, "regular");
    state.thumbs.clear();
    state.selectedFolder = "__all__";
    closeDrawer();
    loadLibrary();
  });

  $("scope-private").addEventListener("click", async () => {
    if (state.scope === "private") return;
    closeDrawer();
    const ok = await verifyBiometricForPrivate();
    if (!ok) return;
    state.scope = "private";
    localStorage.setItem(SCOPE_KEY, "private");
    state.thumbs.clear();
    state.selectedFolder = "__all__";
    loadLibrary();
  });

  $("sync-btn").addEventListener("click", () => {
    closeDrawer();
    loadLibrary();
  });

  $("logout-btn").addEventListener("click", () => {
    saveSession(null);
    state.videos = [];
    state.folders = [];
    state.links = [];
    state.thumbs.clear();
    closeDrawer();
    showLogin();
  });

  $("search-toggle-btn").addEventListener("click", () => {
    const bar = $("search-bar");
    bar.classList.toggle("hidden");
    if (!bar.classList.contains("hidden")) $("search-input").focus();
  });

  $("search-clear").addEventListener("click", () => {
    state.search = "";
    $("search-input").value = "";
    $("search-bar").classList.add("hidden");
    renderVideos();
  });

  $("search-input").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderVideos();
  });

  $("add-btn").addEventListener("click", openAddSheet);
  $("add-backdrop").addEventListener("click", closeAddSheet);
  $("add-cancel").addEventListener("click", closeAddSheet);

  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = $("add-url").value.trim();
    const title = $("add-title").value.trim() || url;
    const folderId = $("add-folder").value;
    const errEl = $("add-error");
    errEl.classList.add("hidden");
    if (!/^https?:\/\//i.test(url)) {
      errEl.textContent = "Geçerli bir http/https linki gir.";
      errEl.classList.remove("hidden");
      return;
    }
    const btn = $("add-submit");
    btn.disabled = true;
    try {
      const session = await ensureValidSession();
      const vidId = uuid();
      const actions = [{
        type: "video.put",
        id: vidId,
        value: {
          title,
          url,
          canonicalUrl: url,
          source: getDomain(url),
          addedAt: new Date().toISOString(),
          deletedAt: null
        }
      }];
      if (folderId) {
        actions.push({ type: "link.add", folderId, videoId: vidId });
      }
      await api(`/rest/v1/rpc/${tables().apply}`, {
        method: "POST",
        accessToken: session.accessToken,
        body: { operation_id: uuid(), actions }
      });
      closeAddSheet();
      await loadLibrary();
    } catch (err) {
      errEl.textContent = err.message || "Kaydedilemedi.";
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });

  $("card-backdrop").addEventListener("click", closeCardSheet);
  $("card-cancel-btn").addEventListener("click", closeCardSheet);
  $("card-open-btn").addEventListener("click", () => {
    if (state.activeCard?.url) window.open(state.activeCard.url, "_blank", "noopener,noreferrer");
    closeCardSheet();
  });
  $("card-trash-btn").addEventListener("click", async () => {
    const v = state.activeCard;
    closeCardSheet();
    if (!v) return;
    try {
      const session = await ensureValidSession();
      const deletedAt = v.deleted_at ? null : new Date().toISOString();
      await api(`/rest/v1/rpc/${tables().apply}`, {
        method: "POST",
        accessToken: session.accessToken,
        body: {
          operation_id: uuid(),
          actions: [{ type: "video.trash", id: v.id, deletedAt }]
        }
      });
      await loadLibrary();
    } catch (err) {
      showStatus(`İşlem başarısız: ${err.message}`, 3500);
    }
  });

  // Onboarding controls
  const obTrack = $("onboarding-track");
  const obDots = Array.from(document.querySelectorAll("#onboarding-dots .ob-dot"));
  const obNext = $("onboarding-next");
  let obIndex = 0;

  function updateObDots(i) {
    obIndex = Math.max(0, Math.min(2, i));
    obDots.forEach((d, idx) => d.classList.toggle("active", idx === obIndex));
    obNext.textContent = obIndex === 2 ? "Başla" : "İleri";
  }

  obTrack.addEventListener("scroll", () => {
    const w = obTrack.clientWidth || 1;
    updateObDots(Math.round(obTrack.scrollLeft / w));
  }, { passive: true });

  $("onboarding-skip").addEventListener("click", finishOnboarding);
  obNext.addEventListener("click", () => {
    if (obIndex >= 2) finishOnboarding();
    else obTrack.scrollTo({ left: (obIndex + 1) * obTrack.clientWidth, behavior: "smooth" });
  });

  // Boot
  const obDone = (() => { try { return localStorage.getItem(ONBOARDING_KEY) === "1"; } catch (_) { return false; } })();
  if (!obDone) showOnboarding();
  else if (state.session) loadLibrary();
  else showLogin();
})();
