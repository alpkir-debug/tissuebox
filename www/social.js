/* TissueBOX · Messages
 *
 * A self-contained module that sits next to popup.js. It talks to Supabase only
 * through the helpers popup.js already uses (TissueBOXBridge): the same session,
 * the same token refresh and the same request wrapper. Nothing here touches the
 * library's own tables.
 *
 * Reads go through Row Level Security; every write goes through a SECURITY
 * DEFINER function from SUPABASE_SOCIAL_SETUP.sql. Realtime is a small
 * hand-written Phoenix-channel client (no remote code, Manifest V3 safe) with a
 * polling fallback, so chat keeps working even if the socket cannot connect.
 */
(() => {
  "use strict";

  const ready = (callback) => document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", callback, { once: true })
    : callback();

  function boot() {
    const B = globalThis.TissueBOXBridge;
    const dialog = document.getElementById("social-dialog");
    if (!B || !dialog) return;

    // ------------------------------------------------------------------ DOM
    const $ = (id) => document.getElementById(id);
    const els = {
      button: $("social-btn"), badge: $("social-badge"), launchMenu: $("social-launch-menu"), openTab: $("social-open-tab"),
      shell: $("social-shell"), close: $("social-close"),
      me: $("social-me"), meAvatar: $("social-me-avatar"), meName: $("social-me-name"),
      rowMenu: $("social-row-menu"), rowPin: $("social-row-pin"), rowDelMe: $("social-row-del-me"), rowDelAll: $("social-row-del-all"),
      banner: $("social-share-banner"), addForm: $("social-add-form"), addInput: $("social-add-input"),
      addMsg: $("social-add-msg"), find: $("social-find-result"), lists: $("social-lists"), sideBody: $("social-side-body"),
      missing: $("social-missing"), empty: $("social-empty"),
      profile: $("social-profile"), profileTitle: $("social-profile-title"), avatarPreview: $("social-avatar-preview"),
      avatarUpload: $("social-avatar-upload"), avatarRemove: $("social-avatar-remove"), avatarFile: $("social-avatar-file"),
      nameInput: $("social-name-input"), bioInput: $("social-bio-input"), bioCount: $("social-bio-count"),
      usernameInput: $("social-username-input"), profileMsg: $("social-profile-msg"),
      profileCancel: $("social-profile-cancel"), profileSave: $("social-profile-save"),
      chat: $("social-chat"), back: $("social-back"), who: $("social-chat-who"), chatAvatar: $("social-chat-avatar"),
      chatName: $("social-chat-name"), chatHandle: $("social-chat-handle"), profileCard: $("social-profile-card"),
      menuBtn: $("social-chat-menu-btn"), menu: $("social-chat-menu"),
      removeFriend: $("social-remove-friend"), blockFriend: $("social-block-friend"),
      messages: $("social-messages"), chatNote: $("social-chat-note"), attach: $("social-attach"),
      compose: $("social-compose"), pick: $("social-pick-video"), text: $("social-text"), send: $("social-send"),
      picker: $("social-picker"), pickerBack: $("social-picker-back"), pickerSearch: $("social-picker-search"),
      pickerFolders: $("social-picker-folders"), pickerCount: $("social-picker-count"), pickerScroll: $("social-picker-scroll"),
      pickerGrid: $("social-picker-grid"), pickerSentinel: $("social-picker-sentinel"), pickerSelected: $("social-picker-selected"),
      pickerClear: $("social-picker-clear"), pickerDone: $("social-picker-done"),
      selectMode: $("social-select-mode"), clearChat: $("social-clear-chat"),
      selbar: $("social-selbar"), selCount: $("social-sel-count"), selCancel: $("social-sel-cancel"), selDelete: $("social-sel-delete"),
      outdated: $("social-outdated"), sheet: $("social-sheet"), sheetTitle: $("social-sheet-title"), sheetText: $("social-sheet-text"),
      sheetMe: $("social-sheet-me"), sheetAll: $("social-sheet-all"), sheetCancel: $("social-sheet-cancel")
    };
    els.chatAvatar.classList.add("soc-avatar");
    els.meAvatar.classList.add("soc-avatar");
    els.avatarPreview.classList.add("soc-avatar", "soc-avatar-lg");

    const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
    const DATA_IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
    const PAGE_SIZE = 50;
    const MAX_ATTACHMENTS = 10;
    const PICKER_BATCH = 36;
    const MESSAGE_COLUMNS = "id,friendship_id,sender_id,recipient_id,kind,body,card,group_id,created_at,read_at";
    const AVATAR_CACHE_KEY = "tissueboxSocialAvatars:v1";

    const state = {
      started: false,
      missing: false,
      userId: "",
      overview: null,
      activeId: null,
      threads: new Map(),        // friendshipId -> { list, byId, hasMore, loaded }
      attachments: [],           // [{ favorite, card|null }]
      share: null,               // favorite waiting for a friend to be chosen
      editingProfile: false,
      pane: "",
      outdated: false,           // Supabase script older than this extension
      selecting: false,          // selection mode (for deleting messages)
      selected: new Set(),
      receiptsEnabled: false, receiptsReady: false, receiptsSaving: false, prefRevision: 0,
      seen: new Set(), reading: false,
      pendingAvatar: undefined,  // undefined = unchanged, "" = remove, string = new photo
      autoOpened: false,
      lastBadge: -1,
      findTimer: 0, overviewTimer: 0, threadTimer: 0, refreshDebounce: 0, confirmTimer: 0,
      realtime: null,
      realtimeJoined: false
    };
    const thumbnailCache = new Map();   // video url -> resolved remote thumbnail
    const avatarCache = new Map();      // userId -> { rev, data }
    const avatarFetching = new Set();
    const picker = { folderId: "all", selected: new Map(), items: [], rendered: 0, sentinelObserver: null, coverObserver: null };

    // -------------------------------------------------------------- helpers
    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    // Static SVG strings only (never user data).
    function icon(paths, className = "") {
      const wrapper = document.createElement("span");
      wrapper.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths.map((d) => `<path d="${d}"></path>`).join("")}</svg>`;
      const svg = wrapper.firstChild;
      if (className) svg.setAttribute("class", className);
      return svg;
    }
    const ICON_SAVE = ["M7 4.5h10A1.5 1.5 0 0 1 18.5 6v14L12 16l-6.5 4V6A1.5 1.5 0 0 1 7 4.5Z", "M12 8v4M10 10h4"];
    const ICON_CHECK = ["m6 12.5 4 4 8-9"];

    function httpUrl(value, httpsOnly = false) {
      try {
        const url = new URL(String(value || ""));
        if (url.protocol === "https:" || (!httpsOnly && url.protocol === "http:")) return url.href;
      } catch (_) { /* not a URL */ }
      return "";
    }

    function runtimeMessage(message) {
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(message, (response) => resolve(chrome.runtime.lastError ? null : response));
        } catch (_) { resolve(null); }
      });
    }

    const timeout = (ms, value = null) => new Promise((resolve) => setTimeout(() => resolve(value), ms));

    function formatTime(value) {
      const date = new Date(value);
      return Number.isNaN(date.valueOf()) ? "" : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
    }

    function formatDay(value) {
      const date = new Date(value);
      if (Number.isNaN(date.valueOf())) return "";
      const today = new Date();
      const yesterday = new Date(today.getTime() - 86400000);
      if (date.toDateString() === today.toDateString()) return "Today";
      if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
      return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(date);
    }

    function formatDuration(seconds) {
      const total = Math.round(Number(seconds));
      if (!Number.isFinite(total) || total <= 0) return "";
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const rest = String(total % 60).padStart(2, "0");
      return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
    }

    const ERROR_TEXT = {
      rate_limited: "You are doing that too quickly. Please wait a moment.",
      not_friends: "You are no longer friends with this person.",
      invalid_message: "That message cannot be sent.",
      invalid_card: "That video cannot be shared.",
      not_authenticated: "Please sign in again."
    };

    function isSetupMissing(error) {
      return error?.status === 404 || error?.code === "PGRST202" || error?.code === "42P01" || error?.code === "PGRST205";
    }

    function friendlyError(error) {
      if (isSetupMissing(error)) return "Messages are not set up in Supabase yet.";
      return ERROR_TEXT[error?.message] || error?.message || "Something went wrong. Please try again.";
    }

    function setNote(node, message, type = "") {
      node.textContent = message || "";
      node.className = node.className.replace(/\s*\b(error|success)\b/g, "") + (type ? ` ${type}` : "");
    }

    // "Cover" crop of any image into a small JPEG data URL. Tries smaller sizes and
    // lower quality until it fits, so even a very detailed picture always fits.
    async function imageToDataUrl(blob, { sizes, qualities = [0.8, 0.68, 0.56, 0.44], maxBytes }) {
      const bitmap = await createImageBitmap(blob);
      try {
        for (const [width, height] of sizes) {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d");
          context.fillStyle = "#101014";
          context.fillRect(0, 0, width, height);
          const scale = Math.max(width / bitmap.width, height / bitmap.height);
          const drawWidth = bitmap.width * scale;
          const drawHeight = bitmap.height * scale;
          context.drawImage(bitmap, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
          for (const quality of qualities) {
            const data = canvas.toDataURL("image/jpeg", quality);
            if (data.length <= maxBytes) return data;
          }
        }
        return "";
      } finally { bitmap.close?.(); }
    }

    async function sourceToBlob(source) {
      const response = await fetch(source, { credentials: "omit", cache: "force-cache" });
      if (!response.ok) throw new Error("image unavailable");
      const blob = await response.blob();
      // Some CDNs label images "application/octet-stream"; createImageBitmap is the real judge.
      if (blob.type && !/^image\//.test(blob.type) && blob.type !== "application/octet-stream") throw new Error("not an image");
      return blob;
    }

    // ------------------------------------------------------------ avatars
    // Photos are small data URLs fetched on demand by a separate call and kept in
    // memory + extension storage, so polling the overview stays tiny.
    function loadAvatarCache() {
      return new Promise((resolve) => {
        try {
          chrome.storage.local.get({ [AVATAR_CACHE_KEY]: {} }, (result) => {
            Object.entries(result?.[AVATAR_CACHE_KEY] || {}).forEach(([id, value]) => { if (value?.data) avatarCache.set(id, value); });
            resolve();
          });
        } catch (_) { resolve(); }
      });
    }

    function saveAvatarCache() {
      try {
        const entries = [...avatarCache].slice(-80);
        chrome.storage.local.set({ [AVATAR_CACHE_KEY]: Object.fromEntries(entries) });
      } catch (_) { /* cache is best effort */ }
    }

    function displayName(person) {
      return person?.display_name || (person?.username ? `@${person.username}` : "?");
    }

    function paintAvatar(node, person) {
      node.textContent = "";
      node.style.background = "";
      const rev = Number(person?.avatar_rev) || 0;
      const cached = person?.user_id && rev > 0 ? avatarCache.get(person.user_id) : null;
      if (cached?.data && cached.rev === rev) {
        const image = new Image();
        image.alt = "";
        image.src = cached.data;
        node.appendChild(image);
        node.classList.add("has-photo");
        return;
      }
      node.classList.remove("has-photo");
      node.textContent = String(displayName(person)).replace(/^@/, "").charAt(0).toUpperCase() || "?";
      let hash = 0;
      for (const character of String(person?.username || displayName(person))) hash = (hash * 31 + character.charCodeAt(0)) % 360;
      node.style.background = `linear-gradient(145deg, hsl(${hash} 62% 52%), hsl(${(hash + 40) % 360} 58% 38%))`;
    }

    function avatarNode(person, className = "soc-avatar") {
      const node = el("span", className);
      node.setAttribute("aria-hidden", "true");
      paintAvatar(node, person);
      return node;
    }

    function everyone() {
      const overview = state.overview;
      if (!overview) return [];
      const me = overview.profile ? [{ ...overview.profile, user_id: state.userId }] : [];
      return [...me, ...overview.friends, ...overview.incoming, ...overview.outgoing];
    }

    async function ensureAvatars() {
      const needed = [];
      let removed = false;
      everyone().forEach((person) => {
        const rev = Number(person.avatar_rev) || 0;
        if (!person.user_id) return;
        if (rev === 0) { if (avatarCache.delete(person.user_id)) removed = true; return; }
        const cached = avatarCache.get(person.user_id);
        if ((!cached || cached.rev !== rev) && !avatarFetching.has(person.user_id)) needed.push(person.user_id);
      });
      if (removed) { saveAvatarCache(); repaintPeople(); }
      const unique = [...new Set(needed)];
      for (let index = 0; index < unique.length; index += 40) {
        const chunk = unique.slice(index, index + 40);
        chunk.forEach((id) => avatarFetching.add(id));
        try {
          const result = await rpc("social_get_avatars", { p_user_ids: chunk });
          Object.entries(result || {}).forEach(([id, value]) => {
            if (value?.avatar && DATA_IMAGE.test(value.avatar)) avatarCache.set(id, { rev: Number(value.rev) || 1, data: value.avatar });
          });
          saveAvatarCache();
          repaintPeople();
        } catch (_) { /* photos are optional; initials remain */ }
        finally { chunk.forEach((id) => avatarFetching.delete(id)); }
      }
    }

    function repaintPeople() {
      if (!dialog.open) return;
      renderSidebar();
      updateMe();
      updateChatHeader();
      if (!els.profile.classList.contains("hidden")) paintProfileAvatar();
    }

    // ------------------------------------------------------------------ API
    async function api(path, options = {}) {
      const session = await B.getSession();
      state.userId = session.userId;
      return B.request(path, { ...options, accessToken: session.accessToken });
    }

    const rpc = (name, args = {}) => api(`/rest/v1/rpc/${name}`, { method: "POST", body: args });

    // ------------------------------------------------------------ overview
    function friends() { return state.overview?.friends || []; }
    function activeFriend() { return friends().find((friend) => friend.friendship_id === state.activeId) || null; }

    function unreadTotal() {
      return friends().reduce((sum, friend) => sum + (Number(friend.unread) || 0), 0) + (state.overview?.incoming?.length || 0);
    }

    // The same number is shown on the Messages button and, through the background
    // worker, as a red badge on the extension's toolbar icon.
    function updateBadge({ force = false } = {}) {
      if (!state.overview && !force) return;
      const count = state.overview ? unreadTotal() : 0;
      els.badge.textContent = count > 99 ? "99+" : String(count);
      els.badge.classList.toggle("hidden", !count);
      els.button.setAttribute("aria-label", count ? `Messages, ${count} new` : "Messages");
      if (count !== state.lastBadge) {
        state.lastBadge = count;
        runtimeMessage({ type: "tissuebox-social-badge", count });
      }
    }

    async function refreshOverview({ quiet = true } = {}) {
      try {
        const overview = await rpc("social_overview");
        state.missing = false;
        state.overview = {
          profile: overview?.profile || null,
          friends: overview?.friends || [],
          incoming: overview?.incoming || [],
          outgoing: overview?.outgoing || [],
          blocked: overview?.blocked || []
        };
        if (state.activeId && !activeFriend()) closeChat();
        ensureAvatars();
        await refreshPreferences({ quiet: true });
      } catch (error) {
        if (isSetupMissing(error)) state.missing = true;
        else if (!quiet && dialog.open) setNote(els.addMsg, friendlyError(error), "error");
      }
      updateBadge();
      if (dialog.open) renderAll();
    }

    function scheduleOverviewRefresh() {
      clearTimeout(state.refreshDebounce);
      state.refreshDebounce = setTimeout(() => refreshOverview(), 350);
    }

    // ------------------------------------------------------------- threads
    function thread(friendshipId) {
      let entry = state.threads.get(friendshipId);
      if (!entry) {
        entry = { list: [], byId: new Map(), hasMore: false, loaded: false };
        state.threads.set(friendshipId, entry);
      }
      return entry;
    }

    function normaliseMessage(record) {
      if (!record?.id || !record.friendship_id) return null;
      let card = record.card;
      if (typeof card === "string") { try { card = JSON.parse(card); } catch (_) { card = null; } }
      return { ...record, card: card && typeof card === "object" ? card : null };
    }

    function ingest(record) {
      const message = normaliseMessage(record);
      if (!message) return null;
      const entry = thread(message.friendship_id);
      if (entry.byId.has(message.id)) {
        Object.assign(entry.byId.get(message.id), message);
        refreshReceipt(message.id);
        return null;
      }
      entry.byId.set(message.id, message);
      entry.list.push(message);
      entry.list.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
      return message;
    }

    async function loadLatest(friendshipId) {
      const rows = await api(`/rest/v1/social_messages?select=${MESSAGE_COLUMNS}&friendship_id=eq.${encodeURIComponent(friendshipId)}&deleted_at=is.null&order=created_at.desc&limit=${PAGE_SIZE}`);
      const entry = thread(friendshipId);
      (rows || []).forEach(ingest);
      entry.hasMore = (rows || []).length >= PAGE_SIZE;
      entry.loaded = true;
    }

    async function loadEarlier() {
      const entry = thread(state.activeId);
      const oldest = entry.list[0]?.created_at;
      if (!oldest) return;
      const rows = await api(`/rest/v1/social_messages?select=${MESSAGE_COLUMNS}&friendship_id=eq.${encodeURIComponent(state.activeId)}&deleted_at=is.null&created_at=lt.${encodeURIComponent(oldest)}&order=created_at.desc&limit=${PAGE_SIZE}`);
      (rows || []).forEach(ingest);
      entry.hasMore = (rows || []).length >= PAGE_SIZE;
      renderMessages({ keepScroll: true });
    }

    // Safety-net sync: asks only for the ids of the latest messages (a few KB), then
    // downloads the ones that are new and drops the ones that no longer exist (deleted
    // by either person, or hidden on another device of yours).
    async function pollNewer() {
      if (!state.activeId || !dialog.open) return;
      const friendshipId = state.activeId;
      const entry = thread(friendshipId);
      const windowSize = PAGE_SIZE + 10;
      const rows = await api(`/rest/v1/social_messages?select=id,created_at,read_at&friendship_id=eq.${encodeURIComponent(friendshipId)}&deleted_at=is.null&order=created_at.desc&limit=${windowSize}`) || [];
      if (friendshipId !== state.activeId) return;
      rows.forEach(row => {
        const existing = entry.byId.get(row.id);
        if (existing) { existing.read_at = row.read_at; refreshReceipt(row.id); }
      });
      const windowIds = new Set(rows.map(row => row.id));
      const olderPending = entry.list.filter(message => message.sender_id === state.userId && !message.read_at && !windowIds.has(message.id)).map(message => message.id);
      for (let offset = 0; offset < olderPending.length; offset += 100) {
        const ids = olderPending.slice(offset, offset + 100);
        const receipts = await api(`/rest/v1/social_messages?select=id,read_at&friendship_id=eq.${encodeURIComponent(friendshipId)}&id=in.(${ids.map(encodeURIComponent).join(",")})`) || [];
        receipts.forEach(row => { const message = entry.byId.get(row.id); if (message) { message.read_at = row.read_at; refreshReceipt(row.id); } });
      }
      if (friendshipId !== state.activeId) return;
      markRead(friendshipId);
      const live = new Set(rows.map((row) => row.id));
      const windowStart = rows.length >= windowSize ? rows[rows.length - 1].created_at : "";
      const gone = entry.list.filter((message) => !live.has(message.id) && (!windowStart || message.created_at >= windowStart)).map((message) => message.id);
      if (gone.length) { removeLocally(friendshipId, gone); scheduleOverviewRefresh(); }
      const missing = rows.filter((row) => !entry.byId.has(row.id)).map((row) => row.id);
      if (!missing.length) return;
      const full = await api(`/rest/v1/social_messages?select=${MESSAGE_COLUMNS}&id=in.(${missing.map(encodeURIComponent).join(",")})&order=created_at.asc`) || [];
      let added = 0;
      full.forEach((row) => {
        const message = ingest(row);
        if (message) { added += 1; appendMessage(message); touchFriendPreview(message, false); }
      });
      if (added) { markRead(friendshipId); renderSidebar(); }
    }

    // Pinned chats first (most recently pinned on top), then by latest activity.
    function sortFriends() {
      const activity = (friend) => String(friend.last_message?.created_at || friend.since || "");
      state.overview.friends.sort((a, b) => {
        if (Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return a.pinned_at ? -1 : 1;
        if (a.pinned_at && b.pinned_at && a.pinned_at !== b.pinned_at) return String(b.pinned_at).localeCompare(String(a.pinned_at));
        return activity(b).localeCompare(activity(a));
      });
    }

    function touchFriendPreview(message, countUnread) {
      const friend = friends().find((item) => item.friendship_id === message.friendship_id);
      if (!friend) return;
      friend.last_message = {
        id: message.id, kind: message.kind, body: String(message.body || "").slice(0, 120),
        title: String(message.card?.title || "").slice(0, 120), sender_id: message.sender_id, created_at: message.created_at
      };
      if (countUnread && message.sender_id !== state.userId) friend.unread = (Number(friend.unread) || 0) + 1;
      sortFriends();
    }

    async function refreshPreferences({ quiet = false } = {}) {
      if (state.receiptsSaving) return;
      const toggle = $("social-read-receipts");
      const revision = ++state.prefRevision;
      try {
        const result = await rpc("social_read_preferences");
        if (revision !== state.prefRevision) return;
        state.receiptsEnabled = result.read_receipts_enabled === true;
        state.receiptsReady = true;
        toggle.checked = state.receiptsEnabled;
        toggle.disabled = false;
        if (!quiet) setNote($("social-receipts-status"), "");
        refreshReceipts();
      } catch (error) {
        if (!state.receiptsReady) toggle.disabled = true;
        if (!quiet) setNote($("social-receipts-status"), isSetupMissing(error)
          ? "Install the included Supabase update to use read receipts."
          : "Could not load this setting. Please try again.", "error");
      }
    }

    function paintReceipt(node, message) {
      const read = state.receiptsReady && state.receiptsEnabled && Boolean(message.read_at);
      node.classList.toggle("is-read", read);
      node.title = read ? "Read" : "Sent";
      node.setAttribute("aria-label", node.title);
    }
    function refreshReceipt(id) {
      const message = state.threads.get(state.activeId)?.byId.get(id);
      const node = els.messages.querySelector(`[data-message-id="${CSS.escape(id)}"] .soc-receipt`);
      if (message && node) paintReceipt(node, message);
    }
    function refreshReceipts() {
      els.messages.querySelectorAll(".soc-msg.is-mine").forEach(node => refreshReceipt(node.dataset.messageId));
    }

    // Only messages actually visible in the foreground conversation are read.
    // The server keeps private unread counters separate from shared receipts.
    async function markRead(friendshipId) {
      if (state.reading || !friendshipId || friendshipId !== state.activeId || !dialog.open ||
          document.visibilityState !== "visible" || !document.hasFocus() ||
          !els.chat.checkVisibility() || !els.sheet.classList.contains("hidden") || !$("social-save-sheet").classList.contains("hidden")) return;
      const bounds = els.messages.getBoundingClientRect();
      const idsOf = (node) => String(node.dataset.messageIds || node.dataset.messageId || "").split(" ").filter(Boolean);
      const ids = [...els.messages.querySelectorAll(".soc-msg.is-theirs")].filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.bottom > bounds.top && rect.top < bounds.bottom;
      }).flatMap(idsOf).filter(id => !state.seen.has(id)).slice(0, 200);
      if (!ids.length) return;
      state.reading = true;
      const userId = state.userId;
      try {
        await rpc("social_mark_read_messages", { p_friendship_id: friendshipId, p_message_ids: ids });
        if (state.userId !== userId) return;
        ids.forEach(id => state.seen.add(id));
        scheduleOverviewRefresh();
      } catch (_) { /* Keep unread state and retry on focus, scroll or polling. */ }
      finally { state.reading = false; }
    }

    // ------------------------------------------------------- rendering: list
    function previewText(friend) {
      const last = friend.last_message;
      if (!last) return "Say hello 👋";
      const prefix = last.sender_id === state.userId ? "You: " : "";
      return prefix + (last.kind === "video" ? `🎬 ${last.body || last.title || "Video"}` : last.body || "");
    }

    function sectionTitle(text) { return el("div", "soc-section-title", text); }

    function requestRow(item, actions) {
      const row = el("div", "soc-request");
      row.append(avatarNode(item), el("span", "soc-row-name", displayName(item)));
      const bar = el("div", "soc-request-actions");
      actions.forEach(({ label, className, run }) => {
        const button = el("button", `soc-mini ${className || ""}`, label);
        button.type = "button";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try { await run(); } catch (error) { setNote(els.addMsg, friendlyError(error), "error"); }
          await refreshOverview();
        });
        bar.appendChild(button);
      });
      row.appendChild(bar);
      return row;
    }

    const PIN_PATH = ["M9 4h6l-1 6 3 3v1.5h-4.5V20l-.5.5-.5-.5v-5.5H7V13l3-3-1-6Z"];

    function friendRow(friend, isChat) {
      const row = el("button", `soc-row${friend.friendship_id === state.activeId ? " is-active" : ""}${isChat ? "" : " is-contact"}`);
      row.type = "button";
      const text = el("span");
      text.append(el("span", "soc-row-name", displayName(friend)), el("span", "soc-row-preview", isChat ? previewText(friend) : "Start a chat"));
      const meta = el("span", "soc-row-meta");
      if (isChat && friend.last_message?.created_at) meta.appendChild(el("span", "", formatTime(friend.last_message.created_at)));
      if (Number(friend.unread) > 0) meta.appendChild(el("span", "soc-unread", String(friend.unread)));
      else if (friend.pinned_at) meta.appendChild(icon(PIN_PATH, "soc-pin-icon"));
      row.append(avatarNode(friend), text, meta);
      row.addEventListener("click", (event) => {
        if (suppressRowClick) { event.preventDefault(); event.stopPropagation(); return; }
        chooseFriend(friend.friendship_id);
      });
      if (isChat) {
        // Press and hold (or right-click) a chat: pin it or delete it.
        let timer = 0;
        row.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            suppressRowClick = true;
            document.addEventListener("pointerup", () => setTimeout(() => { suppressRowClick = false; }, 60), { once: true });
            showRowMenu(friend, row);
          }, 500);
        });
        ["pointerup", "pointerleave", "pointercancel"].forEach((name) => row.addEventListener(name, () => clearTimeout(timer)));
        row.addEventListener("contextmenu", (event) => { event.preventDefault(); showRowMenu(friend, row); });
      }
      return row;
    }

    function renderSidebar() {
      const overview = state.overview;
      els.lists.replaceChildren();
      if (!overview?.profile) return;

      if (state.share) {
        els.banner.classList.remove("hidden");
        els.banner.replaceChildren(el("span", "", `Choose a friend to send “${state.share.title}” to.`));
        const cancel = el("button", "", "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", () => { state.share = null; renderSidebar(); });
        els.banner.appendChild(document.createElement("br"));
        els.banner.appendChild(cancel);
      } else {
        els.banner.classList.add("hidden");
      }

      if (overview.incoming.length) {
        els.lists.appendChild(sectionTitle("Friend requests"));
        overview.incoming.forEach((item) => els.lists.appendChild(requestRow(item, [
          { label: "Accept", className: "is-primary", run: () => rpc("social_respond_request", { p_friendship_id: item.friendship_id, p_action: "accept" }) },
          { label: "Decline", run: () => rpc("social_respond_request", { p_friendship_id: item.friendship_id, p_action: "decline" }) },
          { label: "Block", className: "is-danger", run: () => rpc("social_respond_request", { p_friendship_id: item.friendship_id, p_action: "block" }) }
        ])));
      }

      // A chat box exists only while there is something in it (or you pinned it), like
      // Telegram. Friends without a chat are listed separately; tap one to start.
      const hasChat = (friend) => friend.last_message || friend.pinned_at || Number(friend.unread) > 0;
      const chats = overview.friends.filter(hasChat);
      const contacts = overview.friends.filter((friend) => !hasChat(friend));
      if (chats.length) {
        els.lists.appendChild(sectionTitle("Chats"));
        chats.forEach((friend) => els.lists.appendChild(friendRow(friend, true)));
      }
      if (contacts.length || !overview.friends.length) {
        els.lists.appendChild(sectionTitle("Friends"));
        if (!overview.friends.length) els.lists.appendChild(el("p", "soc-note", "No friends yet. Find someone by username above."));
        contacts.forEach((friend) => els.lists.appendChild(friendRow(friend, false)));
      }

      if (overview.outgoing.length) {
        els.lists.appendChild(sectionTitle("Sent requests"));
        overview.outgoing.forEach((item) => els.lists.appendChild(requestRow(item, [
          { label: "Cancel request", run: () => rpc("social_cancel_request", { p_friendship_id: item.friendship_id }) }
        ])));
      }

      if (overview.blocked.length) {
        const details = el("details", "soc-blocked");
        details.appendChild(el("summary", "", `Blocked (${overview.blocked.length})`));
        overview.blocked.forEach((item) => details.appendChild(requestRow(item, [
          { label: "Unblock", run: () => rpc("social_unblock", { p_friendship_id: item.friendship_id }) }
        ])));
        els.lists.appendChild(details);
      }
    }

    function updateMe() {
      const profile = state.overview?.profile;
      els.me.hidden = !profile;
      if (!profile) return;
      const me = { ...profile, user_id: state.userId };
      paintAvatar(els.meAvatar, me);
      els.meName.textContent = displayName(me);
    }

    // ----------------------------------------------------- rendering: video
    function normaliseCard(raw) {
      if (!raw || typeof raw !== "object") return null;
      const url = httpUrl(raw.url);
      if (!url) return null;
      const duration = Number(raw.durationSeconds);
      const data = typeof raw.thumbnailData === "string" && raw.thumbnailData.length <= 40000 && DATA_IMAGE.test(raw.thumbnailData) ? raw.thumbnailData : "";
      return {
        title: String(raw.title || "Video").slice(0, 300),
        url,
        canonicalUrl: httpUrl(raw.canonicalUrl) || url,
        thumbnailData: data,
        thumbnail: httpUrl(raw.thumbnail, true),
        source: String(raw.source || "").slice(0, 120),
        durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
        qualityLabel: /^(?:[248]K|[1-9]\d{2,3}p\d{0,2})$/i.test(String(raw.qualityLabel || "")) ? String(raw.qualityLabel).toUpperCase() : ""
      };
    }

    // Cards carry their own small preview picture, so nothing is fetched from the
    // video's website just to display a message. Older cards that only have a
    // https address fall back to that (or to the page's own preview).
    function fillThumbnail(container, card) {
      container.textContent = "🎬";
      const show = (source, allowResolve) => {
        const image = new Image();
        image.alt = "";
        image.decoding = "async";
        image.referrerPolicy = "no-referrer";
        image.addEventListener("load", () => {
          container.querySelectorAll("img").forEach((node) => node.remove());
          [...container.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).forEach((node) => node.remove());
          container.prepend(image);
          if (!source.startsWith("data:")) thumbnailCache.set(card.url, source);
        });
        image.addEventListener("error", () => { if (allowResolve) resolveFromPage(); });
        image.src = source;
      };
      const resolveFromPage = async () => {
        const reply = await runtimeMessage({ type: "tissuebox-alt-thumbnail", url: card.url });
        const resolved = httpUrl(reply?.thumbnail, true);
        if (resolved) show(resolved, false);
      };
      if (card.thumbnailData) show(card.thumbnailData, false);
      else if (thumbnailCache.get(card.url)) show(thumbnailCache.get(card.url), false);
      else if (card.thumbnail) show(card.thumbnail, true);
      else resolveFromPage();
    }

    function isSaved(card) {
      return B.favorites().some((favorite) => favorite.url === card.url || (favorite.canonicalUrl || favorite.url) === card.canonicalUrl);
    }

    // A message card behaves like a card in the library: the whole card opens the
    // video. Only a card you RECEIVED gets a small save button; your own sent cards
    // have nothing extra on them.
    function buildVideoCard(card, mine) {
      const box = el("div", "soc-video");
      box.tabIndex = 0;
      box.setAttribute("role", "link");
      box.setAttribute("aria-label", `Open ${card.title}`);
      const openVideo = () => chrome.tabs.create({ url: card.url });
      box.addEventListener("click", openVideo);
      box.addEventListener("keydown", (event) => {
        if (event.target === box && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openVideo(); }
      });

      const thumb = el("div", "soc-video-thumb");
      fillThumbnail(thumb, card);
      thumb.appendChild(el("span", "soc-play", "▶"));
      const length = formatDuration(card.durationSeconds);
      if (length) thumb.appendChild(el("span", "soc-video-length", length));

      const info = el("div", "soc-video-info");
      info.appendChild(el("span", "soc-video-title", card.title));
      const meta = [card.source, card.qualityLabel].filter(Boolean).join(" · ");
      if (meta) info.appendChild(el("span", "soc-video-source", meta));
      box.append(thumb, info);

      if (!mine) {
        const actions = el("div", "card-actions soc-card-actions");
        const save = el("button", "card-action soc-save");
        save.type = "button";
        const setSaved = (done) => {
          save.replaceChildren(icon(done ? ICON_CHECK : ICON_SAVE));
          save.classList.toggle("is-saved", done);
          save.disabled = false;
          save.title = done ? "Saved · choose another folder" : "Save to my collection";
          save.setAttribute("aria-label", save.title);
        };
        setSaved(isSaved(card));
        save.addEventListener("click", (event) => {
          event.stopPropagation();
          openSaveSheet(card, save, () => setSaved(true));
        });
        actions.appendChild(save);
        thumb.appendChild(actions);
      }
      return box;
    }

    let pendingSave = null;
    let savingCard = false;
    function openSaveSheet(card, trigger, onSaved) {
      pendingSave = { card, trigger, onSaved };
      $("social-save-video-title").textContent = card.title;
      const select = $("social-save-folder");
      select.replaceChildren(new Option("My collection · no folder added", ""));
      B.folders().sort((a,b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
        .forEach(folder => select.add(new Option(folder.name, folder.id)));
      setNote($("social-save-status"), "");
      $("social-save-sheet").classList.remove("hidden");
      els.chat.inert = true;
      els.sideBody.inert = true;
      els.me.inert = true;
      select.focus();
    }
    function closeSaveSheet() {
      if (savingCard) return;
      $("social-save-sheet").classList.add("hidden");
      els.chat.inert = false;
      els.sideBody.inert = false;
      els.me.inert = false;
      pendingSave?.trigger.focus();
      pendingSave = null;
      markRead(state.activeId);
    }
    $("social-save-cancel").addEventListener("click", closeSaveSheet);
    $("social-save-confirm").addEventListener("click", async () => {
      if (!pendingSave || savingCard) return;
      const request = pendingSave;
      savingCard = true;
      $("social-save-confirm").disabled = true;
      $("social-save-cancel").disabled = true;
      $("social-save-folder").disabled = true;
      try {
        const result = await B.saveSharedCard(request.card, $("social-save-folder").value || null);
        request.onSaved();
        setNote(els.chatNote, result.message, "success");
        savingCard = false;
        closeSaveSheet();
      } catch (error) {
        setNote($("social-save-status"), error?.message || "Could not save this video.", "error");
      } finally {
        savingCard = false;
        $("social-save-confirm").disabled = false;
        $("social-save-cancel").disabled = false;
        $("social-save-folder").disabled = false;
      }
    });

    // ----------------------------------------------------- rendering: chat
    // Videos sent in one go share a group_id and are shown as ONE bubble: the cards
    // stacked, with the caption (the text typed with them) joined underneath.
    function buildUnits(list) {
      const units = [];
      for (const message of list) {
        const last = units[units.length - 1];
        if (message.group_id && last && last[0].group_id === message.group_id && last[0].sender_id === message.sender_id) last.push(message);
        else units.push([message]);
      }
      return units;
    }

    function messageNode(unit) {
      const message = unit[unit.length - 1];          // newest message of the unit
      const ids = unit.map((item) => item.id);
      const mine = message.sender_id === state.userId;
      const wrapper = el("div", `soc-msg ${mine ? "is-mine" : "is-theirs"}`);
      wrapper.dataset.messageId = message.id;           // receipts follow the last message
      wrapper.dataset.messageIds = ids.join(" ");
      if (message.group_id) wrapper.dataset.groupId = message.group_id;
      if (message.kind === "video") {
        const parts = unit.map((item) => ({ card: normaliseCard(item.card), mineItem: item.sender_id === state.userId }));
        const caption = [...unit].reverse().map((item) => item.body).find(Boolean) || "";
        const nodes = parts.map(({ card, mineItem }) => (card
          ? buildVideoCard(card, mineItem)
          : el("div", "soc-bubble", "🎬 This video card could not be displayed.")));
        if (nodes.length > 1 || caption) {
          const group = el("div", "soc-with-caption");
          group.append(...nodes);
          if (caption) group.appendChild(el("div", "soc-bubble soc-caption", caption));
          wrapper.appendChild(group);
        } else wrapper.appendChild(nodes[0]);
      } else {
        wrapper.appendChild(el("div", "soc-bubble", message.body || ""));
      }
      const time = el("span", "soc-time", formatTime(message.created_at));
      if (mine) {
        const receipt = el("span", "soc-receipt");
        receipt.setAttribute("role", "img");
        receipt.appendChild(icon(["m2 12 4 4 9-9", "m11 14 2 2 9-9"]));
        paintReceipt(receipt, message);
        time.appendChild(receipt);
      }
      wrapper.appendChild(time);
      wrapper.appendChild(el("span", "soc-select-dot", "✓"));
      wrapper.classList.toggle("is-selected", ids.every((id) => state.selected.has(id)));

      // In selection mode a tap selects instead of opening the video (capture phase,
      // so the card's own click handler never runs).
      wrapper.addEventListener("click", (event) => {
        if (!state.selecting && !suppressClick) return;
        event.preventDefault();
        event.stopPropagation();
        if (suppressClick) { suppressClick = false; return; }
        toggleSelected(ids, wrapper);
      }, true);
      // Telegram-style: press and hold, or right-click, a message to start selecting.
      let holdTimer = 0;
      wrapper.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || state.selecting || event.target.closest(".soc-save")) return;
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
          // The click that follows releasing a long press must not select/open anything;
          // clear the guard right after release so the very next tap works normally.
          suppressClick = true;
          document.addEventListener("pointerup", () => setTimeout(() => { suppressClick = false; }, 60), { once: true });
          enterSelection(ids);
        }, 500);
      });
      ["pointerup", "pointerleave", "pointercancel", "dragstart"].forEach((name) => wrapper.addEventListener(name, () => clearTimeout(holdTimer)));
      wrapper.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        if (!state.selecting) enterSelection(ids);
        else toggleSelected(ids, wrapper);
      });
      return wrapper;
    }

    // ----------------------------------------------- deleting messages / chats
    let suppressClick = false;

    function parseUuidList(value) {
      if (Array.isArray(value)) return value.map(String);
      if (typeof value === "string") return value.replace(/^[{[]|[}\]]$/g, "").split(",").map((part) => part.replace(/"/g, "").trim()).filter(Boolean);
      return [];
    }

    function clearThreadLocally(friendshipId) {
      const entry = state.threads.get(friendshipId);
      if (!entry) return;
      entry.list = [];
      entry.byId.clear();
      entry.hasMore = false;
      state.selected = new Set();
      const friend = friends().find((item) => item.friendship_id === friendshipId);
      if (friend) { friend.last_message = null; friend.unread = 0; }
      if (friendshipId === state.activeId) { renderMessages({ forceBottom: true }); updateSelectionBar(); }
      updateBadge();
      if (dialog.open) renderSidebar();
    }

    function removeLocally(friendshipId, ids) {
      const entry = state.threads.get(friendshipId);
      if (!entry) return;
      const gone = new Set(ids);
      entry.list = entry.list.filter((message) => !gone.has(message.id));
      gone.forEach((id) => { entry.byId.delete(id); state.selected.delete(id); });
      if (friendshipId === state.activeId) { renderMessages({ keepScroll: true }); updateSelectionBar(); }
    }

    function selectedUnitCount() {
      const entry = state.threads.get(state.activeId);
      if (!entry || !state.selected.size) return 0;
      return buildUnits(entry.list).filter((unit) => unit.every((item) => state.selected.has(item.id))).length;
    }

    function updateSelectionBar() {
      els.chat.classList.toggle("is-selecting", state.selecting);
      els.selbar.classList.toggle("hidden", !state.selecting);
      const count = selectedUnitCount();
      els.selCount.textContent = count ? `${count} selected` : "Select messages";
      els.selDelete.disabled = state.selected.size === 0;
    }

    function enterSelection(first) {
      state.selecting = true;
      state.selected = new Set(Array.isArray(first) ? first : first ? [first] : []);
      els.menu.classList.add("hidden");
      updateSelectionBar();
      renderMessages({ keepScroll: true });
    }

    function exitSelection() {
      if (!state.selecting && !state.selected.size) return;
      state.selecting = false;
      state.selected = new Set();
      updateSelectionBar();
      if (state.activeId) renderMessages({ keepScroll: true });
    }

    function toggleSelected(idOrIds, node) {
      const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
      if (ids.every((id) => state.selected.has(id))) ids.forEach((id) => state.selected.delete(id));
      else if (state.selected.size + ids.length > 200) { setNote(els.chatNote, "You can select up to 200 messages at once.", "error"); return; }
      else ids.forEach((id) => state.selected.add(id));
      node?.classList.toggle("is-selected", ids.every((id) => state.selected.has(id)));
      updateSelectionBar();
    }

    // ----------------------------------------------- chat row: pin / delete
    let suppressRowClick = false;
    let rowMenuFriend = null;

    function hideRowMenu() { els.rowMenu.classList.add("hidden"); rowMenuFriend = null; }

    function showRowMenu(friend, row) {
      rowMenuFriend = friend;
      const name = displayName(friend);
      els.rowPin.textContent = friend.pinned_at ? "Unpin from top" : "Pin to top";
      els.rowDelAll.textContent = `Delete for me and ${name}`;
      els.rowMenu.classList.remove("hidden");
      const shell = els.shell.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      const menuHeight = els.rowMenu.offsetHeight;
      const menuWidth = els.rowMenu.offsetWidth;
      let top = rect.bottom - shell.top + 4;
      if (top + menuHeight > shell.height - 8) top = Math.max(8, rect.top - shell.top - menuHeight - 4);
      els.rowMenu.style.top = `${top}px`;
      els.rowMenu.style.left = `${Math.min(Math.max(8, rect.left - shell.left + 20), shell.width - menuWidth - 8)}px`;
      els.rowPin.focus();
    }

    async function togglePin(friend) {
      const pin = !friend.pinned_at;
      try {
        const result = await rpc("social_set_pinned", { p_friendship_id: friend.friendship_id, p_pinned: pin });
        if (result?.code === "too_many") { setNote(els.addMsg, "You can pin up to 5 chats. Unpin one first.", "error"); return; }
        friend.pinned_at = pin ? new Date().toISOString() : null;
        sortFriends();
        renderSidebar();
      } catch (error) {
        setNote(els.addMsg, friendlyError(error), "error");
      }
      await refreshOverview();
    }

    // Deletes a whole chat for you only, or for both people. The chat box disappears
    // from the list (and from the other person's list too when deleted for both).
    async function performClear(friend, forEveryone) {
      await rpc("social_clear_chat", { p_friendship_id: friend.friendship_id, p_for_everyone: forEveryone });
      state.threads.delete(friend.friendship_id);
      friend.last_message = null;
      friend.unread = 0;
      friend.pinned_at = null;
      if (state.activeId === friend.friendship_id) {
        state.activeId = null;
        state.attachments = [];
        state.selecting = false;
        state.selected = new Set();
        updateSelectionBar();
      }
      updateBadge();
      renderAll();
      await refreshOverview();
    }

    async function deleteChatFromList(friend, forEveryone) {
      const name = displayName(friend);
      const choice = await confirmSheet({
        title: forEveryone ? `Delete this chat for you and ${name}?` : "Delete this chat for you?",
        text: forEveryone
          ? "Every message and shared video is erased for both of you and the chat box disappears. This cannot be undone."
          : `Every message is removed from your view only. ${name} keeps their copy.`,
        meLabel: null,
        allLabel: forEveryone ? "Delete for everyone" : "Delete for me"
      });
      if (!choice) return;
      try { await performClear(friend, forEveryone); }
      catch (error) { setNote(els.addMsg, friendlyError(error), "error"); }
    }

    els.rowPin.addEventListener("click", () => { const friend = rowMenuFriend; hideRowMenu(); if (friend) togglePin(friend); });
    els.rowDelMe.addEventListener("click", () => { const friend = rowMenuFriend; hideRowMenu(); if (friend) deleteChatFromList(friend, false); });
    els.rowDelAll.addEventListener("click", () => { const friend = rowMenuFriend; hideRowMenu(); if (friend) deleteChatFromList(friend, true); });
    document.addEventListener("click", (event) => {
      if (suppressRowClick) return; // the click that ends a long press must not close the menu it just opened
      if (!els.rowMenu.classList.contains("hidden") && !event.target.closest("#social-row-menu")) hideRowMenu();
    });
    els.sideBody.addEventListener("scroll", hideRowMenu);

    // Small confirmation sheet with the two Telegram-style choices.
    function confirmSheet({ title, text, meLabel, allLabel }) {
      return new Promise((resolve) => {
        els.sheetTitle.textContent = title;
        els.sheetText.textContent = text;
        els.sheetMe.textContent = meLabel || "";
        els.sheetMe.classList.toggle("hidden", !meLabel);
        els.sheetAll.textContent = allLabel;
        els.sheet.classList.remove("hidden");
        const finish = (value) => {
          els.sheet.classList.add("hidden");
          els.sheetMe.removeEventListener("click", onMe);
          els.sheetAll.removeEventListener("click", onAll);
          els.sheetCancel.removeEventListener("click", onCancel);
          els.sheet.removeEventListener("click", onBackdrop);
          resolve(value);
        };
        const onMe = () => finish("me");
        const onAll = () => finish("all");
        const onCancel = () => finish(null);
        const onBackdrop = (event) => { if (event.target === els.sheet) finish(null); };
        els.sheetMe.addEventListener("click", onMe);
        els.sheetAll.addEventListener("click", onAll);
        els.sheetCancel.addEventListener("click", onCancel);
        els.sheet.addEventListener("click", onBackdrop);
        els.sheetCancel.focus();
      });
    }

    async function deleteSelected() {
      const friend = activeFriend();
      const ids = [...state.selected];
      if (!friend || !ids.length) return;
      const name = displayName(friend);
      const choice = await confirmSheet({
        title: selectedUnitCount() <= 1 ? "Delete this message?" : `Delete ${selectedUnitCount()} messages?`,
        text: "“Delete for everyone” erases them for you and for " + name + ". “Delete for me” only removes them from your view.",
        meLabel: "Delete for me",
        allLabel: `Delete for me and ${name}`
      });
      if (!choice) return;
      els.selDelete.disabled = true;
      try {
        await rpc("social_delete_messages", { p_friendship_id: friend.friendship_id, p_message_ids: ids, p_for_everyone: choice === "all" });
        removeLocally(friend.friendship_id, ids);
        exitSelection();
        await refreshOverview();
      } catch (error) {
        setNote(els.chatNote, friendlyError(error), "error");
        updateSelectionBar();
      }
    }

    async function clearConversation() {
      const friend = activeFriend();
      if (!friend) return;
      const name = displayName(friend);
      els.menu.classList.add("hidden");
      const choice = await confirmSheet({
        title: "Delete this conversation?",
        text: `All messages and shared videos in this chat will be deleted and the chat box disappears. You stay friends with ${name}; use “Remove friend” to end the friendship.`,
        meLabel: "Delete for me",
        allLabel: `Delete for me and ${name}`
      });
      if (!choice) return;
      try { await performClear(friend, choice === "all"); }
      catch (error) { setNote(els.chatNote, friendlyError(error), "error"); }
    }

    function nearBottom() {
      const box = els.messages;
      return box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    }

    function renderMessages({ forceBottom = false, keepScroll = false } = {}) {
      const box = els.messages;
      const previousHeight = box.scrollHeight;
      const previousTop = box.scrollTop;
      const stick = forceBottom || (!keepScroll && nearBottom());
      box.replaceChildren();
      const entry = thread(state.activeId);
      if (entry.hasMore) {
        const more = el("button", "soc-load-more", "Show earlier messages");
        more.type = "button";
        more.addEventListener("click", async () => {
          more.disabled = true;
          try { await loadEarlier(); } catch (error) { setNote(els.chatNote, friendlyError(error), "error"); more.disabled = false; }
        });
        box.appendChild(more);
      }
      if (!entry.list.length && entry.loaded) box.appendChild(el("div", "soc-day", "No messages yet — say hello."));
      let lastDay = "";
      buildUnits(entry.list).forEach((unit) => {
        const day = formatDay(unit[0].created_at);
        if (day !== lastDay) { box.appendChild(el("div", "soc-day", day)); lastDay = day; }
        box.appendChild(messageNode(unit));
      });
      if (stick) box.scrollTop = box.scrollHeight;
      else if (keepScroll) box.scrollTop = previousTop + (box.scrollHeight - previousHeight);
      requestAnimationFrame(() => markRead(state.activeId));
    }

    function appendMessage(message) {
      if (message.friendship_id !== state.activeId) return;
      const box = els.messages;
      if (box.querySelector(`[data-message-ids~="${CSS.escape(message.id)}"]`)) return;
      const stick = nearBottom() || message.sender_id === state.userId;
      const empty = [...box.querySelectorAll(".soc-day")].find((node) => node.textContent.startsWith("No messages yet"));
      if (empty) empty.remove();
      const entry = thread(message.friendship_id);
      const unit = buildUnits(entry.list).find((candidate) => candidate.includes(message)) || [message];
      // Another video of the same send arrives: grow the bubble that already exists.
      const earlier = unit.length > 1 ? box.querySelector(`[data-message-ids~="${CSS.escape(unit[unit.length - 2].id)}"]`) : null;
      if (earlier) {
        earlier.replaceWith(messageNode(unit));
      } else {
        const previous = entry.list[entry.list.indexOf(unit[0]) - 1];
        if (!previous || formatDay(previous.created_at) !== formatDay(unit[0].created_at)) {
          box.appendChild(el("div", "soc-day", formatDay(unit[0].created_at)));
        }
        box.appendChild(messageNode(unit));
      }
      if (stick) box.scrollTop = box.scrollHeight;
      requestAnimationFrame(() => markRead(state.activeId));
    }

    function updateChatHeader() {
      const friend = activeFriend();
      if (!friend) return;
      els.chatName.textContent = displayName(friend);
      els.chatHandle.textContent = friend.display_name ? `@${friend.username}` : "";
      paintAvatar(els.chatAvatar, friend);
    }

    function toggleFriendCard() {
      const friend = activeFriend();
      if (!friend) return;
      if (!els.profileCard.classList.contains("hidden")) { els.profileCard.classList.add("hidden"); return; }
      els.profileCard.replaceChildren();
      const big = avatarNode(friend, "soc-avatar soc-avatar-lg");
      const text = el("div", "soc-profile-card-text");
      text.appendChild(el("strong", "", displayName(friend)));
      if (friend.display_name) text.appendChild(el("span", "soc-handle", `@${friend.username}`));
      text.appendChild(el("p", `soc-bio${friend.bio ? "" : " is-empty"}`, friend.bio || "No bio yet."));
      if (friend.since) text.appendChild(el("small", "", `Friends since ${formatDay(friend.since)}`));
      els.profileCard.append(big, text);
      els.profileCard.classList.remove("hidden");
    }

    // ------------------------------------------------------------- panes
    function showPane(name) {
      // Background refreshes re-render the same pane; only a real change of pane may
      // close the video picker (otherwise it would vanish while you are browsing it).
      const changed = state.pane !== name;
      state.pane = name;
      els.missing.classList.toggle("hidden", name !== "missing");
      els.profile.classList.toggle("hidden", name !== "profile");
      els.empty.classList.toggle("hidden", name !== "empty");
      els.chat.classList.toggle("hidden", name !== "chat");
      if (name !== "chat") els.profileCard.classList.add("hidden");
      if (changed) closePicker();
      // On narrow windows the sidebar and the main pane are shown one at a time.
      els.shell.classList.toggle("is-chat", name === "chat" || name === "profile" || name === "missing");
    }

    // The toolbar badge, profile photos and message deletion need functions added in
    // newer versions of the Supabase script. If one is missing, say so plainly instead
    // of letting those features fail silently.
    async function checkSchema() {
      try { await rpc("social_unread_count"); await rpc("social_read_preferences"); state.outdated = false; }
      catch (error) { state.outdated = isSetupMissing(error); }
      els.outdated.classList.toggle("hidden", !state.outdated || state.missing);
    }

    function renderAll() {
      els.outdated.classList.toggle("hidden", !state.outdated || state.missing);
      const profile = state.overview?.profile;
      if (state.missing) {
        els.sideBody.classList.add("hidden");
        els.me.hidden = true;
        showPane("missing");
        return;
      }
      els.sideBody.classList.toggle("hidden", !profile);
      if (!state.overview) { showPane("empty"); return; }
      updateMe();
      if (!profile || state.editingProfile) {
        if (els.profile.classList.contains("hidden")) fillProfileForm();
        showPane("profile");
        return;
      }
      renderSidebar();
      if (state.activeId && activeFriend()) { updateChatHeader(); showPane("chat"); }
      else showPane("empty");
    }

    async function chooseFriend(friendshipId) {
      const switching = state.activeId !== friendshipId;
      state.activeId = friendshipId;
      const friend = activeFriend();
      if (!friend) return;
      if (switching && !state.share) { state.attachments = []; }
      if (switching) { state.selecting = false; state.selected = new Set(); updateSelectionBar(); }
      updateChatHeader();
      els.menu.classList.add("hidden");
      setNote(els.chatNote, "");
      showPane("chat");
      renderSidebar();
      const entry = thread(friendshipId);
      if (entry.loaded) renderMessages({ forceBottom: true });
      else els.messages.replaceChildren(el("div", "soc-day", "Loading…"));
      if (state.share) {
        const favorite = state.share;
        state.share = null;
        state.attachments = [];
        addAttachment(favorite);
        renderSidebar();
      } else {
        renderAttachments();
      }
      try {
        await loadLatest(friendshipId);
        if (state.activeId === friendshipId) { renderMessages({ forceBottom: true }); markRead(friendshipId); renderSidebar(); }
      } catch (error) {
        setNote(els.chatNote, friendlyError(error), "error");
      }
      els.text.focus();
      schedulePolls();
    }

    function closeChat() {
      state.activeId = null;
      state.attachments = [];
      state.selecting = false;
      state.selected = new Set();
      els.sheet.classList.add("hidden");
      updateSelectionBar();
      renderAttachments();
      if (dialog.open) renderAll();
    }

    // ------------------------------------------------------ video attachments
    // The card sent to a friend carries a small (~15 KB) preview picture made from
    // the cover already in your library, so it shows for them exactly as it does
    // for you. Only title, link, preview, source and length are sent.
    const PREVIEW_SIZES = [[320, 180], [256, 144], [192, 108]];

    // A cover may live as a data/blob URL (local, instant) or only as a web address.
    // Web addresses are downloaded by the background worker with the same method
    // used when a video is saved (page referrer hint, cookies or none), because many
    // sites refuse a plain request from an extension page.
    async function localImageSource(source, pageUrl) {
      if (/^(?:data|blob):/i.test(source)) return source;
      if (!/^https?:/i.test(source)) return "";
      const reply = await Promise.race([runtimeMessage({ type: "tissuebox-image-data", url: source, pageUrl }), timeout(12000)]);
      return typeof reply?.data === "string" ? reply.data : "";
    }

    async function toPreview(source, pageUrl) {
      try {
        const local = await localImageSource(source, pageUrl);
        if (!local) return "";
        const blob = await Promise.race([sourceToBlob(local), timeout(9000)]);
        if (!blob) return "";
        return await imageToDataUrl(blob, { sizes: PREVIEW_SIZES, maxBytes: 30000 });
      } catch (_) { return ""; }
    }

    // Last resort so a card is never a blank box: a clean cover made from the title.
    function titleCover(favorite) {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const context = canvas.getContext("2d");
      let hash = 0;
      for (const character of String(favorite.title || favorite.url)) hash = (hash * 31 + character.charCodeAt(0)) % 360;
      const gradient = context.createLinearGradient(0, 0, 320, 180);
      gradient.addColorStop(0, `hsl(${hash} 55% 42%)`);
      gradient.addColorStop(1, `hsl(${(hash + 50) % 360} 60% 24%)`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, 320, 180);
      context.fillStyle = "rgba(255,255,255,.95)";
      context.font = "600 21px system-ui, -apple-system, 'Segoe UI', sans-serif";
      context.textBaseline = "top";
      const words = String(favorite.title || "Video").split(/\s+/);
      const lines = [];
      let line = "";
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (context.measureText(next).width > 272 && line) { lines.push(line); line = word; } else line = next;
        if (lines.length === 3) break;
      }
      if (lines.length < 3 && line) lines.push(line);
      if (lines.length === 3 && words.join(" ").length > lines.join(" ").length) lines[2] = `${lines[2].replace(/.{1}$/, "")}…`;
      lines.slice(0, 3).forEach((text, index) => context.fillText(text, 24, 28 + index * 28, 272));
      context.fillStyle = "rgba(255,255,255,.7)";
      context.font = "500 13px system-ui, -apple-system, 'Segoe UI', sans-serif";
      context.fillText(String(favorite.source || "").slice(0, 40), 24, 146);
      return canvas.toDataURL("image/jpeg", 0.8);
    }

    async function buildCardPayload(favorite) {
      const card = {
        title: String(favorite.title || "Video").slice(0, 300),
        url: favorite.url,
        canonicalUrl: favorite.canonicalUrl || favorite.url,
        source: favorite.source || "",
        durationSeconds: favorite.durationSeconds || null,
        qualityLabel: favorite.qualityLabel || ""
      };
      let data = "";
      for (const source of await B.coverCandidates(favorite)) {
        data = await toPreview(source, favorite.url);
        if (data) break;
      }
      if (!data) {
        // The page's own public preview (og:image), then download that like any cover.
        const reply = await Promise.race([runtimeMessage({ type: "tissuebox-alt-thumbnail", url: favorite.url }), timeout(7000)]);
        const remote = httpUrl(reply?.thumbnail, true);
        if (remote) data = await toPreview(remote, favorite.url);
      }
      let placeholder = false;
      if (!data) { data = titleCover(favorite); placeholder = true; }
      card.thumbnailData = data;
      return { card, placeholder };
    }

    function renderAttachments() {
      els.text.placeholder = state.attachments.length ? "Add a caption…" : "Write a message…";
      els.attach.replaceChildren();
      els.attach.classList.toggle("hidden", !state.attachments.length);
      state.attachments.forEach((attachment) => {
        const chip = el("div", "soc-chip-attach");
        const thumb = el("span", "soc-attach-thumb", "🎬");
        const text = el("span", "soc-attach-text");
        text.append(attachment.favorite.title);
        text.appendChild(el("small", "", !attachment.card ? "Preparing…" : attachment.placeholder ? "Ready · no cover found, using a title card" : "Ready"));
        const remove = el("button", "soc-mini", "✕");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${attachment.favorite.title}`);
        remove.addEventListener("click", () => {
          state.attachments = state.attachments.filter((item) => item !== attachment);
          renderAttachments();
        });
        chip.append(thumb, text, remove);
        els.attach.appendChild(chip);
        B.loadCover(attachment.favorite.id, thumb);
      });
    }

    async function addAttachment(favorite) {
      if (state.attachments.some((item) => item.favorite.id === favorite.id)) return;
      if (state.attachments.length >= MAX_ATTACHMENTS) return;
      setNote(els.chatNote, "");
      const attachment = { favorite, card: null };
      state.attachments.push(attachment);
      renderAttachments();
      try {
        const built = await buildCardPayload(favorite);
        attachment.card = built.card;
        attachment.placeholder = built.placeholder;
      } catch (_) {
        attachment.card = { title: favorite.title, url: favorite.url, canonicalUrl: favorite.canonicalUrl || favorite.url, source: favorite.source || "" };
        attachment.placeholder = true;
      }
      if (state.attachments.includes(attachment)) renderAttachments();
    }

    async function sendCurrent() {
      const friend = activeFriend();
      if (!friend) return;
      const text = els.text.value.trim();
      const attachments = state.attachments.slice();
      if (!text && !attachments.length) return;
      if (attachments.length && text.length > 1000) { setNote(els.chatNote, "A caption can be up to 1000 characters.", "error"); return; }
      if (attachments.some((item) => !item.card)) { setNote(els.chatNote, "Still preparing the video. Try again in a moment.", "error"); return; }
      els.send.disabled = true;
      setNote(els.chatNote, "");
      try {
        // Text typed together with videos travels with them: it is stored on the last video
        // and, with several videos, they all share one group id, so everything shows as one bubble.
        const groupId = attachments.length > 1 && globalThis.crypto?.randomUUID ? crypto.randomUUID() : null;
        for (const [index, attachment] of attachments.entries()) {
          const caption = text && index === attachments.length - 1 ? text : null;
          const message = await rpc("social_send_message", { p_friendship_id: friend.friendship_id, p_kind: "video", p_card: attachment.card, p_body: caption, p_group_id: groupId });
          if (caption) els.text.value = "";
          state.attachments = state.attachments.filter((item) => item !== attachment);
          renderAttachments();
          const added = ingest(message);
          if (added) { appendMessage(added); touchFriendPreview(added, false); }
          if (attachment.card.thumbnailData && !normaliseMessage(message)?.card?.thumbnailData) {
            setNote(els.chatNote, "Covers are not being saved. Re-run the updated SUPABASE_SOCIAL_SETUP.sql in Supabase (it keeps all your data).", "error");
          }
        }
        if (text && !attachments.length) {
          const message = await rpc("social_send_message", { p_friendship_id: friend.friendship_id, p_kind: "text", p_body: text });
          els.text.value = "";
          const added = ingest(message);
          if (added) { appendMessage(added); touchFriendPreview(added, false); }
        }
        renderSidebar();
      } catch (error) {
        setNote(els.chatNote, friendlyError(error), "error");
        if (error?.message === "not_friends") scheduleOverviewRefresh();
      } finally {
        els.send.disabled = false;
        els.text.focus();
      }
    }

    // ------------------------------------------------------------ picker
    // Browse the whole collection: search + folder tabs + endless scrolling, and
    // select several videos at once.
    function pickerFolderMembership() {
      const folders = B.folders();
      const inAnyFolder = new Set(folders.flatMap((folder) => folder.favoriteIds));
      return { folders, inAnyFolder };
    }

    function computePickerItems() {
      const query = els.pickerSearch.value.trim().toLocaleLowerCase();
      const { folders, inAnyFolder } = pickerFolderMembership();
      let items = B.favorites().slice().sort((a, b) => String(b.addedAt || "").localeCompare(String(a.addedAt || "")));
      if (picker.folderId === "none") items = items.filter((favorite) => !inAnyFolder.has(favorite.id));
      else if (picker.folderId !== "all") {
        const folder = folders.find((item) => item.id === picker.folderId);
        const ids = new Set(folder?.favoriteIds || []);
        items = items.filter((favorite) => ids.has(favorite.id));
      }
      if (query) {
        items = items.filter((favorite) => String(favorite.title).toLocaleLowerCase().includes(query)
          || String(favorite.source).toLocaleLowerCase().includes(query));
      }
      return items;
    }

    function renderPickerFolders() {
      const favorites = B.favorites();
      const { folders, inAnyFolder } = pickerFolderMembership();
      const known = new Set(favorites.map((favorite) => favorite.id));
      const chips = [{ id: "all", label: "All", count: favorites.length }];
      const none = favorites.filter((favorite) => !inAnyFolder.has(favorite.id)).length;
      if (folders.length && none) chips.push({ id: "none", label: "Uncategorized", count: none });
      folders.forEach((folder) => chips.push({ id: folder.id, label: folder.name, count: folder.favoriteIds.filter((id) => known.has(id)).length }));
      if (!chips.some((chip) => chip.id === picker.folderId)) picker.folderId = "all";
      els.pickerFolders.replaceChildren(...chips.map((chip) => {
        const button = el("button", `soc-chip${chip.id === picker.folderId ? " is-active" : ""}`);
        button.type = "button";
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", String(chip.id === picker.folderId));
        button.append(el("span", "", chip.label), el("b", "", String(chip.count)));
        button.addEventListener("click", () => { picker.folderId = chip.id; renderPicker(); });
        return button;
      }));
    }

    function updatePickerFooter() {
      const count = picker.selected.size;
      els.pickerSelected.textContent = count ? `${count} selected${count >= MAX_ATTACHMENTS ? " (max)" : ""}` : "None selected";
      els.pickerDone.disabled = count === 0;
      els.pickerDone.textContent = count > 1 ? `Add ${count} videos` : "Add to message";
      els.pickerClear.classList.toggle("hidden", count === 0);
    }

    function pickerCard(favorite) {
      const button = el("button", `soc-pick-card${picker.selected.has(favorite.id) ? " is-selected" : ""}`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(picker.selected.has(favorite.id)));
      const thumb = el("span", "soc-pick-thumb");
      thumb.dataset.favoriteId = favorite.id;
      thumb.appendChild(el("span", "soc-pick-check", "✓"));
      const length = formatDuration(favorite.durationSeconds);
      if (length) thumb.appendChild(el("span", "soc-video-length", length));
      button.append(thumb, el("span", "soc-pick-title", favorite.title), el("span", "soc-pick-source", favorite.source || ""));
      button.addEventListener("click", () => {
        if (picker.selected.has(favorite.id)) picker.selected.delete(favorite.id);
        else if (picker.selected.size >= MAX_ATTACHMENTS) { els.pickerCount.textContent = `You can send up to ${MAX_ATTACHMENTS} videos at once.`; return; }
        else picker.selected.set(favorite.id, favorite);
        button.classList.toggle("is-selected", picker.selected.has(favorite.id));
        button.setAttribute("aria-pressed", String(picker.selected.has(favorite.id)));
        updatePickerFooter();
      });
      if (picker.coverObserver) picker.coverObserver.observe(thumb);
      else B.loadCover(favorite.id, thumb);
      return button;
    }

    function renderPickerBatch() {
      const next = picker.items.slice(picker.rendered, picker.rendered + PICKER_BATCH);
      if (!next.length) return;
      els.pickerGrid.append(...next.map(pickerCard));
      picker.rendered += next.length;
    }

    function renderPicker() {
      renderPickerFolders();
      picker.items = computePickerItems();
      picker.rendered = 0;
      els.pickerGrid.replaceChildren();
      const query = els.pickerSearch.value.trim();
      els.pickerCount.textContent = picker.items.length
        ? `${picker.items.length} video${picker.items.length === 1 ? "" : "s"}${query ? ` matching “${query}”` : ""}`
        : (query ? `No videos match “${query}”.` : "No videos here yet.");
      els.pickerScroll.scrollTop = 0;
      renderPickerBatch();
      updatePickerFooter();
    }

    function openPicker() {
      picker.selected = new Map(state.attachments.map((item) => [item.favorite.id, item.favorite]));
      picker.folderId = "all";
      els.pickerSearch.value = "";
      picker.coverObserver?.disconnect();
      picker.sentinelObserver?.disconnect();
      picker.coverObserver = null;
      picker.sentinelObserver = null;
      if (typeof IntersectionObserver === "function") {
        picker.coverObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          picker.coverObserver.unobserve(entry.target);
          B.loadCover(entry.target.dataset.favoriteId, entry.target);
        }), { root: els.pickerScroll, rootMargin: "240px 0px" });
        picker.sentinelObserver = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting) && picker.rendered < picker.items.length) renderPickerBatch();
        }, { root: els.pickerScroll, rootMargin: "320px 0px" });
        picker.sentinelObserver.observe(els.pickerSentinel);
      }
      els.picker.classList.remove("hidden");
      renderPicker();
      els.pickerSearch.focus();
    }

    function closePicker() {
      els.picker.classList.add("hidden");
      picker.coverObserver?.disconnect();
      picker.sentinelObserver?.disconnect();
    }

    function confirmPicker() {
      const chosen = [...picker.selected.values()];
      state.attachments = state.attachments.filter((item) => picker.selected.has(item.favorite.id));
      closePicker();
      chosen.forEach((favorite) => addAttachment(favorite));
      renderAttachments();
      els.text.focus();
    }

    // ------------------------------------------------------- find friends
    async function findUser(rawName) {
      const name = String(rawName || "").trim().replace(/^@/, "").toLowerCase();
      els.find.classList.add("hidden");
      if (!name) { setNote(els.addMsg, ""); return; }
      if (!USERNAME_PATTERN.test(name)) { setNote(els.addMsg, "Usernames use 3–20 letters, numbers or underscores.", "error"); return; }
      setNote(els.addMsg, "Searching…");
      try {
        const result = await rpc("social_find_user", { p_username: name });
        setNote(els.addMsg, "");
        if (result?.code === "no_profile") { setNote(els.addMsg, "Create your own profile first.", "error"); return; }
        if (!result?.found) { setNote(els.addMsg, `No one is using @${name}.`, "error"); return; }
        renderFindResult(result);
      } catch (error) {
        setNote(els.addMsg, friendlyError(error), "error");
      }
    }

    function renderFindResult(result) {
      const row = els.find;
      row.replaceChildren();
      row.classList.remove("hidden");
      const label = el("span", "soc-grow");
      label.appendChild(el("strong", "", `@${result.username}`));
      const status = {
        self: "That's you.", friends: "Already friends", pending_out: "Request already sent",
        pending_in: "Wants to be your friend", blocked_by_me: "You blocked this person. Unblock from the list below.", none: ""
      }[result.relation] || "";
      if (status) label.appendChild(el("small", "", status));
      row.append(avatarNode({ username: result.username }), label);
      const addButton = (text, run) => {
        const button = el("button", "soc-mini is-primary", text);
        button.type = "button";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try { await run(); } catch (error) { setNote(els.addMsg, friendlyError(error), "error"); button.disabled = false; }
        });
        row.appendChild(button);
      };
      if (result.relation === "none") addButton("Send request", () => sendRequest(result.username));
      if (result.relation === "pending_in") addButton("Accept", () => sendRequest(result.username));
    }

    const REQUEST_TEXT = {
      sent: (name) => [`Friend request sent to @${name}.`, "success"],
      accepted: (name) => [`You are now friends with @${name}.`, "success"],
      already_friends: (name) => [`You and @${name} are already friends.`, ""],
      already_pending: (name) => [`You already asked @${name}. Waiting for their answer.`, ""],
      not_found: (name) => [`No one is using @${name}.`, "error"],
      self: () => ["That's your own username.", "error"],
      you_blocked: (name) => [`You blocked @${name}. Unblock them first.`, "error"],
      too_many_pending: () => ["You have too many unanswered requests. Wait for some answers first.", "error"],
      no_profile: () => ["Create your own profile first.", "error"]
    };

    async function sendRequest(name) {
      const result = await rpc("social_send_request", { p_username: name });
      const [message, type] = (REQUEST_TEXT[result?.code] || (() => ["Done.", ""]))(name);
      setNote(els.addMsg, message, type);
      els.find.classList.add("hidden");
      if (type !== "error") els.addInput.value = "";
      await refreshOverview();
    }

    // ------------------------------------------------------------ profile
    const PROFILE_TEXT = {
      invalid: "Use 3–20 lowercase letters, numbers or underscores.",
      reserved: "That name is reserved. Please pick another.",
      taken: "That username is already taken.",
      cooldown: "You changed your username recently. You can change it again after 7 days.",
      invalid_name: "That name is too long (30 characters at most).",
      invalid_bio: "That bio is too long (160 characters at most).",
      invalid_avatar: "That photo could not be used. Try a different one."
    };

    function paintProfileAvatar() {
      const profile = state.overview?.profile;
      const person = { username: els.usernameInput.value || profile?.username || "", display_name: els.nameInput.value || profile?.display_name };
      els.avatarPreview.textContent = "";
      els.avatarPreview.style.background = "";
      els.avatarPreview.classList.remove("has-photo");
      let data = "";
      if (typeof state.pendingAvatar === "string") data = state.pendingAvatar;
      else if (state.pendingAvatar === undefined && Number(profile?.avatar_rev) > 0) {
        const cached = avatarCache.get(state.userId);
        if (cached?.rev === Number(profile.avatar_rev)) data = cached.data;
      }
      if (data) {
        const image = new Image();
        image.alt = "";
        image.src = data;
        els.avatarPreview.appendChild(image);
        els.avatarPreview.classList.add("has-photo");
      } else {
        paintAvatar(els.avatarPreview, { ...person, avatar_rev: 0 });
      }
      els.avatarRemove.classList.toggle("hidden", !data);
    }

    function fillProfileForm() {
      const profile = state.overview?.profile;
      state.pendingAvatar = undefined;
      els.profileTitle.textContent = profile ? "Edit your profile" : "Create your profile";
      els.usernameInput.value = profile?.username || "";
      els.nameInput.value = profile?.display_name || "";
      els.bioInput.value = profile?.bio || "";
      els.bioCount.textContent = `${els.bioInput.value.length} / 160`;
      els.profileCancel.classList.toggle("hidden", !profile);
      setNote(els.profileMsg, "");
      paintProfileAvatar();
    }

    async function saveProfile(event) {
      event.preventDefault();
      const profile = state.overview?.profile;
      const username = els.usernameInput.value.trim().replace(/^@/, "").toLowerCase();
      if (!USERNAME_PATTERN.test(username)) { setNote(els.profileMsg, PROFILE_TEXT.invalid, "error"); return; }
      els.profileSave.disabled = true;
      setNote(els.profileMsg, "");
      try {
        if (!profile || username !== profile.username) {
          const result = await rpc("social_set_username", { p_username: username });
          if (!result?.ok) { setNote(els.profileMsg, PROFILE_TEXT[result?.code] || "Could not save that username.", "error"); return; }
        }
        const pending = state.pendingAvatar;
        const result = await rpc("social_update_profile", {
          p_display_name: els.nameInput.value.trim(),
          p_bio: els.bioInput.value.trim(),
          p_avatar: typeof pending === "string" && pending ? pending : null,
          p_clear_avatar: pending === ""
        });
        if (!result?.ok) { setNote(els.profileMsg, PROFILE_TEXT[result?.code] || "Could not save your profile.", "error"); await refreshOverview(); return; }
        state.editingProfile = false;
        await refreshOverview();
        ensureRealtime();
      } catch (error) {
        setNote(els.profileMsg, friendlyError(error), "error");
      } finally {
        els.profileSave.disabled = false;
      }
    }

    async function chooseAvatarFile() {
      const file = els.avatarFile.files?.[0];
      els.avatarFile.value = "";
      if (!file) return;
      if (!/^image\//.test(file.type)) { setNote(els.profileMsg, "Please choose an image file.", "error"); return; }
      if (file.size > 20 * 1024 * 1024) { setNote(els.profileMsg, "That image is too large (20 MB at most).", "error"); return; }
      try {
        const data = await imageToDataUrl(file, { sizes: [[192, 192], [160, 160], [128, 128]], qualities: [0.85, 0.72, 0.6, 0.48], maxBytes: 34000 });
        if (!data) throw new Error("too large");
        state.pendingAvatar = data;
        setNote(els.profileMsg, "");
        paintProfileAvatar();
      } catch (_) {
        setNote(els.profileMsg, PROFILE_TEXT.invalid_avatar, "error");
      }
    }

    // ---------------------------------------------------------- realtime
    // Minimal Supabase Realtime (Phoenix protocol v1) client for postgres_changes.
    function createRealtime() {
      const base = B.supabaseUrl.replace(/^http/i, "ws");
      const topic = "realtime:tissuebox-social";
      let socket = null;
      let heartbeat = 0;
      let tokenTimer = 0;
      let retryTimer = 0;
      let attempts = 0;
      let joinedAt = 0;
      let reference = 0;
      let closed = false;

      const push = (target, event, payload) => {
        if (socket?.readyState !== WebSocket.OPEN) return;
        reference += 1;
        socket.send(JSON.stringify({ topic: target, event, payload, ref: String(reference), join_ref: "1" }));
      };

      const scheduleRetry = () => {
        if (closed) return;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(open, Math.min(30000, 1000 * 2 ** Math.min(attempts, 5)));
        attempts += 1;
      };

      async function open() {
        if (closed) return;
        let token = "";
        try { token = (await B.getSession()).accessToken; } catch (_) { return scheduleRetry(); }
        try {
          socket = new WebSocket(`${base}/realtime/v1/websocket?apikey=${encodeURIComponent(B.apiKey)}&vsn=1.0.0`);
        } catch (_) { return scheduleRetry(); }
        socket.addEventListener("open", () => {
          push(topic, "phx_join", {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: "" },
              postgres_changes: [
                { event: "INSERT", schema: "public", table: "social_messages" },
                { event: "UPDATE", schema: "public", table: "social_messages" },
                { event: "INSERT", schema: "public", table: "social_events" },
                { event: "INSERT", schema: "public", table: "social_friendships" },
                { event: "UPDATE", schema: "public", table: "social_friendships" }
              ],
              private: false
            },
            access_token: token
          });
          clearInterval(heartbeat);
          heartbeat = setInterval(() => push("phoenix", "heartbeat", {}), 25000);
          clearInterval(tokenTimer);
          // Keep the channel authorised after Supabase rotates the access token.
          tokenTimer = setInterval(async () => {
            try { push(topic, "access_token", { access_token: (await B.getSession()).accessToken }); } catch (_) { /* next tick */ }
          }, 40 * 60 * 1000);
        });
        socket.addEventListener("message", (event) => {
          let frame = null;
          try { frame = JSON.parse(event.data); } catch (_) { return; }
          if (frame.topic === topic && frame.event === "phx_reply") {
            const ok = frame.payload?.status === "ok";
            setJoined(ok);
            if (ok) joinedAt = Date.now();   // back-off only resets after the link has stayed up a while
            else try { socket.close(); } catch (_) { /* reconnect via close handler */ }
          } else if (frame.event === "postgres_changes") {
            const data = frame.payload?.data;
            if (data) handleRealtimeChange(data);
          } else if (frame.event === "phx_error" || frame.event === "phx_close") {
            setJoined(false);
          }
        });
        socket.addEventListener("close", () => {
          clearInterval(heartbeat);
          clearInterval(tokenTimer);
          setJoined(false);
          if (joinedAt && Date.now() - joinedAt > 15000) attempts = 0;
          joinedAt = 0;
          scheduleRetry();
        });
        socket.addEventListener("error", () => { try { socket.close(); } catch (_) { /* already closed */ } });
      }

      open();
      return {
        close() {
          closed = true;
          clearTimeout(retryTimer);
          clearInterval(heartbeat);
          clearInterval(tokenTimer);
          setJoined(false);
          try { socket?.close(); } catch (_) { /* already closed */ }
        }
      };
    }

    function setJoined(value) {
      if (state.realtimeJoined === value) return;
      state.realtimeJoined = value;
      if (value && dialog.open) { scheduleOverviewRefresh(); pollNewer().catch(() => {}); } // catch up after (re)connecting
      schedulePolls();
    }

    function ensureRealtime() {
      if (state.realtime || !state.started || !state.overview?.profile) return;
      try { state.realtime = createRealtime(); } catch (_) { state.realtime = null; }
    }

    function handleRealtimeChange(change) {
      if (change.table === "social_friendships") { scheduleOverviewRefresh(); return; }
      if (change.table === "social_events" && change.type === "INSERT") {
        // The other person (or another of my devices) deleted messages / a whole chat.
        const note = change.record || {};
        if (note.kind === "chat_cleared") clearThreadLocally(note.friendship_id);
        else if (note.kind === "messages_deleted") removeLocally(note.friendship_id, parseUuidList(note.message_ids));
        scheduleOverviewRefresh();
        if (note.friendship_id === state.activeId) pollNewer().catch(() => {}); // safety net: reconcile with the server
        return;
      }
      if (change.table === "social_messages" && change.type === "UPDATE") {
        // "Delete for everyone" arrives as an update that erases the content.
        const erased = change.record;
        if (erased?.deleted_at && erased.friendship_id && erased.id) {
          removeLocally(erased.friendship_id, [erased.id]);
          scheduleOverviewRefresh();
        } else if (erased?.id && erased.friendship_id) {
          const existing = state.threads.get(erased.friendship_id)?.byId.get(erased.id);
          if (existing) { existing.read_at = erased.read_at; refreshReceipt(erased.id); }
        }
        return;
      }
      if (change.table !== "social_messages" || change.type !== "INSERT") return;
      const record = normaliseMessage(change.record);
      if (!record) return;
      const friend = friends().find((item) => item.friendship_id === record.friendship_id);
      if (!friend) { scheduleOverviewRefresh(); return; }
      const looking = dialog.open && document.visibilityState === "visible" && document.hasFocus() && state.activeId === record.friendship_id;
      const entry = state.threads.get(record.friendship_id);
      const message = entry ? ingest(record) : null;
      const fresh = entry ? Boolean(message) : true;
      if (!fresh) return;
      touchFriendPreview(record, true);
      if (looking && message) { appendMessage(message); if (record.sender_id !== state.userId) markRead(record.friendship_id); }
      updateBadge();
      if (dialog.open) renderSidebar();
    }

    // ------------------------------------------------------------ polling
    // Safety net: realtime delivers instantly; polling covers dropped sockets,
    // sleeping laptops and the (rare) case where the socket cannot connect.
    function schedulePolls() {
      clearTimeout(state.overviewTimer);
      clearTimeout(state.threadTimer);
      if (!state.started) return;
      const overviewDelay = dialog.open ? 15000 : 60000;
      state.overviewTimer = setTimeout(async () => { await refreshOverview(); schedulePolls(); }, overviewDelay);
      if (dialog.open && state.activeId) {
        state.threadTimer = setTimeout(async () => { try { await pollNewer(); } catch (_) { /* retry next tick */ } schedulePolls(); }, state.realtimeJoined ? 30000 : 4000);
      }
    }

    // ------------------------------------------------------------ public
    async function start() {
      if (state.started) return;
      try { state.userId = (await B.getSession()).userId; } catch (_) { return; }
      if (state.started) return;
      state.started = true;
      await loadAvatarCache();
      await refreshOverview();
      checkSchema();
      ensureRealtime();
      schedulePolls();
      // The dedicated Messages tab shows the chat as soon as you are signed in.
      if (B.isChatTab && !state.autoOpened) { state.autoOpened = true; openDialog(); }
    }

    function stop() {
      clearTimeout(state.overviewTimer);
      clearTimeout(state.threadTimer);
      clearTimeout(state.refreshDebounce);
      clearTimeout(state.findTimer);
      state.realtime?.close();
      Object.assign(state, {
        started: false, missing: false, userId: "", overview: null, activeId: null, attachments: [], share: null,
        editingProfile: false, pane: "", outdated: false, realtime: null, realtimeJoined: false, autoOpened: false
      });
      state.threads.clear();
      state.seen.clear();
      state.receiptsEnabled = false;
      state.receiptsReady = false;
      state.prefRevision += 1;
      closeSaveSheet();
      thumbnailCache.clear();
      avatarCache.clear();
      try { chrome.storage.local.remove(AVATAR_CACHE_KEY); } catch (_) { /* nothing cached */ }
      updateBadge({ force: true });
      if (dialog.open) dialog.close();
    }

    async function openDialog() {
      await start();
      if (!state.started) { B.showStatus("Sign in to use messages.", "error"); return; }
      B.setPopupLayout("social");
      if (state.outdated) checkSchema();
      if (!dialog.open) dialog.showModal();
      renderAll();
      refreshOverview();
      schedulePolls();
    }

    async function shareCard(favorite) {
      state.share = favorite;
      await openDialog();
      state.activeId = null;
      renderAll();
    }

    // -------------------------------------------- launch button behaviours
    // Popup: tap opens the chat here; press-and-hold (or right-click) offers
    // "Open in a new tab". Library tab: tapping opens the Messages tab directly.
    let holdTimer = 0;
    let held = false;
    const hideLaunchMenu = () => els.launchMenu.classList.add("hidden");
    const showLaunchMenu = () => { held = true; els.launchMenu.classList.remove("hidden"); els.openTab.focus(); };

    els.button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || B.isFullPageLibrary) return;
      held = false;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(showLaunchMenu, 500);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((name) => els.button.addEventListener(name, () => clearTimeout(holdTimer)));
    els.button.addEventListener("contextmenu", (event) => { if (B.isFullPageLibrary) return; event.preventDefault(); showLaunchMenu(); });
    els.button.addEventListener("click", (event) => {
      if (held) { held = false; event.preventDefault(); return; }
      hideLaunchMenu();
      if (B.isFullPageLibrary) B.openChatTab();
      else openDialog();
    });
    els.openTab.addEventListener("click", () => { hideLaunchMenu(); B.openChatTab(); });
    document.addEventListener("click", (event) => {
      if (!els.launchMenu.classList.contains("hidden") && !event.target.closest(".soc-launch-wrap")) hideLaunchMenu();
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") hideLaunchMenu(); });

    // ------------------------------------------------------------ events
    els.close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("cancel", (event) => { if (B.isChatTab) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      B.restoreLibraryPopupLayout();
      closeSaveSheet();
      closePicker();
      els.sheet.classList.add("hidden");
      hideRowMenu();
      state.selecting = false;
      state.selected = new Set();
      updateSelectionBar();
      els.menu.classList.add("hidden");
      state.share = null;
      state.editingProfile = false;
      schedulePolls();
    });
    els.back.addEventListener("click", () => { state.activeId = null; exitSelection(); renderAll(); });
    els.selectMode.addEventListener("click", () => enterSelection(null));
    els.clearChat.addEventListener("click", clearConversation);
    els.selCancel.addEventListener("click", exitSelection);
    els.selDelete.addEventListener("click", deleteSelected);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Tab" && !$("social-save-sheet").classList.contains("hidden")) {
        const inputs = [...$("social-save-sheet").querySelectorAll("select:not(:disabled),button:not(:disabled)")];
        const first = inputs[0], last = inputs[inputs.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || !inputs.includes(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !inputs.includes(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
      if (event.key !== "Escape") return;
      if (!$("social-save-sheet").classList.contains("hidden")) { event.preventDefault(); closeSaveSheet(); }
      else if (!els.sheet.classList.contains("hidden")) { event.preventDefault(); els.sheetCancel.click(); }
      else if (state.selecting) { event.preventDefault(); exitSelection(); }
    });
    els.who.addEventListener("click", toggleFriendCard);
    els.me.addEventListener("click", () => { state.editingProfile = true; fillProfileForm(); renderAll(); els.nameInput.focus(); });
    els.profileCancel.addEventListener("click", () => { state.editingProfile = false; renderAll(); });
    els.profile.addEventListener("submit", saveProfile);
    els.usernameInput.addEventListener("input", () => { els.usernameInput.value = els.usernameInput.value.toLowerCase().replace(/[^a-z0-9_@]/g, ""); });
    els.bioInput.addEventListener("input", () => { els.bioCount.textContent = `${els.bioInput.value.length} / 160`; });
    els.avatarUpload.addEventListener("click", () => els.avatarFile.click());
    els.avatarFile.addEventListener("change", chooseAvatarFile);
    els.avatarRemove.addEventListener("click", () => { state.pendingAvatar = ""; paintProfileAvatar(); });
    els.addForm.addEventListener("submit", (event) => { event.preventDefault(); findUser(els.addInput.value); });
    els.addInput.addEventListener("input", () => {
      els.find.classList.add("hidden");
      clearTimeout(state.findTimer);
      const name = els.addInput.value.trim().replace(/^@/, "");
      if (name.length >= 3) state.findTimer = setTimeout(() => findUser(name), 600);
      else setNote(els.addMsg, "");
    });
    els.compose.addEventListener("submit", (event) => { event.preventDefault(); sendCurrent(); });
    els.pick.addEventListener("click", openPicker);
    els.pickerBack.addEventListener("click", closePicker);
    els.pickerSearch.addEventListener("input", renderPicker);
    els.pickerClear.addEventListener("click", () => {
      picker.selected.clear();
      els.pickerGrid.querySelectorAll(".soc-pick-card").forEach((card) => { card.classList.remove("is-selected"); card.setAttribute("aria-pressed", "false"); });
      updatePickerFooter();
    });
    els.pickerDone.addEventListener("click", confirmPicker);
    els.menuBtn.addEventListener("click", () => {
      const open = els.menu.classList.toggle("hidden") === false;
      els.menuBtn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (event) => {
      if (!els.menu.classList.contains("hidden") && !event.target.closest(".soc-chat-menu-wrap")) els.menu.classList.add("hidden");
    });

    // Destructive actions ask for a second click instead of a blocking confirm().
    function confirmTwice(button, label, action) {
      button.addEventListener("click", async () => {
        if (button.dataset.armed !== "1") {
          button.dataset.armed = "1";
          button.textContent = "Tap again to confirm";
          clearTimeout(state.confirmTimer);
          state.confirmTimer = setTimeout(() => { button.dataset.armed = ""; button.textContent = label; }, 4000);
          return;
        }
        button.dataset.armed = "";
        button.textContent = label;
        els.menu.classList.add("hidden");
        const friend = activeFriend();
        if (!friend) return;
        try {
          await action(friend);
          state.threads.delete(friend.friendship_id);
          closeChat();
        } catch (error) { setNote(els.chatNote, friendlyError(error), "error"); }
        await refreshOverview();
      });
    }
    confirmTwice(els.removeFriend, "Remove friend", (friend) => rpc("social_remove_friend", { p_friendship_id: friend.friendship_id }));
    confirmTwice(els.blockFriend, "Block", (friend) => rpc("social_block_friend", { p_friendship_id: friend.friendship_id }));

    let readTimer = 0;
    els.messages.addEventListener("scroll", () => {
      clearTimeout(readTimer);
      readTimer = setTimeout(() => markRead(state.activeId), 180);
    }, { passive: true });
    window.addEventListener("focus", () => markRead(state.activeId));
    document.addEventListener("visibilitychange", () => markRead(state.activeId));
    $("social-read-receipts").addEventListener("change", async event => {
      const toggle = event.target;
      const previous = state.receiptsEnabled;
      state.prefRevision += 1;
      state.receiptsSaving = true;
      toggle.disabled = true;
      try {
        const result = await rpc("social_read_preferences", { p_enabled: toggle.checked });
        state.receiptsEnabled = result.read_receipts_enabled === true;
        state.receiptsReady = true;
        toggle.checked = state.receiptsEnabled;
        setNote($("social-receipts-status"), "Saved for your account.", "success");
        refreshReceipts();
      } catch (_) {
        toggle.checked = previous;
        setNote($("social-receipts-status"), "Could not save this setting. Please try again.", "error");
      } finally { toggle.disabled = false; state.receiptsSaving = false; }
    });

    globalThis.TissueBOXSocial = Object.freeze({ start, stop, refreshPreferences, open: openDialog, shareCard, deleteMyData: () => rpc("social_delete_my_data") });
    // The local library can finish opening before this script is evaluated.
    // Cover that startup order as well as popup.js calling start after unlock.
    if (!$("main-content").classList.contains("hidden")) start().catch(() => {});
  }

  // popup.js publishes the bridge during DOMContentLoaded; if it was not ready yet, try once more after load.
  ready(() => {
    if (!globalThis.TissueBOXBridge && document.readyState !== "complete") window.addEventListener("load", boot, { once: true });
    else boot();
  });
})();
