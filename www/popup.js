document.addEventListener("DOMContentLoaded", () => {
  const pageParameters = new URLSearchParams(location.search);
  const IS_FULL_PAGE_LIBRARY = pageParameters.get("view") === "library";
  const IS_CHAT_TAB = pageParameters.get("view") === "chat";
  if (IS_FULL_PAGE_LIBRARY) {
    document.documentElement.classList.add("full-page-library");
    document.title = "TissueBOX Library";
  }
  if (IS_CHAT_TAB) {
    // A dedicated Messages tab: same page and sign-in, but only the chat is shown.
    document.documentElement.classList.add("full-page-library", "chat-tab");
    document.title = "TissueBOX Messages";
  }
  const localVault = globalThis.TissueBOXLocal;
  const LIBRARY_SCOPE = chrome.extension.inIncognitoContext ? "private" : "regular";
  const IS_PRIVATE_LIBRARY = LIBRARY_SCOPE === "private";
  const localStore = chrome.storage.local;
  const sessionStore = chrome.storage.session || chrome.storage.local;
  const LOCAL_SYNC_SESSION_KEY = `${localVault.PREFIX}syncSession:${LIBRARY_SCOPE}`;
  const SUPABASE_URL = "https://yaujdcrmczlubdzglmzg.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Ecx45d3ZilDXdDCyg4IBEA_1wuT8FDJ";
  const PASSWORD_RESET_REDIRECT_URL = chrome.runtime.getURL("reset-password.html");
  const CLOUD_TABLE = "tissuebox_vaults";
  const VIDEO_TABLE = IS_PRIVATE_LIBRARY ? "tissuebox_videos" : "tissuebox_regular_videos";
  const FOLDER_TABLE = IS_PRIVATE_LIBRARY ? "tissuebox_folders" : "tissuebox_regular_folders";
  const FOLDER_VIDEO_TABLE = IS_PRIVATE_LIBRARY ? "tissuebox_folder_videos" : "tissuebox_regular_folder_videos";
  const DEVICE_TABLE = "tissuebox_devices";
  const CLOUD_SESSION_KEY = "tissueboxCloudSession";
  const PERSISTENT_SESSION_KEY = "tissueboxPersistentCloudSession";
  const REMEMBERED_EMAIL_KEY = "tissueboxRememberedEmail";
  const RESET_EMAIL_RETRY_KEY = "tissueboxResetEmailRetryAt";
  const RESET_EMAIL_COOLDOWN_MS = 60 * 1000;
  let resetEmailRetryAt = 0;
  let resetEmailSending = false;
  let resetEmailTimer = null;
  const SECURITY_SETTINGS_KEY = "tissueboxSecuritySettings";
  const LEGACY_MIGRATION_KEY = "tissueboxMigrationV10";
  const LEGACY_FAVORITES_MIGRATION_KEY = "tissueboxLegacyFavoritesMigrated";
  const CARD_COLUMNS_KEY = "tissueboxCardColumns";
  const FULL_PAGE_CARD_COLUMNS_KEY = "tissueboxFullPageCardColumns";
  const DEVICE_ID_KEY = "tissueboxDeviceId";
  const ONBOARDING_KEY = "tissueboxOnboardingV1Complete";
  const LIBRARY_CACHE_PREFIX = "tissueboxLibraryCacheV1:";
  const THUMBNAIL_CACHE_DB = "tissuebox-performance-cache";
  const THUMBNAIL_CACHE_STORE = "thumbnails";
  const TRASH_RETENTION_DAYS = 30;
  const DATABASE_PAGE_SIZE = 500;
  const CARD_RENDER_BATCH_SIZE = 24;
  const UNCATEGORIZED_FOLDER_ID = "__tissuebox_uncategorized__";
  const UNAVAILABLE_FOLDER_ID = "__tissuebox_unavailable__";
  const isSmartFolderId = (id) => id === UNCATEGORIZED_FOLDER_ID || id === UNAVAILABLE_FOLDER_ID;
  const LONG_PRESS_SELECTION_MS = 550;
  const LONG_PRESS_MOVE_TOLERANCE = 10;
  const MAX_CACHED_ACTIVE_ITEMS = 400;
  const MAX_CACHED_TRASH_ITEMS = 120;
  const MAX_CACHED_THUMBNAILS = 96;
  const MAX_CACHED_THUMBNAIL_BYTES = 18 * 1024 * 1024;
  const DEFAULT_SETTINGS = { lockEveryOpen: false, lockOnBrowserRestart: true, floatingButtonEnabled: true, incognitoOnly: true, autoLinkCheck: true };

  const onboarding = document.getElementById("onboarding");
  const onboardingSkip = document.getElementById("onboarding-skip");
  const onboardingBack = document.getElementById("onboarding-back");
  const onboardingNext = document.getElementById("onboarding-next");
  const onboardingPages = [...document.querySelectorAll("[data-onboarding-step]")];
  const onboardingDots = [...document.querySelectorAll(".onboarding-dots span")];
  const onboardingModeOptions = [...document.querySelectorAll("[data-onboarding-mode]")];
  const authBox = document.getElementById("auth-box");
  const privateModeWarning = document.getElementById("private-mode-warning");
  const authForm = document.getElementById("auth-form");
  const authTitle = document.getElementById("auth-title");
  const authHelp = document.getElementById("auth-help");
  const emailInput = document.getElementById("email-input");
  const passwordInput = document.getElementById("password-input");
  const confirmField = document.getElementById("confirm-field");
  const passwordConfirm = document.getElementById("password-confirm");
  const authBtn = document.getElementById("auth-btn");
  const switchAuthBtn = document.getElementById("switch-auth-btn");
  const forgotPasswordBtn = document.getElementById("forgot-password-btn");
  const forgotPasswordDialog = document.getElementById("forgot-password-dialog");
  const forgotPasswordForm = document.getElementById("forgot-password-form");
  const forgotPasswordEmail = document.getElementById("forgot-password-email");
  const forgotPasswordMessage = document.getElementById("forgot-password-message");
  const forgotPasswordSend = document.getElementById("forgot-password-send");
  const forgotPasswordClose = document.getElementById("forgot-password-close");
  const forgotPasswordCancel = document.getElementById("forgot-password-cancel");
  const resetLocalCopyBtn = document.getElementById("reset-local-copy-btn");
  const resetLocalCopyDialog = document.getElementById("reset-local-copy-dialog");
  const resetLocalCopyForm = document.getElementById("reset-local-copy-form");
  const resetLocalCopyClose = document.getElementById("reset-local-copy-close");
  const resetLocalCopyCancel = document.getElementById("reset-local-copy-cancel");
  const resetLocalCopyConfirm = document.getElementById("reset-local-copy-confirm");
  const resetLocalCopyError = document.getElementById("reset-local-copy-error");
  const errorMsg = document.getElementById("error-msg");
  const mainContent = document.getElementById("main-content");
  const addVideoBtn = document.getElementById("add-video-btn");
  const logoutBtn = document.getElementById("logout-btn");
  const trashBtn = document.getElementById("trash-btn");
  const emptyTrashBtn = document.getElementById("empty-trash-btn");
  const backToVideosBtn = document.getElementById("back-to-videos-btn");
  const createFolderBtn = document.getElementById("create-folder-btn");
  const openLibraryBtn = document.getElementById("open-library-btn");
  const accountBtn = document.getElementById("account-btn");
  const pageTitle = document.getElementById("page-title");
  const favoritesList = document.getElementById("favorites-list");
  const favoritesCount = document.getElementById("favorites-count");
  const statusMsg = document.getElementById("status-msg");
  const shortcutHint = document.getElementById("shortcut-hint");
  const searchInput = document.getElementById("search-input");
  const siteFilter = document.getElementById("site-filter");
  const sortSelect = document.getElementById("sort-select");
  const selectCardsBtn = document.getElementById("select-cards-btn");
  const selectionToolbar = document.getElementById("selection-toolbar");
  const selectionCount = document.getElementById("selection-count");
  const selectAllBtn = document.getElementById("select-all-btn");
  const clearSelectionBtn = document.getElementById("clear-selection-btn");
  const bulkAddFolderBtn = document.getElementById("bulk-add-folder-btn");
  const bulkDeleteBtn = document.getElementById("bulk-delete-btn");
  const bulkRestoreBtn = document.getElementById("bulk-restore-btn");
  const bulkRemoveFolderBtn = document.getElementById("bulk-remove-folder-btn");
  const bulkFolderDialog = document.getElementById("bulk-folder-dialog");
  const bulkFolderList = document.getElementById("bulk-folder-list");
  const bulkFolderDescription = document.getElementById("bulk-folder-description");
  const bulkFolderError = document.getElementById("bulk-folder-error");
  const bulkDeleteDialog = document.getElementById("bulk-delete-dialog");
  const bulkDeleteForm = document.getElementById("bulk-delete-form");
  const bulkDeleteDescription = document.getElementById("bulk-delete-description");
  const bulkDeleteError = document.getElementById("bulk-delete-error");
  const accountDialog = document.getElementById("account-dialog");
  const passwordForm = document.getElementById("password-form");
  const accountEmailLabel = document.getElementById("account-email-label");
  const currentPassword = document.getElementById("current-password");
  const newPassword = document.getElementById("new-password");
  const newPasswordConfirm = document.getElementById("new-password-confirm");
  const passwordError = document.getElementById("password-error");
  const askEveryOpen = document.getElementById("ask-every-open");
  const askOnRestart = document.getElementById("ask-on-restart");
  const incognitoOnlyMode = document.getElementById("incognito-only-mode");
  const floatingButtonEnabled = document.getElementById("floating-button-enabled");
  const headerFloatingButtonEnabled = document.getElementById("header-floating-button-enabled");
  const floatingButtonDescription = document.getElementById("floating-button-description");
  const accountDone = document.getElementById("account-done");
  const settingsTabs = [...document.querySelectorAll("[data-settings-tab]")];
  const settingsPanes = [...document.querySelectorAll("[data-settings-pane]")];
  const cardColumnsControl = document.getElementById("card-columns-control");
  const smartFolderShelf = document.getElementById("smart-folder-shelf");
  const panelUncategorized = document.getElementById("panel-uncategorized");
  const panelUncategorizedCount = document.getElementById("panel-uncategorized-count");
  const folderCarousel = document.getElementById("folder-carousel");
  const folderCarouselViewport = document.getElementById("folder-carousel-viewport");
  const folderCarouselList = document.getElementById("folder-carousel-list");
  const folderScrollPrev = document.getElementById("folder-scroll-prev");
  const folderScrollNext = document.getElementById("folder-scroll-next");
  const librarySidebar = document.getElementById("library-sidebar");
  const sidebarAllVideos = document.getElementById("sidebar-all-videos");
  const sidebarTrash = document.getElementById("sidebar-trash");
  const sidebarUncategorized = document.getElementById("sidebar-uncategorized");
  const sidebarUnavailable = document.getElementById("sidebar-unavailable");
  const sidebarUnavailableCount = document.getElementById("sidebar-unavailable-count");
  const panelUnavailable = document.getElementById("panel-unavailable");
  const panelUnavailableCount = document.getElementById("panel-unavailable-count");
  const autoLinkCheck = document.getElementById("auto-link-check");
  const alternativesMarkAvailable = document.getElementById("alternatives-mark-available");
  const sidebarAllCount = document.getElementById("sidebar-all-count");
  const sidebarTrashCount = document.getElementById("sidebar-trash-count");
  const sidebarUncategorizedCount = document.getElementById("sidebar-uncategorized-count");
  const sidebarCreateFolder = document.getElementById("sidebar-create-folder");
  const sidebarFolderList = document.getElementById("sidebar-folder-list");
  const folderDialog = document.getElementById("folder-dialog");
  const folderForm = document.getElementById("folder-form");
  const folderDialogTitle = document.getElementById("folder-dialog-title");
  const folderDialogDescription = document.getElementById("folder-dialog-description");
  const folderDone = document.getElementById("folder-done");
  const folderName = document.getElementById("folder-name");
  const folderError = document.getElementById("folder-error");
  const folderCancel = document.getElementById("folder-cancel");
  const deleteFolderBtn = document.getElementById("delete-folder-btn");
  const renameFolderBtn = document.getElementById("rename-folder-btn");
  const deleteFolderDialog = document.getElementById("delete-folder-dialog");
  const deleteFolderForm = document.getElementById("delete-folder-form");
  const deleteFolderCancel = document.getElementById("delete-folder-cancel");
  const deleteFolderNo = document.getElementById("delete-folder-no");
  const emptyTrashDialog = document.getElementById("empty-trash-dialog");
  const emptyTrashForm = document.getElementById("empty-trash-form");
  const emptyTrashDescription = document.getElementById("empty-trash-description");
  const emptyTrashCancel = document.getElementById("empty-trash-cancel");
  const emptyTrashNo = document.getElementById("empty-trash-no");
  const alternativesDialog = document.getElementById("alternatives-dialog");
  const alternativesTitle = document.getElementById("alternatives-title");
  const alternativesDescription = document.getElementById("alternatives-description");
  const alternativesStatus = document.getElementById("alternatives-status");
  const alternativesResults = document.getElementById("alternatives-results");
  const alternativesLinks = document.getElementById("alternatives-links");
  const alternativesNote = document.getElementById("alternatives-note");
  const alternativesImageLinks = document.getElementById("alternatives-image-links");
  const alternativesMore = document.getElementById("alternatives-more");
  const alternativesManual = document.getElementById("alternatives-manual");
  const alternativesClose = document.getElementById("alternatives-close");
  const alternativesOpenOriginal = document.getElementById("alternatives-open-original");
  let alternativesRequestId = 0;
  const deviceList = document.getElementById("device-list");
  const deviceSessionsDetails = document.getElementById("device-sessions-details");
  const deviceSessionsCount = document.getElementById("device-sessions-count");
  const signOutAllBtn = document.getElementById("sign-out-all-btn");
  const signOutAllDialog = document.getElementById("sign-out-all-dialog");
  const signOutAllForm = document.getElementById("sign-out-all-form");
  const signOutAllCancel = document.getElementById("sign-out-all-cancel");
  const signOutAllNo = document.getElementById("sign-out-all-no");
  const signOutDialog = document.getElementById("sign-out-dialog");
  const signOutForm = document.getElementById("sign-out-form");
  const signOutCancel = document.getElementById("sign-out-cancel");
  const signOutNo = document.getElementById("sign-out-no");
  const exportLinksBtn = document.getElementById("export-links-btn");
  const exportLinksDialog = document.getElementById("export-links-dialog");
  const exportLinksForm = document.getElementById("export-links-form");
  const exportLinksDescription = document.getElementById("export-links-description");
  const exportLinksCancel = document.getElementById("export-links-cancel");
  const exportLinksNo = document.getElementById("export-links-no");
  const exportLinksConfirm = document.getElementById("export-links-confirm");
  const deleteLibraryBtn = document.getElementById("delete-library-btn");
  const deleteLibraryDescription = document.getElementById("delete-library-description");
  const deleteLibraryDialogTitle = document.getElementById("delete-library-dialog-title");
  const deleteLibraryDialogDescription = document.getElementById("delete-library-dialog-description");
  const deleteLibraryDialog = document.getElementById("delete-library-dialog");
  const deleteLibraryForm = document.getElementById("delete-library-form");
  const deleteLibraryConfirm = document.getElementById("delete-library-confirm");
  const deleteLibraryCancel = document.getElementById("delete-library-cancel");
  const deleteLibraryNo = document.getElementById("delete-library-no");
  const deleteAccountBtn = document.getElementById("delete-account-btn");
  const deleteAccountDescription = document.getElementById("delete-account-description");
  const deleteAccountDialogDescription = document.getElementById("delete-account-dialog-description");
  const deleteAccountDialog = document.getElementById("delete-account-dialog");
  const deleteAccountForm = document.getElementById("delete-account-form");
  const deleteAccountConfirm = document.getElementById("delete-account-confirm");
  const deleteAccountError = document.getElementById("delete-account-error");
  const deleteAccountCancel = document.getElementById("delete-account-cancel");
  const deleteAccountNo = document.getElementById("delete-account-no");
  const privateModeDialog = document.getElementById("private-mode-dialog");
  const privateModeForm = document.getElementById("private-mode-form");
  const privateModeCancel = document.getElementById("private-mode-cancel");
  const privateModeNo = document.getElementById("private-mode-no");

  if (IS_FULL_PAGE_LIBRARY) {
    shortcutHint.textContent = "Full library view · Search, organize and manage your saved videos in one place.";
    document.querySelector(".filter-row")?.appendChild(cardColumnsControl);
    const brandRow = document.querySelector(".app-header .brand-row");
    if (brandRow) {
      brandRow.classList.add("library-fixed-brand");
      mainContent.insertBefore(brandRow, mainContent.firstChild);
    }
  }

  let authMode = "signup";
  let allFavorites = [];
  let trashFavorites = [];
  let folders = [];
  let isTrashView = false;
  let activeFolderId = null;
  let editingFolderId = null;
  let selectionMode = false;
  let bulkBusy = false;
  let pendingBulkDelete = null;
  const selectedFavoriteIds = new Set();
  let cardColumns = 3;
  let popupSessionGranted = false;
  let deviceSessions = [];
  let deviceSessionTrackingAvailable = true;
  let fastStorageAvailable = false;
  let libraryPopupLayout = "library-empty";
  let visibleFavorites = [];
  let visibleRenderItems = [];
  let renderedFavoriteCount = 0;
  let renderGeneration = 0;
  const deferredThumbnailIds = new Set();
  const thumbnailCache = new Map();
  const pendingLocalThumbnailLookups = new Map();
  const thumbnailObjectUrls = new Set();
  const scheduledThumbnailCacheIds = new Set();
  let searchRenderTimer = 0;
  let thumbnailDatabasePromise = null;
  let thumbnailCacheWriteCount = 0;
  let thumbnailCacheWriteQueue = Promise.resolve();
  let activeCacheUserId = "";
  let cloudLibraryReady = false;
  let thumbnailEpoch = 0;
  let sessionRefreshPromise = null;
  let localReloadTimer = 0;
  let pendingLocalRekey = null;
  let localViewSignature = "";
  let onboardingStep = 0;
  let onboardingMode = "private";

  function wakeLocalSync() {
    try {
      chrome.runtime.sendMessage({ type: "tissuebox-local-wake" }, () => {
        if (chrome.runtime.lastError) return;
        reloadLocalLibrary(true).catch(() => {});
      });
    } catch (_) {}
  }

  async function updateSyncStatus() {
    if (!activeCacheUserId) return;
    const status = await localVault.status(activeCacheUserId, undefined, LIBRARY_SCOPE);
    document.getElementById("sync-status-text").textContent = status?.message || "Saved on this device · encrypted local library";
    const progress = document.getElementById("sync-progress");
    const current = Math.max(0, Number(status?.current) || 0);
    const total = Math.max(0, Number(status?.total) || 0);
    const downloading = status?.state === "previews" && total > 0;
    progress.classList.toggle("hidden", !downloading);
    const percent = downloading ? Math.min(100, Math.round(current / total * 100)) : 0;
    progress.querySelector("span").style.width = `${percent}%`;
    progress.setAttribute("aria-valuenow", String(percent));
    progress.setAttribute("aria-valuetext", downloading ? `${current} of ${total} previews downloaded` : "");
  }

  async function reloadLocalLibrary(force = false) {
    const userId = activeCacheUserId;
    if (!userId) return;
    const view = await localVault.read(userId, LIBRARY_SCOPE);
    if (userId !== activeCacheUserId) return;
    const signature = JSON.stringify([view.favorites, view.trash, view.folders]);
    if (force || signature !== localViewSignature) {
      const oldScroll = currentLibraryScrollTop();
      allFavorites = view.favorites.map(normaliseFavorite).filter(Boolean);
      trashFavorites = view.trash.map(normaliseDeletedFavorite).filter(Boolean);
      folders = view.folders.map(normaliseFolder).filter(Boolean);
      deferredThumbnailIds.clear();
      [...allFavorites, ...trashFavorites].forEach(item => deferredThumbnailIds.add(item.id));
      localViewSignature = signature;
      renderFolderCarousel();
      renderFavorites(oldScroll);
    }
    cloudLibraryReady = true; // In local-first mode, readiness means durable LOCAL storage is open.
    fastStorageAvailable = true;
    addVideoBtn.disabled = false;
    await updateSyncStatus();
  }

  async function importPreviousLocalCache(userId) {
    // Legacy versions had one library and were private-window only. Importing
    // that cache into the regular scope would expose private items there.
    if (!IS_PRIVATE_LIBRARY) return;
    const base = await localVault.readBase(userId, null, LIBRARY_SCOPE);
    if (base.cursor || Object.keys(base.videos).length) return;
    const old = (await storageGet(localStore, { [libraryCacheKey(userId)]: null }))[libraryCacheKey(userId)];
    if (!old || !Array.isArray(old.active)) return;
    for (const value of [...old.active, ...(old.trash || [])]) if (value?.id) base.videos[value.id] = value;
    for (const folder of old.folders || []) {
      base.folders[folder.id] = { id: folder.id, name: folder.name, createdAt: folder.createdAt };
      for (const id of folder.favoriteIds || []) base.memberships[JSON.stringify([folder.id, id])] = { folderId: folder.id, videoId: id };
    }
    // It is a partial old cache, never a replacement for the cloud baseline.
    await localVault.checkpoint(userId, base, LIBRARY_SCOPE);
    await storageRemove(localStore, libraryCacheKey(userId));
  }

  async function importPreviousPosters(userId) {
    if (!IS_PRIVATE_LIBRARY) return;
    const database = await openThumbnailDatabase();
    if (!database) return;
    const records = await thumbnailStoreRequest("readonly", store => store.index("userId").getAll(userId));
    for (const record of records || []) {
      if (activeCacheUserId !== userId) return;
      if (!await localVault.cover(userId, record.videoId, LIBRARY_SCOPE)) {
        const primary = record.thumbnailBlob instanceof Blob ? await blobToDataUrl(record.thumbnailBlob) : record.thumbnailUrl;
        const fallback = record.fallbackBlob instanceof Blob ? await blobToDataUrl(record.fallbackBlob) : record.fallbackUrl;
        await localVault.saveCover(userId, record.videoId, { thumbnail: primary || "", thumbnailFallback: fallback || "" }, LIBRARY_SCOPE);
      }
      await deleteCachedThumbnails(userId, [record.videoId]);
    }
  }

  function localDiff(beforeVideos, afterVideos, beforeFolders, afterFolders) {
    const actions = [];
    const previous = new Map(beforeVideos.map(value => [value.id, value]));
    const next = new Map(afterVideos.map(value => [value.id, value]));
    for (const [id, value] of next) {
      const old = previous.get(id);
      if (!old) actions.push({ type: "video.put", id, value });
      else {
        const patch = {};
        for (const field of ["deletedAt", "availability", "title", "durationSeconds", "qualityLabel"]) {
          if (JSON.stringify(old[field] ?? null) !== JSON.stringify(value[field] ?? null)) patch[field] = value[field] ?? null;
        }
        if (Object.keys(patch).length) actions.push({ type: "video.patch", id, value: patch });
      }
    }
    for (const id of previous.keys()) if (!next.has(id)) actions.push({ type: "video.delete", id });
    const oldFolders = new Map(beforeFolders.map(value => [value.id, value]));
    const newFolders = new Map(afterFolders.map(value => [value.id, value]));
    for (const [id, folder] of newFolders) if (!oldFolders.has(id) || oldFolders.get(id).name !== folder.name) {
      actions.push({ type: "folder.put", id, value: { id, name: folder.name, createdAt: folder.createdAt } });
    }
    for (const id of oldFolders.keys()) if (!newFolders.has(id)) actions.push({ type: "folder.delete", id });
    const oldLinks = new Set(beforeFolders.flatMap(folder => folder.favoriteIds.map(id => JSON.stringify([folder.id, id]))));
    const newLinks = new Set(afterFolders.flatMap(folder => folder.favoriteIds.map(id => JSON.stringify([folder.id, id]))));
    for (const link of newLinks) if (!oldLinks.has(link)) {
      const [folderId, videoId] = JSON.parse(link); actions.push({ type: "link.put", value: { folderId, videoId } });
    }
    for (const link of oldLinks) if (!newLinks.has(link)) {
      const [folderId, videoId] = JSON.parse(link);
      if (newFolders.has(folderId) && next.has(videoId)) actions.push({ type: "link.delete", value: { folderId, videoId } });
    }
    return actions;
  }

  function storageGet(area, keys) {
    return new Promise((resolve, reject) => {
      area.get(keys, (result) => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result));
    });
  }

  function storageSet(area, value) {
    return new Promise((resolve, reject) => {
      area.set(value, () => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve());
    });
  }

  function storageRemove(area, keys) {
    return new Promise((resolve, reject) => {
      area.remove(keys, () => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve());
    });
  }

  function libraryCacheKey(userId) {
    return IS_PRIVATE_LIBRARY
      ? `${LIBRARY_CACHE_PREFIX}${userId}`
      : `${LIBRARY_CACHE_PREFIX}regular:${userId}`;
  }

  function openThumbnailDatabase() {
    if (!("indexedDB" in globalThis)) return Promise.resolve(null);
    if (thumbnailDatabasePromise) return thumbnailDatabasePromise;
    thumbnailDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(THUMBNAIL_CACHE_DB, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (database.objectStoreNames.contains(THUMBNAIL_CACHE_STORE)) return;
        const store = database.createObjectStore(THUMBNAIL_CACHE_STORE, { keyPath: "key" });
        store.createIndex("userId", "userId", { unique: false });
        store.createIndex("lastAccess", "lastAccess", { unique: false });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open the local preview cache."));
      request.onblocked = () => reject(new Error("The local preview cache is temporarily unavailable."));
    }).catch(() => null);
    return thumbnailDatabasePromise;
  }

  async function thumbnailStoreRequest(mode, operation) {
    const database = await openThumbnailDatabase();
    if (!database) return null;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(THUMBNAIL_CACHE_STORE, mode);
      const store = transaction.objectStore(THUMBNAIL_CACHE_STORE);
      let request;
      let result = null;
      try { request = operation(store); }
      catch (error) { reject(error); return; }
      if (request) {
        request.onsuccess = () => { result = request.result; };
        request.onerror = () => reject(request.error || new Error("Local preview cache request failed."));
      }
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error("Local preview cache transaction failed."));
      transaction.onabort = () => reject(transaction.error || new Error("Local preview cache transaction was cancelled."));
    });
  }

  function dataUrlToBlob(value) {
    const match = String(value || "").match(/^data:([^;,]+);base64,(.+)$/i);
    if (!match) return null;
    try {
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      return new Blob([bytes], { type: match[1] || "image/jpeg" });
    } catch (_) { return null; }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read the preview image."));
      reader.readAsDataURL(blob);
    });
  }

  async function compactThumbnail(value) {
    const originalValue = safeThumbnail(value);
    const originalBlob = dataUrlToBlob(originalValue);
    if (!originalBlob) return { value: originalValue, blob: null };
    if (originalBlob.size <= 180 * 1024 || typeof createImageBitmap !== "function") {
      return { value: originalValue, blob: originalBlob };
    }
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(originalBlob);
      const scale = Math.min(1, 640 / Math.max(1, bitmap.width), 360 / Math.max(1, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) return { value: originalValue, blob: originalBlob };
      context.drawImage(bitmap, 0, 0, width, height);
      const compactBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.78));
      if (!compactBlob || compactBlob.size >= originalBlob.size) return { value: originalValue, blob: originalBlob };
      return { value: await blobToDataUrl(compactBlob), blob: compactBlob };
    } catch (_) {
      return { value: originalValue, blob: originalBlob };
    } finally {
      try { bitmap?.close(); } catch (_) { /* Older Chromium versions do not expose close(). */ }
    }
  }

  async function getCachedThumbnail(userId, videoId) {
    if (!userId || !videoId) return null;
    const epoch = thumbnailEpoch;
    const key = `${userId}:${videoId}`;
    const record = await thumbnailStoreRequest("readonly", (store) => store.get(key));
    if (!record || epoch !== thumbnailEpoch || userId !== activeCacheUserId) return null;
    thumbnailStoreRequest("readwrite", (store) => store.put({ ...record, lastAccess: Date.now() })).catch(() => {});
    const thumbnail = record.thumbnailBlob instanceof Blob ? URL.createObjectURL(record.thumbnailBlob) : String(record.thumbnailUrl || "");
    const thumbnailFallback = record.fallbackBlob instanceof Blob ? URL.createObjectURL(record.fallbackBlob) : String(record.fallbackUrl || "");
    if (thumbnail.startsWith("blob:")) thumbnailObjectUrls.add(thumbnail);
    if (thumbnailFallback.startsWith("blob:")) thumbnailObjectUrls.add(thumbnailFallback);
    return { thumbnail, thumbnailFallback };
  }

  async function pruneThumbnailCache() {
    const records = await thumbnailStoreRequest("readonly", (store) => store.getAll());
    if (!Array.isArray(records) || !records.length) return;
    records.sort((left, right) => Number(right.lastAccess || 0) - Number(left.lastAccess || 0));
    let usedBytes = 0;
    const deleteKeys = [];
    records.forEach((record, index) => {
      const size = Number(record.size || 0);
      usedBytes += size;
      if (index >= MAX_CACHED_THUMBNAILS || usedBytes > MAX_CACHED_THUMBNAIL_BYTES) deleteKeys.push(record.key);
    });
    if (!deleteKeys.length) return;
    await thumbnailStoreRequest("readwrite", (store) => {
      deleteKeys.forEach((key) => store.delete(key));
      return null;
    });
  }

  async function cacheThumbnailLocally(userId, videoId, thumbnail, thumbnailFallback) {
    if (!userId || !videoId) return;
    const [primary, fallback] = await Promise.all([
      compactThumbnail(thumbnail),
      compactThumbnail(thumbnailFallback)
    ]);
    const value = {
      thumbnail: safeThumbnail(primary.value),
      thumbnailFallback: safeThumbnail(fallback.value)
    };
    if (!value.thumbnail && !value.thumbnailFallback) return;
    // New previews live only in the AES-GCM encrypted vault. The old IndexedDB
    // cache is retained solely long enough to migrate and erase legacy data.
    await localVault.saveCover(userId, videoId, value, LIBRARY_SCOPE);
  }

  function scheduleThumbnailCacheWrite(userId, videoId, thumbnail, thumbnailFallback) {
    const epoch = thumbnailEpoch;
    thumbnailCacheWriteQueue = thumbnailCacheWriteQueue
      .catch(() => {})
      .then(() => epoch === thumbnailEpoch && activeCacheUserId === userId
        ? cacheThumbnailLocally(userId, videoId, thumbnail, thumbnailFallback) : undefined)
      .catch(() => {});
  }

  async function deleteCachedThumbnails(userId, videoIds = null) {
    if (!userId) return;
    if (Array.isArray(videoIds)) {
      await thumbnailStoreRequest("readwrite", (store) => {
        videoIds.forEach((videoId) => store.delete(`${userId}:${videoId}`));
        return null;
      });
      return;
    }
    const database = await openThumbnailDatabase();
    if (!database) return;
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(THUMBNAIL_CACHE_STORE, "readwrite");
      const index = transaction.objectStore(THUMBNAIL_CACHE_STORE).index("userId");
      const request = index.openKeyCursor(IDBKeyRange.only(userId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        transaction.objectStore(THUMBNAIL_CACHE_STORE).delete(cursor.primaryKey);
        cursor.continue();
      };
      request.onerror = () => reject(request.error || new Error("Could not clear the local preview cache."));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Could not clear the local preview cache."));
    });
  }

  function clearMemoryThumbnailCache() {
    thumbnailEpoch += 1;
    scheduledThumbnailCacheIds.clear();
    thumbnailObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    thumbnailObjectUrls.clear();
    thumbnailCache.clear();
    pendingLocalThumbnailLookups.clear();
  }

  function favoriteForLibraryCache(favorite) {
    if (!favorite) return null;
    const { thumbnail, thumbnailFallback, ...metadata } = favorite;
    return metadata;
  }

  async function saveLibraryCache(userId) {
    if (!userId) return;
    const cachedActive = allFavorites.slice(0, MAX_CACHED_ACTIVE_ITEMS).map(favoriteForLibraryCache).filter(Boolean);
    const cachedTrash = trashFavorites.slice(0, MAX_CACHED_TRASH_ITEMS).map(favoriteForLibraryCache).filter(Boolean);
    const cachedIds = new Set([...cachedActive, ...cachedTrash].map((favorite) => favorite.id));
    const cachedFolders = folders.map((folder) => ({
      ...folder,
      favoriteIds: folder.favoriteIds.filter((id) => cachedIds.has(id))
    }));
    await storageSet(localStore, {
      [libraryCacheKey(userId)]: {
        version: 1,
        active: cachedActive,
        trash: cachedTrash,
        folders: cachedFolders,
        fastStorageAvailable,
        savedAt: Date.now()
      }
    });
  }

  async function restoreLibraryCache(userId) {
    if (!userId) return false;
    const key = libraryCacheKey(userId);
    const stored = await storageGet(localStore, { [key]: null });
    const cache = stored[key];
    if (!cache || cache.version !== 1 || !Array.isArray(cache.active) || !Array.isArray(cache.trash) || !Array.isArray(cache.folders)) return false;
    allFavorites = cache.active.map(normaliseFavorite).filter(Boolean);
    trashFavorites = cache.trash.map(normaliseDeletedFavorite).filter(Boolean);
    folders = cache.folders.map(normaliseFolder).filter(Boolean);
    fastStorageAvailable = cache.fastStorageAvailable !== false;
    clearMemoryThumbnailCache();
    deferredThumbnailIds.clear();
    [...allFavorites, ...trashFavorites].forEach((favorite) => deferredThumbnailIds.add(favorite.id));
    renderFolderCarousel();
    renderFavorites();
    return true;
  }

  function newId() {
    return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function sourceFromUrl(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); }
    catch (_) { return "Video site"; }
  }

  function safeThumbnail(value) {
    const thumbnail = String(value || "");
    if (/^https?:/i.test(thumbnail)) return thumbnail;
    if (/^data:image\/(?:avif|gif|jpe?g|png|webp);base64,/i.test(thumbnail) && thumbnail.length <= 1_400_000) return thumbnail;
    return "";
  }

  function safeQualityLabel(value) {
    const label = String(value || "").trim();
    return /^(?:[248]K|(?:[1-9]\d{2,3})p(?:\d{1,2})?)$/i.test(label) ? label.toUpperCase() : "";
  }

  function normaliseFavorite(favorite) {
    const url = favorite && (favorite.url || favorite.videoUrl || favorite.link);
    if (!favorite || !url || !/^https?:/i.test(url)) return null;
    const duration = Number(favorite.durationSeconds || favorite.duration);
    const availability = favorite?.availability?.state === "unavailable"
      ? {
          state: "unavailable",
          status: Number(favorite.availability.status) || 0,
          checkedAt: favorite.availability.checkedAt || new Date().toISOString()
        }
      : null;
    return {
      id: favorite.id || newId(),
      title: String(favorite.title || "Video page").slice(0, 300),
      url,
      canonicalUrl: favorite.canonicalUrl || url,
      thumbnail: safeThumbnail(favorite.thumbnail || favorite.thumbnailUrl || favorite.image),
      thumbnailFallback: safeThumbnail(favorite.thumbnailFallback),
      source: String(favorite.source || favorite.site || sourceFromUrl(url)).slice(0, 120),
      durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
      qualityLabel: safeQualityLabel(favorite.qualityLabel || favorite.quality),
      addedAt: favorite.addedAt || favorite.createdAt || new Date().toISOString(),
      ...(availability ? { availability } : {})
    };
  }

  function normaliseDeletedFavorite(favorite) {
    const normalized = normaliseFavorite(favorite);
    if (!normalized) return null;
    const deleted = new Date(favorite.deletedAt || favorite.removedAt || Date.now());
    return { ...normalized, deletedAt: Number.isNaN(deleted.valueOf()) ? new Date().toISOString() : deleted.toISOString() };
  }

  function normaliseFolder(folder) {
    const name = String(folder?.name || "").trim().slice(0, 70);
    if (!name) return null;
    const ids = Array.isArray(folder.favoriteIds) ? folder.favoriteIds.map(String) : [];
    return {
      id: String(folder.id || newId()),
      name,
      favoriteIds: [...new Set(ids)],
      createdAt: folder.createdAt || new Date().toISOString()
    };
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = Math.floor(seconds % 60);
    return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}` : `${minutes}:${String(remainder).padStart(2, "0")}`;
  }

  function showStatus(message, type = "") {
    statusMsg.textContent = message;
    statusMsg.className = type;
  }

  function setPopupLayout(layout) {
    document.documentElement.dataset.popupLayout = layout;
  }

  function libraryLayoutForCount(count) {
    if (!count) return "library-empty";
    const rows = Math.ceil(count / cardColumns);
    if (rows <= 1) return "library-compact";
    if (rows <= 2) return "library-medium";
    return "library";
  }

  function restoreLibraryPopupLayout() {
    if (!mainContent.classList.contains("hidden")) setPopupLayout(libraryPopupLayout);
  }

  async function getSettings() {
    const data = await storageGet(localStore, { [SECURITY_SETTINGS_KEY]: DEFAULT_SETTINGS });
    return { ...DEFAULT_SETTINGS, ...data[SECURITY_SETTINGS_KEY] };
  }

  async function saveSettings(settings) {
    const current = await getSettings();
    const next = { ...DEFAULT_SETTINGS, ...current, ...settings };
    await storageSet(localStore, { [SECURITY_SETTINGS_KEY]: next });
    const active = await storageGet(sessionStore, { [CLOUD_SESSION_KEY]: null });
    if (next.lockEveryOpen || next.lockOnBrowserRestart) {
      await storageRemove(localStore, PERSISTENT_SESSION_KEY);
    } else if (active[CLOUD_SESSION_KEY]) {
      await storageSet(localStore, { [PERSISTENT_SESSION_KEY]: active[CLOUD_SESSION_KEY] });
    }
    return next;
  }

  function renderOnboardingStep() {
    onboardingPages.forEach((page, index) => page.classList.toggle("is-active", index === onboardingStep));
    onboardingDots.forEach((dot, index) => dot.classList.toggle("is-active", index === onboardingStep));
    onboardingBack.classList.toggle("hidden", onboardingStep === 0);
    onboardingNext.textContent = onboardingStep === onboardingPages.length - 1 ? "Get started" : "Next";
  }

  function chooseOnboardingMode(mode) {
    onboardingMode = mode === "both" ? "both" : "private";
    onboardingModeOptions.forEach((option) => {
      const selected = option.dataset.onboardingMode === onboardingMode;
      option.classList.toggle("is-selected", selected);
      option.setAttribute("aria-checked", String(selected));
    });
  }

  function showOnboarding() {
    setPopupLayout("onboarding");
    authBox.classList.add("hidden");
    privateModeWarning.classList.add("hidden");
    mainContent.classList.add("hidden");
    onboarding.classList.remove("hidden");
    onboardingStep = 0;
    onboardingMode = "private";
    chooseOnboardingMode(onboardingMode);
    renderOnboardingStep();
  }

  async function completeOnboarding(skip = false) {
    onboardingSkip.disabled = true;
    onboardingNext.disabled = true;
    try {
      if (!skip) await saveSettings({ incognitoOnly: onboardingMode !== "both" });
      await storageSet(localStore, { [ONBOARDING_KEY]: true });
      onboarding.classList.add("hidden");
      await startApplication();
    } finally {
      onboardingSkip.disabled = false;
      onboardingNext.disabled = false;
    }
  }

  function setAuthScreen(mode, rememberedEmail = "") {
    resetSelection();
    setPopupLayout("auth");
    authMode = mode;
    errorMsg.textContent = "";
    errorMsg.style.color = "";
    passwordInput.value = "";
    passwordConfirm.value = "";
    if (rememberedEmail && !emailInput.value) emailInput.value = rememberedEmail;
    const signingUp = mode === "signup";
    confirmField.classList.toggle("hidden", !signingUp);
    passwordConfirm.required = signingUp;
    emailInput.readOnly = false;
    document.querySelector('label[for="password-input"]').textContent = "TissueBOX password";
    passwordInput.autocomplete = signingUp ? "new-password" : "current-password";
    authTitle.textContent = signingUp ? "Create your TissueBOX account" : "Welcome back";
    authHelp.textContent = signingUp ? "Access your favorite videos from anywhere." : "Where were we?";
    authBtn.textContent = signingUp ? "Create account" : "Sign in";
    switchAuthBtn.textContent = signingUp ? "I already have an account · Sign in" : "Create a new account";
    switchAuthBtn.classList.remove("hidden");
    resetLocalCopyBtn.classList.add("hidden");
    forgotPasswordBtn.classList.toggle("hidden", signingUp);
  }

  function updateResetEmailButton() {
    const seconds = Math.max(0, Math.ceil((resetEmailRetryAt - Date.now()) / 1000));
    forgotPasswordSend.disabled = resetEmailSending || seconds > 0;
    forgotPasswordSend.textContent = resetEmailSending ? "Sending…"
      : seconds > 0 ? `Try again in ${seconds}s` : "Send reset email";
    clearTimeout(resetEmailTimer);
    resetEmailTimer = seconds > 0 && forgotPasswordDialog.open
      ? setTimeout(updateResetEmailButton, 250) : null;
  }

  async function readResetEmailCooldown() {
    const stored = await storageGet(localStore, { [RESET_EMAIL_RETRY_KEY]: 0 });
    const deadline = Number(stored[RESET_EMAIL_RETRY_KEY]);
    if (Number.isFinite(deadline)) resetEmailRetryAt = Math.max(resetEmailRetryAt, deadline);
  }

  async function pauseResetEmails(delayMs) {
    resetEmailRetryAt = Math.max(resetEmailRetryAt, Date.now() + delayMs);
    // Keep the pause when the popup closes or the Library tab is reopened.
    try { await storageSet(localStore, { [RESET_EMAIL_RETRY_KEY]: resetEmailRetryAt }); }
    catch (_) { /* The current window still enforces the pause. */ }
  }

  async function openForgotPasswordDialog() {
    forgotPasswordEmail.value = emailInput.value.trim();
    forgotPasswordMessage.textContent = "";
    forgotPasswordMessage.style.color = "";
    forgotPasswordDialog.showModal();
    forgotPasswordSend.disabled = true;
    try { await readResetEmailCooldown(); } catch (_) { /* Keep the in-memory pause. */ }
    if (resetEmailRetryAt > Date.now()) {
      forgotPasswordMessage.textContent = "Please wait before requesting another email. If a reset email has already arrived, check that message first.";
    }
    updateResetEmailButton();
    if (!forgotPasswordDialog.open) return;
    (forgotPasswordEmail.value ? forgotPasswordSend : forgotPasswordEmail).focus();
  }

  async function sendPasswordReset(event) {
    event.preventDefault();
    if (resetEmailSending) return;
    const email = forgotPasswordEmail.value.trim();
    if (!email || !forgotPasswordEmail.checkValidity()) {
      forgotPasswordMessage.style.color = "";
      forgotPasswordMessage.textContent = "Enter a valid email address.";
      forgotPasswordEmail.focus();
      return;
    }
    resetEmailSending = true;
    updateResetEmailButton();
    forgotPasswordMessage.textContent = "";
    forgotPasswordMessage.style.color = "";
    try {
      await readResetEmailCooldown();
      if (resetEmailRetryAt > Date.now()) {
        forgotPasswordMessage.textContent = "Please wait before requesting another reset email.";
        return;
      }
      await supabaseRequest(`/auth/v1/recover?redirect_to=${encodeURIComponent(PASSWORD_RESET_REDIRECT_URL)}`, {
        method: "POST",
        body: { email },
        timeoutMs: 10000
      });
      await pauseResetEmails(RESET_EMAIL_COOLDOWN_MS);
      emailInput.value = email;
      try { await storageSet(localStore, { [REMEMBERED_EMAIL_KEY]: email }); } catch (_) { /* Email was already requested. */ }
      forgotPasswordMessage.style.color = "var(--success)";
      forgotPasswordMessage.textContent = "If an account exists, a password reset link is on its way. Open it to choose a new password.";
    } catch (error) {
      const rateLimited = error.status === 429
        || ["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code)
        || /email rate limit|too many requests/i.test(error.message || "");
      if (rateLimited) {
        await pauseResetEmails(Math.max(RESET_EMAIL_COOLDOWN_MS, error.retryAfterMs || 0));
        forgotPasswordMessage.textContent = "Email sending is temporarily limited. Please try later. The countdown only prevents repeated requests; the email service may need longer. If an email has already arrived, check that message first.";
      } else {
        forgotPasswordMessage.textContent = error.message || "Could not send the reset email.";
      }
    } finally {
      resetEmailSending = false;
      updateResetEmailButton();
    }
  }

  function openResetLocalCopyDialog() {
    if (!pendingLocalRekey) return;
    resetLocalCopyError.textContent = "";
    resetLocalCopyDialog.showModal();
  }

  async function resetLocalCopyFromCloud(event) {
    event.preventDefault();
    if (!pendingLocalRekey) { resetLocalCopyDialog.close(); return; }
    resetLocalCopyConfirm.disabled = true;
    resetLocalCopyError.textContent = "";
    try {
      const { authData, password } = pendingLocalRekey;
      const email = authData.user.email || emailInput.value.trim();
      await localVault.purge(authData.user.id, email);
      // Only use a cached device key after Supabase has accepted this password.
      try {
        await localVault.unlock(authData.user.id, email, password, { create: true, scope: LIBRARY_SCOPE });
      } catch (error) {
        if (error.code !== "LOCAL_PASSWORD") throw error;
        const migrated = await localVault.rewrapUnlocked(authData.user.id, password);
        if (!migrated.updated.includes(LIBRARY_SCOPE)) throw error;
        await localVault.unlock(authData.user.id, email, password, { scope: LIBRARY_SCOPE });
      }
      await localVault.rewrapUnlocked(authData.user.id, password);
      await saveCloudSession(authData);
      pendingLocalRekey = null;
      resetLocalCopyDialog.close();
      await showMainContent();
      showStatus("This device was restored from your cloud library.", "success");
    } catch (error) {
      resetLocalCopyError.textContent = error.message || "Could not restore this device from cloud.";
    } finally {
      resetLocalCopyConfirm.disabled = false;
    }
  }

  function showScopeUnlock(email = "") {
    setPopupLayout("auth");
    onboarding.classList.add("hidden");
    privateModeWarning.classList.add("hidden");
    mainContent.classList.add("hidden");
    authBox.classList.remove("hidden");
    setAuthScreen("login", email);
    if (email) emailInput.value = email;
    authHelp.textContent = IS_PRIVATE_LIBRARY
      ? "Sign in to unlock your encrypted private-window library."
      : "Sign in once to unlock your separate regular-window library on this browser.";
    errorMsg.textContent = "";
    passwordInput.focus();
  }

  function showPrivateModeWarning() {
    // Opera, gizli pencere izni kapalıysa uzantıyı gizli pencerede hiç
    // çalıştırmaz. Normal penceredeki bu ekran, kullanıcıya tam olarak neyi
    // açması gerektiğini açıklar; burada bulut verisi okunmaz.
    setPopupLayout("warning");
    authBox.classList.add("hidden");
    mainContent.classList.add("hidden");
    onboarding.classList.add("hidden");
    privateModeWarning.classList.remove("hidden");
  }

  async function supabaseRequest(path, { method = "GET", body, accessToken, prefer, timeoutMs } = {}) {
    const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (prefer) headers.Prefer = prefer;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || (method === "GET" ? 15000 : 25000));
    try {
      const response = await fetch(`${SUPABASE_URL}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      // Keep the timeout running until the body has arrived as well. A VPN
      // can deliver headers quickly, then stall on a large thumbnail payload.
      const text = await response.text();
      let data = null;
      if (text) { try { data = JSON.parse(text); } catch (_) { data = text; } }
      if (!response.ok) {
        const message = data && (data.message || data.msg || data.error_description || data.error) || `Server error (${response.status})`;
        const error = new Error(message);
        error.status = response.status;
        error.code = data && data.code;
        const retryAfter = response.headers.get("Retry-After");
        if (retryAfter) {
          const seconds = Number(retryAfter);
          const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
          if (Number.isFinite(milliseconds)) error.retryAfterMs = Math.max(0, milliseconds);
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error?.name === "AbortError") throw new Error("The cloud took too long to respond. Check your VPN or connection and try again.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function saveCloudSession(authData) {
    if (!authData?.access_token || !authData?.user?.id) throw new Error("Could not create a TissueBOX session.");
    const session = {
      accessToken: authData.access_token,
      refreshToken: authData.refresh_token,
      userId: authData.user.id,
      email: authData.user.email || emailInput.value.trim(),
      expiresAt: Date.now() + Math.max(0, (authData.expires_in || 3600) - 60) * 1000
    };
    const settings = await getSettings();
    popupSessionGranted = true;
    await storageSet(sessionStore, { [CLOUD_SESSION_KEY]: session });
    await storageSet(sessionStore, { [LOCAL_SYNC_SESSION_KEY]: session });
    await storageSet(localStore, { [REMEMBERED_EMAIL_KEY]: session.email });
    await storageRemove(localStore, PERSISTENT_SESSION_KEY);
    return session;
  }

  async function getCloudSession() {
    const settings = await getSettings();
    // Popup kapanış olayları bazı Opera sürümlerinde güvenilir çalışmadığından,
    // “her seferinde” tercihi yeni popup ilk açılır açılmaz burada uygulanır.
    if (settings.lockEveryOpen && !popupSessionGranted) {
      await Promise.all([
        storageRemove(sessionStore, [
          CLOUD_SESSION_KEY,
          `${localVault.PREFIX}syncSession`,
          `${localVault.PREFIX}syncSession:private`,
          `${localVault.PREFIX}syncSession:regular`
        ]),
        storageRemove(localStore, PERSISTENT_SESSION_KEY)
      ]);
      throw new Error("Please sign in again for this session.");
    }
    const temporary = await storageGet(sessionStore, { [CLOUD_SESSION_KEY]: null });
    let session = temporary[CLOUD_SESSION_KEY];
    if (!session && !settings.lockEveryOpen && !settings.lockOnBrowserRestart) {
      const persistent = await storageGet(localStore, { [PERSISTENT_SESSION_KEY]: null });
      session = persistent[PERSISTENT_SESSION_KEY];
      if (session) await storageSet(sessionStore, { [CLOUD_SESSION_KEY]: session });
    }
    if (!session?.accessToken || !session?.userId) throw new Error("Your session has ended. Please sign in again.");
    if (session.expiresAt > Date.now()) return session;
    if (!session.refreshToken) throw new Error("Your session has ended. Please sign in again.");
    // Multiple visible cards may need a token at once. Refresh it once, not
    // once per image (refresh tokens rotate on the server).
    if (!sessionRefreshPromise) {
      sessionRefreshPromise = supabaseRequest("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", body: { refresh_token: session.refreshToken }
      }).then(saveCloudSession).finally(() => { sessionRefreshPromise = null; });
    }
    return sessionRefreshPromise;
  }

  async function getOrCreateDeviceId() {
    const stored = await storageGet(localStore, { [DEVICE_ID_KEY]: "" });
    const existing = String(stored[DEVICE_ID_KEY] || "").trim();
    if (existing) return existing;
    const deviceId = newId();
    await storageSet(localStore, { [DEVICE_ID_KEY]: deviceId });
    return deviceId;
  }

  function currentDeviceLabel() {
    const agent = navigator.userAgent || "";
    const browser = /OPR\//.test(agent) ? "Opera" : /Edg\//.test(agent) ? "Microsoft Edge" : /Chrome\//.test(agent) ? "Chrome" : "Browser";
    const operatingSystem = /Mac OS X/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "Unknown device";
    return `${browser} on ${operatingSystem}`;
  }

  async function currentDeviceSignature() {
    let architecture = "";
    let bitness = "";
    let model = "";
    try {
      const values = await navigator.userAgentData?.getHighEntropyValues?.(["architecture", "bitness", "model"]);
      architecture = values?.architecture || "";
      bitness = values?.bitness || "";
      model = values?.model || "";
    } catch (_) { /* Coarse browser data below is enough as a fallback. */ }
    const signatureParts = [
      currentDeviceLabel(),
      navigator.platform || "",
      architecture,
      bitness,
      model,
      String(navigator.hardwareConcurrency || ""),
      String(navigator.deviceMemory || ""),
      String(navigator.maxTouchPoints || 0),
      `${screen.width || 0}x${screen.height || 0}x${screen.colorDepth || 0}`,
      Intl.DateTimeFormat().resolvedOptions().timeZone || ""
    ];
    const encoded = new TextEncoder().encode(signatureParts.join("|"));
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  }

  function formatDeviceDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.valueOf())) return "Last active time unavailable";
    return `Last active ${new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date)}`;
  }

  function renderDeviceSessions() {
    deviceList.replaceChildren();
    deviceSessionsCount.textContent = deviceSessionTrackingAvailable ? String(deviceSessions.length) : "–";
    if (!deviceSessionTrackingAvailable) {
      const note = document.createElement("p");
      note.className = "device-empty";
      note.textContent = "Device sessions need the one-time Supabase setup included with this update.";
      deviceList.appendChild(note);
      return;
    }
    if (!deviceSessions.length) {
      const note = document.createElement("p");
      note.className = "device-empty";
      note.textContent = "No device sessions have been recorded yet.";
      deviceList.appendChild(note);
      return;
    }
    deviceSessions.forEach((device) => {
      const row = document.createElement("div");
      row.className = "device-item";
      const details = document.createElement("div");
      const label = document.createElement("strong");
      label.textContent = device.label || "TissueBOX device";
      const lastSeen = document.createElement("span");
      lastSeen.textContent = formatDeviceDate(device.last_seen_at || device.created_at);
      details.append(label, lastSeen);
      row.appendChild(details);
      if (device.isCurrent) {
        const current = document.createElement("span");
        current.className = "device-current";
        current.textContent = "This device";
        row.appendChild(current);
      }
      deviceList.appendChild(row);
    });
  }

  async function registerCurrentDevice() {
    const [session, localDeviceId, deviceSignature] = await Promise.all([getCloudSession(), getOrCreateDeviceId(), currentDeviceSignature()]);
    const label = currentDeviceLabel();
    const record = { label, last_seen_at: new Date().toISOString(), signed_out_at: null };
    try {
      let signatureReady = false;
      // The random installation id is the primary identity and survives every
      // normal browser restart. It prevents a sign-in from becoming a log row.
      let updated = await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&device_id=eq.${encodeURIComponent(localDeviceId)}&select=device_id`, {
        method: "PATCH",
        accessToken: session.accessToken,
        prefer: "return=representation",
        body: record
      });
      if (Array.isArray(updated) && updated.length) {
        try {
          await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&device_id=eq.${encodeURIComponent(localDeviceId)}`, {
            method: "PATCH", accessToken: session.accessToken, body: { device_signature: deviceSignature }
          });
          signatureReady = true;
        } catch (_) { /* Original schemas still deduplicate by device_id. */ }
      }

      // If this copy of the extension was reinstalled, use a coarse hashed
      // browser/device signature to reconnect it to the existing row.
      if (!Array.isArray(updated) || !updated.length) {
        try {
          updated = await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&device_signature=eq.${encodeURIComponent(deviceSignature)}&select=device_id`, {
            method: "PATCH",
            accessToken: session.accessToken,
            prefer: "return=representation",
            body: { ...record, device_id: localDeviceId }
          });
          signatureReady = Array.isArray(updated) && updated.length > 0;
        } catch (_) { updated = []; }
      }

      const deviceId = Array.isArray(updated) && updated[0]?.device_id ? String(updated[0].device_id) : localDeviceId;

      if (!Array.isArray(updated) || !updated.length) {
        try {
          await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?on_conflict=user_id,device_signature`, {
            method: "POST",
            accessToken: session.accessToken,
            prefer: "resolution=merge-duplicates,return=minimal",
            body: [{ user_id: session.userId, device_id: deviceId, device_signature: deviceSignature, ...record }]
          });
          signatureReady = true;
        } catch (_) {
          // Compatibility with the original device table, before signatures
          // were added. Its user_id + device_id constraint is still enough to
          // stop repeat sign-ins from creating duplicates.
          await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?on_conflict=user_id,device_id`, {
            method: "POST",
            accessToken: session.accessToken,
            prefer: "resolution=merge-duplicates,return=minimal",
            body: [{ user_id: session.userId, device_id: deviceId, ...record }]
          });
        }
      }

      // Old builds created a new unsigned row on every login. Once this
      // browser has a stable signed row, those indistinguishable legacy rows
      // are safe to remove.
      if (signatureReady) {
        await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&device_signature=is.null&label=eq.${encodeURIComponent(label)}`, {
          method: "DELETE", accessToken: session.accessToken
        }).catch(() => {});
      }
      deviceSessionTrackingAvailable = true;
      return deviceId;
    } catch (_) {
      deviceSessionTrackingAvailable = false;
      return localDeviceId;
    }
  }

  async function refreshDeviceSessions() {
    const [session, deviceId, deviceSignature] = await Promise.all([getCloudSession(), getOrCreateDeviceId(), currentDeviceSignature()]);
    try {
      const rows = await supabaseRequest(
        `/rest/v1/${DEVICE_TABLE}?select=device_id,device_signature,label,created_at,last_seen_at,signed_out_at&user_id=eq.${encodeURIComponent(session.userId)}&signed_out_at=is.null&order=last_seen_at.desc`,
        { accessToken: session.accessToken }
      );
      const uniqueDevices = new Map();
      const signedLabels = new Set((Array.isArray(rows) ? rows : [])
        .filter(device => device.device_signature)
        .map(device => String(device.label || "device").toLowerCase()));
      (Array.isArray(rows) ? rows : []).forEach((device) => {
        // Unsigned legacy rows are grouped by their browser label. Signed rows
        // retain real per-device separation.
        const normalizedLabel = String(device.label || "device").toLowerCase();
        if (!device.device_signature && signedLabels.has(normalizedLabel)) return;
        const key = String(device.device_signature || `legacy:${normalizedLabel}`);
        if (!key || uniqueDevices.has(key)) return;
        uniqueDevices.set(key, {
          ...device,
          isCurrent: String(device.device_id) === deviceId || String(device.device_signature || "") === deviceSignature
        });
      });
      deviceSessions = [...uniqueDevices.values()];
      deviceSessionTrackingAvailable = true;
    } catch (_) {
      deviceSessions = [];
      deviceSessionTrackingAvailable = false;
    }
    renderDeviceSessions();
  }

  function isFastSchemaMissing(error) {
    return error?.status === 404 || error?.code === "PGRST205" || /schema cache|could not find the table|relation .* does not exist/i.test(error?.message || "");
  }

  async function fetchAllRows(path, accessToken) {
    const rows = [];
    for (let offset = 0; ; offset += DATABASE_PAGE_SIZE) {
      const separator = path.includes("?") ? "&" : "?";
      const page = await supabaseRequest(`${path}${separator}limit=${DATABASE_PAGE_SIZE}&offset=${offset}`, { accessToken });
      if (!Array.isArray(page)) throw new Error("The cloud returned an incomplete library. Please try again.");
      rows.push(...page);
      if (page.length < DATABASE_PAGE_SIZE) return rows;
    }
  }

  function favoriteFromFastRow(row) {
    const favorite = normaliseFavorite({
      id: row.id,
      title: row.title,
      url: row.url,
      canonicalUrl: row.canonical_url,
      source: row.source,
      durationSeconds: row.duration_seconds,
      qualityLabel: row.quality_label,
      addedAt: row.added_at,
      availability: row.availability
    });
    if (!favorite) return null;
    if (!row.deleted_at) return favorite;
    return normaliseDeletedFavorite({ ...favorite, deletedAt: row.deleted_at });
  }

  function favoriteToFastRow(favorite, userId) {
    const row = {
      user_id: userId,
      id: favorite.id,
      title: favorite.title,
      url: favorite.url,
      canonical_url: favorite.canonicalUrl || favorite.url,
      source: favorite.source,
      duration_seconds: favorite.durationSeconds || null,
      quality_label: favorite.qualityLabel || null,
      added_at: favorite.addedAt,
      deleted_at: favorite.deletedAt || null,
      availability: favorite.availability || null
    };
    const cachedThumbnail = thumbnailCache.get(favorite.id);
    const thumbnail = safeThumbnail(favorite.thumbnail || cachedThumbnail?.thumbnail);
    const thumbnailFallback = safeThumbnail(favorite.thumbnailFallback || cachedThumbnail?.thumbnailFallback);
    if (thumbnail || thumbnailFallback || !deferredThumbnailIds.has(favorite.id)) {
      row.thumbnail = thumbnail || null;
      row.thumbnail_fallback = thumbnailFallback || null;
    }
    return row;
  }

  function postgrestIn(values) {
    const safeValues = values.map((value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
    return encodeURIComponent(`(${safeValues.join(",")})`);
  }

  async function deleteFastRowsById(table, column, ids, session) {
    for (let offset = 0; offset < ids.length; offset += 75) {
      const chunk = ids.slice(offset, offset + 75);
      await supabaseRequest(
        `/rest/v1/${table}?user_id=eq.${encodeURIComponent(session.userId)}&${column}=in.${postgrestIn(chunk)}`,
        { method: "DELETE", accessToken: session.accessToken }
      );
    }
  }

  async function loadFastLibrary(session) {
    const userFilter = `user_id=eq.${encodeURIComponent(session.userId)}`;
    const [videoRows, folderRows, membershipRows] = await Promise.all([
      fetchAllRows(`/rest/v1/${VIDEO_TABLE}?select=id,title,url,canonical_url,source,duration_seconds,quality_label,added_at,deleted_at,availability&${userFilter}&order=added_at.desc`, session.accessToken),
      fetchAllRows(`/rest/v1/${FOLDER_TABLE}?select=id,name,created_at&${userFilter}&order=created_at.desc`, session.accessToken),
      fetchAllRows(`/rest/v1/${FOLDER_VIDEO_TABLE}?select=folder_id,video_id&${userFilter}`, session.accessToken)
    ]);

    const membershipByFolder = new Map();
    membershipRows.forEach((membership) => {
      const ids = membershipByFolder.get(String(membership.folder_id)) || [];
      ids.push(String(membership.video_id));
      membershipByFolder.set(String(membership.folder_id), ids);
    });

    const threshold = Date.now() - TRASH_RETENTION_DAYS * 86400000;
    const active = [];
    const deleted = [];
    const expiredIds = [];
    deferredThumbnailIds.clear();
    // Keep the images already displayed from this user's local cache. A
    // metadata sync must not revoke them and download them a second time.
    videoRows.forEach((row) => {
      const favorite = favoriteFromFastRow(row);
      if (!favorite) return;
      if (favorite.deletedAt && new Date(favorite.deletedAt).valueOf() <= threshold) {
        expiredIds.push(favorite.id);
        return;
      }
      if (!thumbnailCache.has(favorite.id)) deferredThumbnailIds.add(favorite.id);
      if (favorite.deletedAt) deleted.push(favorite);
      else active.push(favorite);
    });
    allFavorites = active;
    trashFavorites = deleted;
    folders = folderRows.map((folder) => normaliseFolder({
      id: folder.id,
      name: folder.name,
      createdAt: folder.created_at,
      favoriteIds: membershipByFolder.get(String(folder.id)) || []
    })).filter(Boolean);
    fastStorageAvailable = true;
    cloudLibraryReady = true;
    if (expiredIds.length) {
      deleteFastRowsById(VIDEO_TABLE, "id", expiredIds, session).catch(() => {});
      deleteCachedThumbnails(session.userId, expiredIds).catch(() => {});
    }
    renderFolderCarousel();
    renderFavorites();
    saveLibraryCache(session.userId).catch(() => {});
  }

  async function loadLegacyLibrary(session) {
    // The legacy JSON vault is the historical private library. Never expose it
    // as a fallback in a regular browser window.
    if (!IS_PRIVATE_LIBRARY) throw new Error("The regular-library cloud tables are not installed yet.");
    const rows = await supabaseRequest(
      `/rest/v1/${CLOUD_TABLE}?select=favorites,trash,folders&user_id=eq.${encodeURIComponent(session.userId)}`,
      { accessToken: session.accessToken }
    );
    allFavorites = (rows?.[0]?.favorites || []).map(normaliseFavorite).filter(Boolean);
    const threshold = Date.now() - TRASH_RETENTION_DAYS * 86400000;
    const savedTrash = (rows?.[0]?.trash || []).map(normaliseDeletedFavorite).filter(Boolean);
    trashFavorites = savedTrash.filter((favorite) => new Date(favorite.deletedAt).valueOf() > threshold);
    folders = (rows?.[0]?.folders || []).map(normaliseFolder).filter(Boolean);
    fastStorageAvailable = false;
    cloudLibraryReady = true;
    clearMemoryThumbnailCache();
    renderFolderCarousel();
    if (trashFavorites.length !== savedTrash.length) await persistVault(allFavorites, trashFavorites, folders);
    else {
      renderFavorites();
      saveLibraryCache(session.userId).catch(() => {});
    }
  }

  async function loadFavorites(existingSession = null) {
    const session = existingSession || await getCloudSession();
    try {
      await loadFastLibrary(session);
    } catch (error) {
      if (!isFastSchemaMissing(error)) throw error;
      await loadLegacyLibrary(session);
    }
  }

  // Önceki sürümlerin chrome.storage.local içindeki kartlarını ilk bulut
  // girişinde kopyalar. Kaynak kayıtlar silinmez; böylece işlem geri alınabilir.
  async function migrateLegacyFavorites() {
    if (!IS_PRIVATE_LIBRARY) return 0;
    const marker = await storageGet(localStore, { [LEGACY_FAVORITES_MIGRATION_KEY]: false });
    if (marker[LEGACY_FAVORITES_MIGRATION_KEY]) return 0;
    const stored = await storageGet(localStore, null);
    const candidates = Object.values(stored)
      .flatMap((value) => Array.isArray(value) ? value : [])
      .map(normaliseFavorite)
      .filter(Boolean);
    const knownUrls = new Set(allFavorites.map((favorite) => favorite.canonicalUrl || favorite.url));
    const additions = candidates.filter((favorite) => {
      const key = favorite.canonicalUrl || favorite.url;
      if (knownUrls.has(key)) return false;
      knownUrls.add(key);
      return true;
    });
    if (additions.length) {
      await persistVault([...additions, ...allFavorites], trashFavorites, folders);
      renderFavorites();
    }
    await storageSet(localStore, { [LEGACY_FAVORITES_MIGRATION_KEY]: true });
    return additions.length;
  }

  function favoriteStateSignature(favorite) {
    return JSON.stringify([favorite.deletedAt || null, favorite.availability || null]);
  }

  async function persistFastLibrary(clean, cleanTrash, cleanFolders, session) {
    const previousItems = new Map([...allFavorites, ...trashFavorites].map((favorite) => [favorite.id, favorite]));
    const nextItems = new Map([...clean, ...cleanTrash].map((favorite) => [favorite.id, favorite]));
    const newItems = [...nextItems.values()].filter((favorite) => !previousItems.has(favorite.id));
    const deletedItemIds = [...previousItems.keys()].filter((id) => !nextItems.has(id));
    const changedItems = [...nextItems.values()].filter((favorite) => {
      const previous = previousItems.get(favorite.id);
      return previous && favoriteStateSignature(previous) !== favoriteStateSignature(favorite);
    });

    for (let offset = 0; offset < newItems.length; offset += 25) {
      const rows = newItems.slice(offset, offset + 25).map((favorite) => favoriteToFastRow(favorite, session.userId));
      await supabaseRequest(`/rest/v1/${VIDEO_TABLE}?on_conflict=user_id,id`, {
        method: "POST",
        accessToken: session.accessToken,
        prefer: "resolution=merge-duplicates,return=minimal",
        body: rows
      });
    }
    for (const favorite of changedItems) {
      await supabaseRequest(`/rest/v1/${VIDEO_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&id=eq.${encodeURIComponent(favorite.id)}`, {
        method: "PATCH",
        accessToken: session.accessToken,
        prefer: "return=minimal",
        body: { deleted_at: favorite.deletedAt || null, availability: favorite.availability || null }
      });
    }

    const previousFolders = new Map(folders.map((folder) => [folder.id, folder]));
    const nextFolderMap = new Map(cleanFolders.map((folder) => [folder.id, folder]));
    const deletedItemIdSet = new Set(deletedItemIds);
    const deletedFolderIds = [...previousFolders.keys()].filter((id) => !nextFolderMap.has(id));
    const deletedFolderIdSet = new Set(deletedFolderIds);
    const folderRows = cleanFolders.filter((folder) => {
      const previous = previousFolders.get(folder.id);
      return !previous || previous.name !== folder.name || previous.createdAt !== folder.createdAt;
    }).map((folder) => ({ user_id: session.userId, id: folder.id, name: folder.name, created_at: folder.createdAt }));
    if (folderRows.length) {
      await supabaseRequest(`/rest/v1/${FOLDER_TABLE}?on_conflict=user_id,id`, {
        method: "POST",
        accessToken: session.accessToken,
        prefer: "resolution=merge-duplicates,return=minimal",
        body: folderRows
      });
    }

    const previousMemberships = new Set(folders.flatMap((folder) => folder.favoriteIds.map((videoId) => `${folder.id}\u0000${videoId}`)));
    const nextMemberships = new Set(cleanFolders.flatMap((folder) => folder.favoriteIds.map((videoId) => `${folder.id}\u0000${videoId}`)));
    const addedMemberships = [...nextMemberships].filter((key) => !previousMemberships.has(key));
    if (addedMemberships.length) {
      await supabaseRequest(`/rest/v1/${FOLDER_VIDEO_TABLE}?on_conflict=user_id,folder_id,video_id`, {
        method: "POST",
        accessToken: session.accessToken,
        prefer: "resolution=merge-duplicates,return=minimal",
        body: addedMemberships.map((key) => {
          const [folderId, videoId] = key.split("\u0000");
          return { user_id: session.userId, folder_id: folderId, video_id: videoId };
        })
      });
    }
    for (const key of [...previousMemberships].filter((value) => !nextMemberships.has(value))) {
      const [folderId, videoId] = key.split("\u0000");
      // Foreign-key cascades remove these links with one request when an item
      // or a whole folder is deleted, so do not create hundreds of needless
      // VPN round trips while emptying Trash/the library.
      if (deletedItemIdSet.has(videoId) || deletedFolderIdSet.has(folderId)) continue;
      await supabaseRequest(`/rest/v1/${FOLDER_VIDEO_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&folder_id=eq.${encodeURIComponent(folderId)}&video_id=eq.${encodeURIComponent(videoId)}`, {
        method: "DELETE",
        accessToken: session.accessToken
      });
    }

    if (deletedItemIds.length) {
      await deleteFastRowsById(VIDEO_TABLE, "id", deletedItemIds, session);
      deleteCachedThumbnails(session.userId, deletedItemIds).catch(() => {});
    }
    if (deletedFolderIds.length) await deleteFastRowsById(FOLDER_TABLE, "id", deletedFolderIds, session);
  }

  async function persistVault(favorites = allFavorites, trash = trashFavorites, nextFolders = folders) {
    if (!activeCacheUserId || !cloudLibraryReady) throw new Error("Unlock your local library first.");
    const clean = favorites.map(normaliseFavorite).filter(Boolean);
    const cleanTrash = trash.map(normaliseDeletedFavorite).filter(Boolean);
    const cleanFolders = nextFolders.map(normaliseFolder).filter(Boolean);
    const actions = localDiff([...allFavorites, ...trashFavorites], [...clean, ...cleanTrash], folders, cleanFolders);
    await localVault.enqueue(activeCacheUserId, actions, { scope: LIBRARY_SCOPE });
    await localVault.status(activeCacheUserId, { state: "pending", message: "Saved on this device · sync pending" }, LIBRARY_SCOPE);
    await reloadLocalLibrary(true);
    wakeLocalSync();
  }

  async function showMainContent() {
    onboarding.classList.add("hidden");
    privateModeWarning.classList.add("hidden");
    authBox.classList.add("hidden");
    mainContent.classList.remove("hidden");
    setPopupLayout("library");
    cloudLibraryReady = false;
    addVideoBtn.disabled = true;
    try {
      const settings = await getSettings();
      headerFloatingButtonEnabled.checked = settings.floatingButtonEnabled;
      const identity = await localVault.identity(LIBRARY_SCOPE);
      if (!identity) {
        let email = "";
        try { email = (await getCloudSession()).email || ""; } catch (_) {
          email = (await storageGet(localStore, { [REMEMBERED_EMAIL_KEY]: "" }))[REMEMBERED_EMAIL_KEY] || "";
        }
        showScopeUnlock(email);
        return;
      }
      activeCacheUserId = identity.userId;
      await importPreviousLocalCache(identity.userId);
      await reloadLocalLibrary(true);
      importPreviousPosters(identity.userId).catch(() => {});
      wakeLocalSync();
      registerCurrentDevice().catch(() => {});
      showStatus("");
      setTimeout(() => runLinkSweep().catch(() => {}), 4000);
      Promise.resolve(globalThis.TissueBOXSocial?.start?.()).catch(() => {});
    } catch (error) {
      // A scope that has not been unlocked on this browser is an expected
      // first-use state, not a broken library. Keep the sign-in card calm and
      // reserve the red error treatment for genuine storage failures.
      if (/unlock your local library|sign in online once|offline library/i.test(error?.message || "")) {
        let email = "";
        try { email = (await getCloudSession()).email || ""; } catch (_) {
          email = (await storageGet(localStore, { [REMEMBERED_EMAIL_KEY]: "" }))[REMEMBERED_EMAIL_KEY] || "";
        }
        showScopeUnlock(email);
        return;
      }
      mainContent.classList.add("hidden");
      authBox.classList.remove("hidden");
      errorMsg.textContent = `Could not open the local library: ${error.message}`;
    }
  }

  async function authenticate(event) {
    event.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) { errorMsg.textContent = "Email and password are required."; return; }
    if (authMode === "signup" && password.length < 6) { errorMsg.textContent = "Password must be at least 6 characters."; return; }
    if (authMode === "signup" && password !== passwordConfirm.value) { errorMsg.textContent = "Passwords do not match."; return; }
    authBtn.disabled = true;
    errorMsg.textContent = "";
    let authData;
    try {
      if (pendingLocalRekey) {
        await localVault.unlock(pendingLocalRekey.authData.user.id, email, password, { scope: LIBRARY_SCOPE });
        await localVault.rewrapUnlocked(pendingLocalRekey.authData.user.id, pendingLocalRekey.password);
        await saveCloudSession(pendingLocalRekey.authData);
        pendingLocalRekey = null;
        await showMainContent();
        return;
      }
      if (authMode === "signup") {
        authData = await supabaseRequest(`/auth/v1/signup?redirect_to=${encodeURIComponent(PASSWORD_RESET_REDIRECT_URL)}`, { method: "POST", body: { email, password } });
        if (!authData?.session?.access_token && !authData?.access_token) {
          await storageSet(localStore, { [REMEMBERED_EMAIL_KEY]: email });
          setAuthScreen("login", email);
          emailInput.value = email;
          authHelp.textContent = "Confirm your email, then return here and sign in.";
          errorMsg.style.color = "var(--success)";
          errorMsg.textContent = "Confirmation email sent. Check your inbox and spam folder.";
          return;
        }
        authData = authData.session || authData;
      } else {
        authData = await supabaseRequest("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password }, timeoutMs: 6500 });
      }
      // Only use a cached device key after Supabase has accepted this password.
      try {
        await localVault.unlock(authData.user.id, email, password, { create: true, scope: LIBRARY_SCOPE });
      } catch (error) {
        if (error.code !== "LOCAL_PASSWORD") throw error;
        const migrated = await localVault.rewrapUnlocked(authData.user.id, password);
        if (!migrated.updated.includes(LIBRARY_SCOPE)) throw error;
        await localVault.unlock(authData.user.id, email, password, { scope: LIBRARY_SCOPE });
      }
      await localVault.rewrapUnlocked(authData.user.id, password);
      await saveCloudSession(authData);
      await showMainContent();
    } catch (error) {
      if (authData && error.code === "LOCAL_PASSWORD") {
        pendingLocalRekey = { authData, password };
        authTitle.textContent = "Password changed successfully";
        authHelp.textContent = "Your new password works. This device still has an archive encrypted with the old password. Enter it once to connect that archive to your new password and keep all offline changes.";
        emailInput.readOnly = true;
        document.querySelector('label[for="password-input"]').textContent = "Previous password · one-time archive unlock";
        authBtn.textContent = "Keep my library and finish";
        switchAuthBtn.classList.add("hidden");
        forgotPasswordBtn.classList.add("hidden");
        resetLocalCopyBtn.classList.remove("hidden");
        errorMsg.textContent = "";
      } else if (!authData && authMode === "login" && !error.status && !pendingLocalRekey) {
        try {
          await localVault.unlockOffline(email, password, { scope: LIBRARY_SCOPE });
          popupSessionGranted = true;
          await storageRemove(sessionStore, [CLOUD_SESSION_KEY, LOCAL_SYNC_SESSION_KEY]);
          await showMainContent();
          showStatus("Offline library unlocked. Connect and sign in online to resume cloud sync.");
        } catch (_) { errorMsg.textContent = "Could not sign in online or unlock this device. Check your password and connection."; }
      } else if (pendingLocalRekey && error.code === "LOCAL_PASSWORD") {
        errorMsg.textContent = "Enter the OLD password here once. Your NEW password is already saved for your TissueBOX account.";
      } else errorMsg.textContent = error.message || "Could not sign in.";
    } finally {
      passwordInput.value = "";
      passwordConfirm.value = "";
      authBtn.disabled = false;
    }
  }

  // Aktif sayfanın bağlamında çalışır; video afişi, küçük resmi ve mevcutsa süresini alır.
  // Bazı siteler kapak görselini chrome-extension:// kaynağından gelen isteğe
  // sonradan izin vermez. Uygun olduğunda görseli daha ekleme anında data URL
  // olarak saklamak, bu hotlink engelini aşar.
  async function extractVideoDetails(fast = true) {
    const toUrl = (value) => {
      if (!value) return "";
      try {
        const url = new URL(String(value).trim(), document.baseURI);
        return /^https?:$/.test(url.protocol) ? url.href : "";
      } catch (_) { return ""; }
    };
    const metaText = (selectors) => {
      for (const selector of selectors) {
        const element = document.querySelector(selector);
        const value = element && (element.content || element.getAttribute("content"));
        if (value && String(value).trim()) return String(value).trim();
      }
      return "";
    };
    const metaUrl = (selectors) => {
      for (const selector of selectors) {
        const element = document.querySelector(selector);
        const url = toUrl(element && (element.content || element.getAttribute("content") || element.href));
        if (url) return url;
      }
      return "";
    };
    const metaUrls = (selectors) => [...new Set(
      selectors.flatMap((selector) => [...document.querySelectorAll(selector)]
        .map((element) => toUrl(element.content || element.getAttribute("content") || element.href))
        .filter(Boolean))
    )];
    const cleanTitle = (value) => {
      const title = String(value || "").replace(/\s+/g, " ").trim();
      return /^(?:youtube|youtube\.com)$/i.test(title) ? "" : title;
    };
    const isYouTube = /(^|\.)youtube\.com$/i.test(location.hostname) || /^youtu\.be$/i.test(location.hostname);
    const youtubeVideoId = () => {
      try {
        const current = new URL(location.href);
        const fromQuery = current.searchParams.get("v");
        const fromPath = current.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/i)?.[1] || (current.hostname === "youtu.be" ? current.pathname.slice(1) : "");
        const id = String(fromQuery || fromPath || "").trim();
        return /^[\w-]{6,}$/.test(id) ? id : "";
      } catch (_) { return ""; }
    };
    const youtubeVideoObject = () => {
      const findVideo = (value, depth = 0) => {
        if (!value || depth > 8) return null;
        if (Array.isArray(value)) return value.map((item) => findVideo(item, depth + 1)).find(Boolean) || null;
        if (typeof value !== "object") return null;
        const type = value["@type"];
        if ((Array.isArray(type) ? type : [type]).some((item) => String(item).toLowerCase() === "videoobject")) return value;
        return Object.values(value).map((item) => findVideo(item, depth + 1)).find(Boolean) || null;
      };
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const result = findVideo(JSON.parse(script.textContent || ""));
          if (result) return result;
        } catch (_) { /* Geçersiz JSON-LD görmezden gelinir. */ }
      }
      return null;
    };
    const objectUrls = (value) => {
      if (Array.isArray(value)) return value.flatMap(objectUrls);
      if (value && typeof value === "object") return objectUrls(value.url || value.contentUrl || value.thumbnailUrl || value.image);
      const url = toUrl(value);
      return url ? [url] : [];
    };
    const readOEmbed = async () => {
      const link = document.querySelector('link[rel="alternate"][type*="oembed" i][href]');
      const endpoint = toUrl(link?.href);
      if (!endpoint) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      try {
        const response = await fetch(endpoint, { credentials: "include", cache: "force-cache", signal: controller.signal });
        if (!response.ok) return null;
        const data = await response.json();
        return data && typeof data === "object" ? data : null;
      } catch (_) { return null; }
      finally { clearTimeout(timer); }
    };
    const visibleArea = (element) => {
      if (!element) return 0;
      const rect = element.getBoundingClientRect();
      const width = Math.max(0, Math.min(innerWidth, rect.right) - Math.max(0, rect.left));
      const height = Math.max(0, Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top));
      return width * height;
    };
    const activeVideoElement = () => {
      const fullscreen = document.fullscreenElement;
      const items = [...document.querySelectorAll("video")].map((candidate) => ({ candidate, rect: candidate.getBoundingClientRect(), area: visibleArea(candidate) }));
      const fullscreenVideo = items.filter(({ candidate }) => fullscreen && (fullscreen === candidate || fullscreen.contains(candidate)))
        .sort((left, right) => right.area - left.area)[0]?.candidate;
      if (fullscreenVideo) return fullscreenVideo;
      const maxArea = Math.max(0, ...items.map(({ area }) => area));
      return items.filter(({ area }) => area >= Math.max(2500, maxArea * .35))
        .map((item) => ({ ...item, score: item.area + (!item.candidate.paused && !item.candidate.ended ? maxArea * .32 : 0)
          + (item.candidate.currentTime > 0 ? maxArea * .08 : 0)
          - Math.hypot(item.rect.left + item.rect.width / 2 - innerWidth / 2, item.rect.top + item.rect.height / 2 - innerHeight / 2) * 10 }))
        .sort((left, right) => right.score - left.score)[0]?.candidate || null;
    };
    const mediaScope = (activeVideo) => {
      if (!activeVideo) return document;
      const semantic = activeVideo.closest("article, [role='article'], figure, [data-testid*='post'], [data-e2e*='feed']");
      if (semantic) return semantic;
      let scope = activeVideo.parentElement;
      for (let depth = 0; scope && scope !== document.body && depth < 6; depth += 1, scope = scope.parentElement) {
        if (scope.querySelector("h1, h2, h3, [role='heading'], [data-testid*='title'], [data-e2e*='title'], [data-a-target*='title']")) return scope;
      }
      return activeVideo.parentElement?.parentElement || activeVideo.parentElement || document;
    };
    const isContentUrl = (value) => {
      try {
        const url = new URL(value, location.href);
        return /\/(?:video|videos|watch|clip|clips|reel|reels|shorts|status|post|posts|comments|live)(?:\/|$)/i.test(url.pathname)
          || [...url.searchParams.keys()].some((key) => /^(?:v|video|video_id|clip|story_fbid)$/i.test(key));
      } catch (_) { return false; }
    };
    const scopedContentUrl = (scope, activeVideo) => {
      const current = toUrl(location.href);
      if (isContentUrl(current)) return current;
      const currentUrl = new URL(current);
      const pageIdentity = [
        toUrl(document.querySelector('link[rel="canonical"]')?.href),
        metaUrl(['meta[property="og:url"]', 'meta[name="twitter:url"]'])
      ].find((candidate) => {
        if (!candidate) return false;
        const url = new URL(candidate);
        return url.origin === currentUrl.origin
          && ((url.pathname.replace(/\/$/, "") === currentUrl.pathname.replace(/\/$/, "") && url.search === currentUrl.search)
            || isContentUrl(candidate));
      });
      if (pageIdentity) return pageIdentity;
      const directLink = toUrl(activeVideo?.closest?.("a[href]")?.href);
      if (directLink && isContentUrl(directLink)) return directLink;
      const semanticScope = activeVideo?.closest?.("article, [role='article'], [data-testid*='post'], [data-e2e*='feed']");
      if (!semanticScope) return current;
      const links = [...(semanticScope.querySelectorAll?.("a[href]") || [])]
        .map((anchor) => toUrl(anchor.href))
        .filter((url) => url && isContentUrl(url));
      return links[0] || current;
    };
    const scopedTitle = (scope, activeVideo, siteName) => {
      const candidates = [
        ...[...document.querySelectorAll("[data-a-target*='stream-title'], [data-testid*='stream-title'], [data-test-selector*='stream-title']")]
          .slice(0, 20).map((element) => element.textContent || element.getAttribute("aria-label")),
        ...[...(scope?.querySelectorAll?.("h1, h2, h3, [role='heading'], figcaption, [data-testid*='title'], [data-testid*='message'], [data-testid*='caption'], [data-ad-rendering-role='story_message'], [data-e2e*='desc'], [data-e2e*='title'], [data-a-target*='title'], [aria-label*='title' i]") || [])]
          .slice(0, 40).map((element) => element.textContent || element.getAttribute("aria-label")),
        activeVideo?.getAttribute("aria-label"), activeVideo?.getAttribute("title")
      ].map(cleanTitle).filter(Boolean);
      const generic = /^(?:(?:.+\s)?(?:video|media)\s+player(?:\s.+)?|(?:.+\s)?medya oynatıcısı(?:\s.+)?|player|home|watch|watch live|videos?|popular videos?|discover(?: popular)? videos?|explore|for you|following|live|share|follow|subscribe|chat|settings|fullscreen|theater mode)$/i;
      return candidates.find((title) => title.length >= 3 && title.length <= 240
        && !generic.test(title) && title.toLowerCase() !== String(siteName || "").toLowerCase()) || "";
    };
    const currentVideoFrame = (activeVideo) => {
      if (!activeVideo || activeVideo.readyState < 2 || !activeVideo.videoWidth || !activeVideo.videoHeight) return "";
      try {
        const scale = Math.min(1, 640 / activeVideo.videoWidth, 640 / activeVideo.videoHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(activeVideo.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(activeVideo.videoHeight * scale));
        const context = canvas.getContext("2d", { alpha: false });
        context.drawImage(activeVideo, 0, 0, canvas.width, canvas.height);
        const sample = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let light = 0;
        for (let index = 0; index < sample.length; index += Math.max(4, Math.floor(sample.length / 400 / 4) * 4)) {
          light += sample[index] + sample[index + 1] + sample[index + 2];
        }
        if (light < 1200) return "";
        return canvas.toDataURL("image/webp", .78);
      } catch (_) { return ""; }
    };
    const pageImageCandidates = (scope = document, activeVideo = null) => {
      const scored = [];
      const videoRect = activeVideo?.getBoundingClientRect();
      for (const image of [...(scope?.querySelectorAll?.("img") || [])].slice(0, 180)) {
        const srcset = image.getAttribute("srcset") || image.getAttribute("data-srcset") || "";
        const fromSrcset = srcset.split(",").map((item) => item.trim().split(/\s+/)[0]).filter(Boolean).pop();
        const url = toUrl(image.currentSrc || image.getAttribute("src") || image.getAttribute("data-src") || image.getAttribute("data-lazy-src") || fromSrcset);
        if (!url) continue;
        const context = `${image.alt || ""} ${image.className || ""} ${image.id || ""} ${image.getAttribute("data-testid") || ""}`.toLowerCase();
        const width = Math.max(Number(image.naturalWidth) || 0, Number(image.width) || 0, image.getBoundingClientRect().width || 0);
        const height = Math.max(Number(image.naturalHeight) || 0, Number(image.height) || 0, image.getBoundingClientRect().height || 0);
        let score = 0;
        if (/thumbnail|thumb|poster|preview|cover|video|player/.test(context)) score += 8;
        if (/avatar|profile|logo|icon|emoji/.test(context)) score -= 12;
        if (width >= 220 && height >= 120) score += 3;
        if (image.closest("video, article, main, [role='main'], [data-testid*='video']")) score += 2;
        if (videoRect) {
          const rect = image.getBoundingClientRect();
          const overlapWidth = Math.max(0, Math.min(rect.right, videoRect.right) - Math.max(rect.left, videoRect.left));
          const overlapHeight = Math.max(0, Math.min(rect.bottom, videoRect.bottom) - Math.max(rect.top, videoRect.top));
          if (overlapWidth * overlapHeight > 5000) score += 24;
        }
        if (score > 0) scored.push({ url, score });
      }
      return [...new Set(scored.sort((left, right) => right.score - left.score).map((item) => item.url))].slice(0, 12);
    };
    const backgroundImageCandidates = (scope = document, activeVideo = null) => {
      const scored = [];
      const videoRect = activeVideo?.getBoundingClientRect();
      const nodes = new Set();
      let parent = activeVideo;
      for (let depth = 0; parent && depth < 7; depth += 1, parent = parent.parentElement) nodes.add(parent);
      for (const element of [...(scope?.querySelectorAll?.("[style], [class*='poster' i], [class*='thumbnail' i], [class*='preview' i], [class*='cover' i]") || [])].slice(0, 180)) nodes.add(element);
      for (const element of nodes) {
        let background = "";
        try { background = getComputedStyle(element).backgroundImage || ""; } catch (_) { continue; }
        const urls = [...background.matchAll(/url\((['"]?)(.*?)\1\)/g)].map((match) => toUrl(match[2])).filter(Boolean);
        if (!urls.length) continue;
        const rect = element.getBoundingClientRect();
        const context = `${element.className || ""} ${element.id || ""} ${element.getAttribute?.("data-testid") || ""}`.toLowerCase();
        let score = /poster|thumbnail|preview|cover|video|player/.test(context) ? 10 : 0;
        if (/avatar|profile|logo|icon|emoji/.test(context)) score -= 15;
        if (rect.width >= 220 && rect.height >= 120) score += 4;
        if (videoRect) {
          const overlapWidth = Math.max(0, Math.min(rect.right, videoRect.right) - Math.max(rect.left, videoRect.left));
          const overlapHeight = Math.max(0, Math.min(rect.bottom, videoRect.bottom) - Math.max(rect.top, videoRect.top));
          if (overlapWidth * overlapHeight > 5000) score += 28;
        }
        if (element === activeVideo || element.contains?.(activeVideo)) score += 14;
        if (score > 0) urls.forEach((url) => scored.push({ url, score }));
      }
      return [...new Set(scored.sort((left, right) => right.score - left.score).map((item) => item.url))].slice(0, 10);
    };
    const scriptThumbnailCandidates = () => {
      const urls = [];
      const pattern = /"(?:thumbnail(?:_url|Url)?|poster|preview(?:_url|Url)?|image)"\s*:\s*"((?:\\.|[^"\\])+)"/g;
      for (const script of [...document.scripts].slice(0, 100)) {
        const text = (script.textContent || "").slice(0, 750000);
        for (const match of text.matchAll(pattern)) {
          let raw = match[1];
          try { raw = JSON.parse(`"${raw}"`); } catch (_) { raw = raw.replace(/\\u0026/g, "&").replace(/\\\//g, "/"); }
          const url = toUrl(raw);
          if (url) urls.push(url);
          if (urls.length >= 16) return [...new Set(urls)];
        }
      }
      return [...new Set(urls)];
    };
    const contextualScriptThumbnailCandidates = () => {
      const canonicalHref = toUrl(document.querySelector('link[rel="canonical"]')?.href);
      const lastPathPart = location.pathname.split("/").filter(Boolean).pop() || "";
      const markers = [...new Set([canonicalHref, location.href, lastPathPart])]
        .map((value) => String(value || "").trim()).filter((value) => value.length >= 5);
      if (!markers.length) return [];
      const urls = [];
      const imageProperty = /"(?:thumbnail(?:_url|Url)?|poster(?:_url|Url)?|preview(?:_url|Url)?|image(?:_url|Url)?)"\s*:\s*"((?:\\.|[^"\\])+)"/g;
      for (const script of [...document.scripts].slice(0, 100)) {
        const text = (script.textContent || "").slice(0, 1000000);
        if (!text) continue;
        const marker = markers.find((value) => text.includes(value) || text.includes(value.replace(/\//g, "\\/")));
        if (!marker) continue;
        const plainIndex = text.indexOf(marker);
        const escapedIndex = text.indexOf(marker.replace(/\//g, "\\/"));
        const center = Math.max(plainIndex, escapedIndex, 0);
        const nearby = text.slice(Math.max(0, center - 50000), Math.min(text.length, center + 50000));
        for (const match of nearby.matchAll(imageProperty)) {
          let raw = match[1];
          try { raw = JSON.parse(`"${raw}"`); } catch (_) { raw = raw.replace(/\\u0026/g, "&").replace(/\\\//g, "/"); }
          const url = toUrl(raw);
          if (url) urls.push(url);
          if (urls.length >= 10) return [...new Set(urls)];
        }
      }
      return [...new Set(urls)];
    };
    const playerSurfaceCandidates = (activeVideo) => {
      if (!activeVideo) return [];
      const videoRect = activeVideo.getBoundingClientRect();
      const videoArea = Math.max(1, videoRect.width * videoRect.height);
      const nodes = new Set([activeVideo]);
      let parent = activeVideo.parentElement;
      for (let depth = 0; parent && parent !== document.body && depth < 6; depth += 1, parent = parent.parentElement) {
        nodes.add(parent);
        for (const element of [...parent.querySelectorAll("img, [style], [class*='poster' i], [class*='preview' i], [class*='cover' i]")].slice(0, 100)) nodes.add(element);
      }
      const results = [];
      const add = (value, score) => { const url = toUrl(value); if (url) results.push({ url, score }); };
      for (const element of nodes) {
        const rect = element.getBoundingClientRect();
        const overlapWidth = Math.max(0, Math.min(rect.right, videoRect.right) - Math.max(rect.left, videoRect.left));
        const overlapHeight = Math.max(0, Math.min(rect.bottom, videoRect.bottom) - Math.max(rect.top, videoRect.top));
        const overlap = overlapWidth * overlapHeight;
        const wrapsPlayer = element !== activeVideo && element.contains?.(activeVideo)
          && rect.width >= videoRect.width * .7 && rect.height >= videoRect.height * .7;
        if (overlap < Math.max(4000, videoArea * .3) && !wrapsPlayer) continue;
        if (element instanceof HTMLImageElement) {
          const srcset = element.getAttribute("srcset") || element.getAttribute("data-srcset") || "";
          const srcsetUrl = srcset.split(",").map((item) => item.trim().split(/\s+/)[0]).filter(Boolean).pop();
          add(element.currentSrc || element.getAttribute("src") || element.getAttribute("data-src") || element.getAttribute("data-lazy-src") || srcsetUrl, overlap / videoArea + 2);
        }
        for (const pseudo of [null, "::before", "::after"]) {
          let background = "";
          try { background = getComputedStyle(element, pseudo).backgroundImage || ""; } catch (_) { continue; }
          for (const match of background.matchAll(/url\((['"]?)(.*?)\1\)/g)) add(match[2], overlap / videoArea + (wrapsPlayer ? 1 : 0));
        }
      }
      return [...new Set(results.sort((left, right) => right.score - left.score).map((item) => item.url))].slice(0, 8);
    };
    const youtubePlayerResponse = () => {
      try {
        const response = window.ytInitialPlayerResponse;
        if (response && typeof response === "object") return response;
        const encoded = window.ytplayer?.config?.args?.player_response;
        return typeof encoded === "string" ? JSON.parse(encoded) : null;
      } catch (_) { return null; }
    };
    const qualityFromHeight = (height) => {
      const value = Number(height);
      if (!Number.isFinite(value) || value < 144) return "";
      if (value >= 4320) return "8K";
      if (value >= 2160) return "4K";
      return `${Math.round(value)}p`;
    };
    const highestYoutubeQuality = (player, video) => {
      const labels = [];
      const formats = [...(player?.streamingData?.formats || []), ...(player?.streamingData?.adaptiveFormats || [])];
      formats.forEach((format) => labels.push(format.qualityLabel || qualityFromHeight(format.height)));
      // Yüzen düğmenin çalıştığı bazı sayfalarda player nesnesi sınırlı
      // olabiliyor; sayfanın JSON verisindeki qualityLabel değerleri yedektir.
      for (const script of document.scripts) {
        const text = script.textContent || "";
        for (const match of text.matchAll(/"qualityLabel"\s*:\s*"([^"\\]+)"/g)) labels.push(match[1]);
      }
      let maxHeight = 0;
      labels.forEach((label) => {
        const height = String(label || "").match(/(\d{3,4})p/i)?.[1];
        maxHeight = Math.max(maxHeight, Number(height || 0));
      });
      return qualityFromHeight(maxHeight) || "";
    };

    const durationFrom = (value) => {
      if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
      const text = String(value || "").trim();
      if (!text) return 0;
      if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
      const iso = text.match(/^P(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
      if (iso) return Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0);
      if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) {
        return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
      }
      const clocks = [...text.matchAll(/(?:^|\D)(\d{1,3}:\d{2}(?::\d{2})?)(?=\D|$)/g)];
      if (clocks.length) return clocks[clocks.length - 1][1].split(":").reduce((total, part) => total * 60 + Number(part), 0);
      let humanSeconds = 0;
      let hasHumanPart = false;
      for (const part of text.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi)) {
        const amount = Number(part[1]);
        const unit = part[2].toLowerCase();
        humanSeconds += amount * (unit.startsWith("h") ? 3600 : unit.startsWith("m") ? 60 : 1);
        hasHumanPart = true;
      }
      if (hasHumanPart) return humanSeconds;
      return 0;
    };
    const jsonLdDuration = () => {
      const inspect = (value, depth = 0) => {
        if (!value || depth > 9) return 0;
        if (Array.isArray(value)) return value.map((item) => inspect(item, depth + 1)).find(Boolean) || 0;
        if (typeof value !== "object") return 0;
        for (const key of ["duration", "videoDuration", "durationSeconds", "lengthSeconds", "totalDuration"]) {
          const result = durationFrom(value[key]);
          if (result) return result;
        }
        for (const child of Object.values(value)) {
          const result = inspect(child, depth + 1);
          if (result) return result;
        }
        return 0;
      };
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const result = inspect(JSON.parse(script.textContent || ""));
          if (result) return result;
        } catch (_) { /* Geçersiz JSON-LD görmezden gelinir. */ }
      }
      return 0;
    };
    const contextualScriptDuration = () => {
      const canonicalHref = toUrl(document.querySelector('link[rel="canonical"]')?.href);
      const lastPathPart = location.pathname.split("/").filter(Boolean).pop() || "";
      const markers = [...new Set([canonicalHref, location.href, lastPathPart])]
        .map((value) => String(value || "").trim()).filter((value) => value.length >= 5);
      const property = /"(?:duration|videoDuration|durationSeconds|lengthSeconds)"\s*:\s*(?:"([^"\\]+)"|(\d+(?:\.\d+)?))/g;
      let best = null;
      let inspectedCharacters = 0;
      for (const script of [...document.scripts].slice(0, 80)) {
        if (inspectedCharacters >= 4000000) break;
        const text = (script.textContent || "").slice(0, Math.min(1000000, 4000000 - inspectedCharacters));
        inspectedCharacters += text.length;
        const marker = markers.find((value) => text.includes(value) || text.includes(value.replace(/\//g, "\\/")));
        if (!marker) continue;
        const markerIndex = Math.max(text.indexOf(marker), text.indexOf(marker.replace(/\//g, "\\/")), 0);
        const start = Math.max(0, markerIndex - 50000);
        const nearby = text.slice(start, Math.min(text.length, markerIndex + 50000));
        for (const match of nearby.matchAll(property)) {
          const seconds = durationFrom(match[1] || match[2]);
          if (!seconds || seconds > 2592000) continue;
          const distance = Math.abs(start + (match.index || 0) - markerIndex);
          if (!best || distance < best.distance) best = { seconds, distance };
        }
      }
      return best?.seconds || 0;
    };
    const durationFromPlayer = (video, scope) => {
      if (!video) return 0;
      const direct = [video.duration, video.getAttribute("duration"), video.dataset?.duration, video.dataset?.videoDuration]
        .map(durationFrom).find((seconds) => seconds > 0 && seconds < 2592000);
      if (direct) return direct;
      try {
        if (video.seekable?.length) {
          const end = Number(video.seekable.end(video.seekable.length - 1));
          if (Number.isFinite(end) && end > 0 && end < 2592000) return end;
        }
      } catch (_) { /* The media timeline may not be readable yet. */ }
      const roots = [...new Set([
        video.parentElement,
        video.closest?.('[role="application"], [class*="player" i], [data-testid*="player" i], [data-a-target*="player" i]'),
        scope
      ].filter(Boolean))];
      const candidates = [];
      for (const root of roots.slice(0, 3)) {
        const nodes = root.querySelectorAll?.('time[datetime], [data-duration], [data-video-duration], [aria-label*="duration" i], [class*="duration" i], [class*="time" i], [data-testid*="duration" i], [data-testid*="time" i]') || [];
        for (const node of [...nodes].slice(0, 50)) {
          const values = [node.getAttribute("datetime"), node.getAttribute("data-duration"), node.getAttribute("data-video-duration"), node.getAttribute("aria-label"), node.textContent];
          for (const value of values) {
            const seconds = durationFrom(value);
            if (seconds > 0 && seconds < 2592000) candidates.push(seconds);
          }
        }
        if (candidates.length) break;
      }
      return candidates.length ? Math.max(...candidates) : 0;
    };
    const waitForDuration = async (video) => {
      if (!video) return 0;
      if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
      await new Promise((resolve) => {
        const finish = () => { video.removeEventListener("loadedmetadata", finish); resolve(); };
        video.addEventListener("loadedmetadata", finish, { once: true });
        setTimeout(finish, 700);
      });
      return durationFromPlayer(video, mediaScope(video));
    };
    const saveThumbnailInline = async (url) => {
      if (!url) return "";
      try {
        // Some video CDNs only return the image when the request comes from
        // the original video page, so keep the page's normal request context.
        const response = await fetch(url, { credentials: "include", cache: "force-cache" });
        const contentType = response.headers.get("content-type") || "";
        if (!response.ok || !contentType.startsWith("image/")) return "";
        const image = await response.blob();
        if (!image.size || image.size > 1_000_000) return "";
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.addEventListener("load", () => resolve(typeof reader.result === "string" ? reader.result : ""), { once: true });
          reader.addEventListener("error", () => resolve(""), { once: true });
          reader.readAsDataURL(image);
        });
      } catch (_) { return ""; }
    };

    // Keep the selected player deterministic. Recommendation rails often contain
    // their own videos/posters; scoring every media element can accidentally pick
    // one of those after the page updates. The first visible player was the
    // reliable behaviour used by the previously working extractor.
    const video = activeVideoElement() || document.querySelector("video");
    const scope = mediaScope(video);
    const oEmbed = await readOEmbed();
    const oEmbedThumbnails = [...new Set([
      ...objectUrls(oEmbed?.thumbnail_url),
      ...objectUrls(oEmbed?.thumbnailUrl)
    ])];
    const structuredVideo = youtubeVideoObject();
    const youtubeData = isYouTube ? structuredVideo : null;
    const youtubePlayer = isYouTube ? youtubePlayerResponse() : null;
    const youtubeId = isYouTube ? youtubeVideoId() : "";
    const videoDuration = fast ? (Number.isFinite(video?.duration) ? video.duration : 0) : await waitForDuration(video);
    const metaDuration = [
      metaText(['meta[property="video:duration"]', 'meta[name="twitter:duration"]', 'meta[itemprop="duration"]']),
      ...[...document.querySelectorAll("[data-duration], [data-video-duration]")].slice(0, 20).map((element) => element.getAttribute("data-duration") || element.getAttribute("data-video-duration"))
    ].map(durationFrom).find(Boolean) || 0;
    const seconds = videoDuration || metaDuration || durationFrom(oEmbed?.duration) || jsonLdDuration() || contextualScriptDuration() || durationFromPlayer(video, scope);
    const poster = toUrl(video?.poster || video?.getAttribute("poster"));
    const currentFrame = currentVideoFrame(video);
    const openGraphThumbnails = metaUrls([
      'meta[property="og:image:secure_url"]', 'meta[property="og:image"]',
      'meta[property="twitter:image"]', 'meta[name="twitter:image"]',
      'meta[name="twitter:image:src"]', 'meta[property="twitter:player:image"]', 'meta[name="twitter:player:image"]',
      'meta[property="video:thumbnail"]', 'meta[name="thumbnail"]', 'meta[itemprop="thumbnailUrl"]',
      'meta[itemprop="image"]', 'link[rel="image_src"]', 'link[rel="preload"][as="image"]'
    ]);
    const structuredThumbnails = [...new Set([
      ...objectUrls(structuredVideo?.thumbnailUrl),
      ...objectUrls(structuredVideo?.image)
    ])];
    const youtubeDataThumbnail = toUrl(Array.isArray(youtubeData?.thumbnailUrl) ? youtubeData.thumbnailUrl[0] : youtubeData?.thumbnailUrl);
    const youtubePlayerThumbnails = [...(youtubePlayer?.videoDetails?.thumbnail?.thumbnails || [])].map((item) => toUrl(item?.url)).filter(Boolean);
    const youtubePlayerThumbnail = youtubePlayerThumbnails[youtubePlayerThumbnails.length - 1] || "";
    const youtubeMaxThumbnail = youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg` : "";
    const youtubeFallbackThumbnail = youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : "";
    const primaryCandidates = isYouTube
      ? [youtubeMaxThumbnail, youtubeFallbackThumbnail, youtubePlayerThumbnail, youtubeDataThumbnail, poster, ...openGraphThumbnails, ...structuredThumbnails]
      : [currentFrame, ...oEmbedThumbnails, poster, ...playerSurfaceCandidates(video), ...contextualScriptThumbnailCandidates(), ...openGraphThumbnails, ...structuredThumbnails];
    // DOM image/background scans are useful on feed pages, but on a dedicated
    // video page they also see the "next/related" cards. Never let those cards
    // become the saved video's cover.
    const fallbackCandidates = isContentUrl(location.href)
      ? [...contextualScriptThumbnailCandidates(), ...playerSurfaceCandidates(video)]
      : [...backgroundImageCandidates(scope, video), ...pageImageCandidates(scope, video), ...scriptThumbnailCandidates(), ...pageImageCandidates(document, video)];
    const thumbnailCandidates = [...new Set([...primaryCandidates, ...fallbackCandidates].filter(Boolean))];
    let inlineThumbnail = "";
    let thumbnailUrl = thumbnailCandidates[0] || "";
    for (const candidate of (fast ? [] : thumbnailCandidates)) {
      inlineThumbnail = await saveThumbnailInline(candidate);
      if (inlineThumbnail) {
        thumbnailUrl = candidate;
        break;
      }
    }
    const canonical = toUrl(document.querySelector('link[rel="canonical"]')?.href);
    const siteName = metaText(['meta[property="og:site_name"]']) || location.hostname.replace(/^www\./, "");
    const nearbyTitle = scopedTitle(scope, video, siteName);
    const contentUrl = isYouTube ? (canonical || scopedContentUrl(scope, video)) : scopedContentUrl(scope, video);
    const youtubeTitle = cleanTitle(youtubePlayer?.videoDetails?.title)
      || cleanTitle(youtubeData?.name)
      || cleanTitle(metaText(['meta[itemprop="name"]', 'meta[name="title"]', 'meta[property="og:title"]', 'meta[name="twitter:title"]']))
      || cleanTitle(document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1 yt-formatted-string, h1')?.textContent)
      || cleanTitle(document.title.replace(/\s*-\s*YouTube$/i, ""));
    return {
      pageUrl: location.href,
      url: contentUrl || location.href,
      canonicalUrl: contentUrl || location.href,
      title: isYouTube ? (youtubeTitle || "YouTube video") : cleanTitle(oEmbed?.title) || nearbyTitle || cleanTitle(metaText(['meta[property="og:title"]', 'meta[name="twitter:title"]', 'meta[property="twitter:title"]'])) || cleanTitle(structuredVideo?.name) || cleanTitle(document.title) || "Video page",
      source: isYouTube ? "YouTube" : cleanTitle(oEmbed?.provider_name) || siteName,
      // Prefer a frame from the selected player when the browser allows it;
      // protected/cross-origin players safely fall back to their own poster.
      thumbnail: inlineThumbnail || thumbnailUrl,
      thumbnailFallback: inlineThumbnail ? "" : (thumbnailCandidates.find((candidate) => candidate !== thumbnailUrl) || ""),
      thumbnailCandidates,
      durationSeconds: Number.isFinite(seconds) && seconds > 0 && seconds !== Infinity ? Math.round(seconds) : null,
      qualityLabel: isYouTube ? highestYoutubeQuality(youtubePlayer, video) : ""
    };
  }

  function queryActiveTab() {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(tabs[0]));
    });
  }

  function openFullPageLibrary() {
    const page = new URL(chrome.runtime.getURL("popup.html"));
    page.searchParams.set("view", "library");
    chrome.tabs.create({ url: page.href });
  }

  function executeVideoDetails(tabId, world) {
    return new Promise((resolve, reject) => {
      chrome.scripting.executeScript({ target: { tabId }, world, func: extractVideoDetails, args: [false] }, (items) => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(items?.[0]?.result));
    });
  }

  async function injectVideoDetails(tabId) {
    try {
      // MAIN reads the page's original poster and og:image in its normal
      // network context; it never creates a screenshot or video frame.
      return await executeVideoDetails(tabId, "MAIN");
    } catch (_) {
      // Eski Opera sürümlerinde MAIN desteklenmezse diğer siteler için önceki
      // güvenli izole bağlama geri dönülür.
      return executeVideoDetails(tabId, "ISOLATED");
    }
  }

  function cacheOriginalThumbnail(details) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "tissuebox-thumbnail-fallback", details }, (response) => {
        if (chrome.runtime.lastError) return resolve(details);
        const thumbnail = safeThumbnail(response?.thumbnail);
        const thumbnailFallback = safeThumbnail(response?.thumbnailFallback);
        resolve({ ...details, thumbnail: thumbnail || safeThumbnail(details?.thumbnail), thumbnailFallback });
      });
    });
  }

  addVideoBtn.addEventListener("click", async () => {
    addVideoBtn.disabled = true;
    showStatus("Reading video details from this page…");
    try {
      const tab = await queryActiveTab();
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) throw new Error("This page cannot be saved. Open a video page first.");
      const details = await injectVideoDetails(tab.id);
      if (!details?.url) throw new Error("Could not read page details.");
      const comparisonUrl = details.canonicalUrl || details.url;
      if (allFavorites.some((favorite) => (favorite.canonicalUrl || favorite.url) === comparisonUrl)) {
        showStatus("This video is already in your library.", "success");
        return;
      }
      const result = await new Promise((resolve, reject) => chrome.runtime.sendMessage({ type: "tissuebox-local-save-video", details, tabId: tab.id }, result => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result)));
      if (result?.error) throw new Error(result.error);
      await reloadLocalLibrary(true);
      showStatus(result?.message || "Saved on this device.", "success");
    } catch (error) {
      showStatus(error.message || "Video could not be saved.", "error");
    } finally {
      addVideoBtn.disabled = false;
    }
  });

  function closeCustomSelects(except = null) {
    document.querySelectorAll(".select-menu.is-open").forEach((menu) => {
      if (menu === except) return;
      menu.classList.remove("is-open");
      menu.querySelector(".select-options").classList.add("hidden");
      menu.querySelector(".select-trigger").setAttribute("aria-expanded", "false");
    });
  }

  function rebuildCustomSelect(select) {
    const menu = select.closest(".select-menu");
    if (!menu) return;
    const trigger = menu.querySelector(".select-trigger");
    const triggerLabel = trigger.querySelector("span");
    const optionsBox = menu.querySelector(".select-options");
    const selectedOption = select.options[select.selectedIndex] || select.options[0];
    triggerLabel.textContent = selectedOption ? selectedOption.textContent : "Select";
    optionsBox.replaceChildren();
    [...select.options].forEach((option) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "select-option";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.selected));
      item.textContent = option.textContent;
      item.addEventListener("click", () => {
        select.value = option.value;
        closeCustomSelects();
        select.dispatchEvent(new Event("change"));
      });
      optionsBox.appendChild(item);
    });
  }

  function initialiseCustomSelect(select) {
    const menu = select.closest(".select-menu");
    const trigger = menu.querySelector(".select-trigger");
    const optionsBox = menu.querySelector(".select-options");
    trigger.addEventListener("click", () => {
      const opening = !menu.classList.contains("is-open");
      closeCustomSelects(menu);
      menu.classList.toggle("is-open", opening);
      optionsBox.classList.toggle("hidden", !opening);
      trigger.setAttribute("aria-expanded", String(opening));
    });
    rebuildCustomSelect(select);
  }

  function applyCardColumns(value) {
    cardColumns = [2, 3, 4].includes(Number(value)) ? Number(value) : 3;
    favoritesList.classList.remove("columns-2", "columns-3", "columns-4");
    favoritesList.classList.add(`columns-${cardColumns}`);
    cardColumnsControl.querySelectorAll(".column-choice").forEach((button) => {
      const active = Number(button.dataset.columns) === cardColumns;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  async function setCardColumns(value) {
    const oldScroll = currentLibraryScrollTop();
    applyCardColumns(value);
    renderFavorites(oldScroll);
    const key = IS_FULL_PAGE_LIBRARY ? FULL_PAGE_CARD_COLUMNS_KEY : CARD_COLUMNS_KEY;
    await storageSet(localStore, { [key]: cardColumns });
  }

  async function restoreCardColumns() {
    const key = IS_FULL_PAGE_LIBRARY ? FULL_PAGE_CARD_COLUMNS_KEY : CARD_COLUMNS_KEY;
    const defaultColumns = IS_FULL_PAGE_LIBRARY ? 4 : 3;
    const stored = await storageGet(localStore, { [key]: defaultColumns });
    applyCardColumns(stored[key]);
  }

  function updateFolderCarouselControls() {
    const maxScroll = Math.max(0, folderCarouselViewport.scrollWidth - folderCarouselViewport.clientWidth);
    folderScrollPrev.disabled = folderCarouselViewport.scrollLeft <= 2;
    folderScrollNext.disabled = folderCarouselViewport.scrollLeft >= maxScroll - 2;
  }

  function scrollFolderCarousel(direction) {
    folderCarouselViewport.scrollBy({ left: direction * 165, behavior: "smooth" });
    setTimeout(updateFolderCarouselControls, 220);
  }

  function uncategorizedFavoriteIds() {
    const assigned = new Set(folders.flatMap((folder) => folder.favoriteIds || []));
    return allFavorites.filter((favorite) => !assigned.has(favorite.id)).map((favorite) => favorite.id);
  }

  function uncategorizedFolder() {
    return { id: UNCATEGORIZED_FOLDER_ID, name: "Uncategorized", favoriteIds: uncategorizedFavoriteIds(), smart: true };
  }

  function unavailableFavoriteIds() {
    return allFavorites.filter((favorite) => favorite.availability?.state === "unavailable").map((favorite) => favorite.id);
  }

  function unavailableFolder() {
    return { id: UNAVAILABLE_FOLDER_ID, name: "Unavailable", favoriteIds: unavailableFavoriteIds(), smart: true };
  }

  function displayFolders() {
    return [...folders, uncategorizedFolder()].sort((first, second) => first.name.localeCompare(second.name, "en", { sensitivity: "base" }));
  }

  function sortedRealFolders() {
    return [...folders].sort((first, second) => first.name.localeCompare(second.name, "en", { sensitivity: "base", numeric: true }));
  }

  function activeFolderForView() {
    if (activeFolderId === UNCATEGORIZED_FOLDER_ID) return uncategorizedFolder();
    if (activeFolderId === UNAVAILABLE_FOLDER_ID) return unavailableFolder();
    return folders.find((folder) => folder.id === activeFolderId) || null;
  }

  function renderFolderCarousel() {
    renderFullPageSidebar();
    const uncategorized = uncategorizedFolder();
    smartFolderShelf.classList.toggle("hidden", isTrashView);
    panelUncategorized.classList.toggle("is-active", activeFolderId === UNCATEGORIZED_FOLDER_ID);
    panelUncategorized.setAttribute("aria-current", activeFolderId === UNCATEGORIZED_FOLDER_ID ? "page" : "false");
    panelUncategorizedCount.textContent = String(uncategorized.favoriteIds.length);
    const unavailableCount = unavailableFavoriteIds().length;
    panelUnavailable.classList.toggle("hidden", !unavailableCount && activeFolderId !== UNAVAILABLE_FOLDER_ID);
    panelUnavailable.classList.toggle("is-active", activeFolderId === UNAVAILABLE_FOLDER_ID);
    panelUnavailable.setAttribute("aria-current", activeFolderId === UNAVAILABLE_FOLDER_ID ? "page" : "false");
    panelUnavailableCount.textContent = String(unavailableCount);
    folderCarousel.classList.toggle("hidden", isTrashView || folders.length === 0);
    folderCarouselList.replaceChildren();
    const currentFavoriteIds = new Set(allFavorites.map((favorite) => favorite.id));
    sortedRealFolders().forEach((folder) => {
      const chip = document.createElement("div");
      chip.className = `folder-chip${folder.id === activeFolderId ? " is-active" : ""}`;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "folder-chip-open";
      open.textContent = folder.name;
      open.title = folder.name;
      open.addEventListener("click", () => openFolder(folder.id));
      const count = document.createElement("span");
      count.className = "folder-chip-count";
      count.textContent = String((folder.favoriteIds || []).filter((id) => currentFavoriteIds.has(id)).length);
      count.setAttribute("aria-label", "Number of videos in this folder");
      chip.append(open, count);
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "folder-chip-rename";
      rename.title = `Rename ${folder.name}`;
      rename.setAttribute("aria-label", `Rename ${folder.name}`);
      rename.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16.5-.5 4 4-.5L18.7 8.8l-3.5-3.5L4 16.5Z"></path><path d="m13.8 6.7 3.5 3.5"></path></svg>';
      rename.addEventListener("click", () => openRenameFolderDialog(folder.id));
      chip.appendChild(rename);
      folderCarouselList.appendChild(chip);
    });
    requestAnimationFrame(updateFolderCarouselControls);
  }

  function renderFullPageSidebar() {
    if (!IS_FULL_PAGE_LIBRARY || !librarySidebar) return;
    const currentFavoriteIds = new Set(allFavorites.map((favorite) => favorite.id));
    sidebarAllCount.textContent = String(allFavorites.length);
    sidebarTrashCount.textContent = String(trashFavorites.length);
    sidebarUncategorizedCount.textContent = String(uncategorizedFavoriteIds().length);
    const sidebarUnavailableTotal = unavailableFavoriteIds().length;
    sidebarUnavailable.classList.toggle("hidden", !sidebarUnavailableTotal && activeFolderId !== UNAVAILABLE_FOLDER_ID);
    sidebarUnavailable.classList.toggle("is-active", activeFolderId === UNAVAILABLE_FOLDER_ID);
    sidebarUnavailable.setAttribute("aria-current", activeFolderId === UNAVAILABLE_FOLDER_ID ? "page" : "false");
    sidebarUnavailableCount.textContent = String(sidebarUnavailableTotal);
    sidebarAllVideos.classList.toggle("is-active", !isTrashView && !activeFolderId);
    sidebarTrash.classList.toggle("is-active", isTrashView);
    sidebarUncategorized.classList.toggle("is-active", activeFolderId === UNCATEGORIZED_FOLDER_ID);
    sidebarAllVideos.setAttribute("aria-current", !isTrashView && !activeFolderId ? "page" : "false");
    sidebarTrash.setAttribute("aria-current", isTrashView ? "page" : "false");
    sidebarUncategorized.setAttribute("aria-current", activeFolderId === UNCATEGORIZED_FOLDER_ID ? "page" : "false");
    sidebarFolderList.replaceChildren();
    [...folders].sort((first, second) => first.name.localeCompare(second.name, "en", { sensitivity: "base" })).forEach((folder) => {
      const row = document.createElement("div");
      row.className = `library-folder-row${folder.smart ? " is-smart" : ""}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `library-folder-item${folder.id === activeFolderId ? " is-active" : ""}`;
      button.title = folder.name;
      button.setAttribute("aria-current", folder.id === activeFolderId ? "page" : "false");
      const marker = document.createElement("span");
      marker.className = "library-folder-marker";
      marker.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5h6l1.8 2H20.5v8.8c0 .9-.8 1.7-1.7 1.7H5.2c-.9 0-1.7-.8-1.7-1.7V7.5Z"></path></svg>';
      const name = document.createElement("span");
      name.className = "library-folder-name";
      name.textContent = folder.name;
      const count = document.createElement("b");
      count.textContent = String((folder.favoriteIds || []).filter((id) => currentFavoriteIds.has(id)).length);
      button.append(marker, name, count);
      button.addEventListener("click", () => openFolder(folder.id));
      row.appendChild(button);
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "library-folder-rename";
      rename.title = `Rename ${folder.name}`;
      rename.setAttribute("aria-label", `Rename ${folder.name}`);
      rename.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16.5-.5 4 4-.5L18.7 8.8l-3.5-3.5L4 16.5Z"></path><path d="m13.8 6.7 3.5 3.5"></path></svg>';
      rename.addEventListener("click", () => openRenameFolderDialog(folder.id));
      row.appendChild(rename);
      sidebarFolderList.appendChild(row);
    });
  }

  function libraryScrollContainer() {
    return mainContent;
  }

  function currentLibraryScrollTop() {
    return libraryScrollContainer().scrollTop;
  }

  function filteredFavorites(favorites) {
    const query = searchInput.value.trim().toLocaleLowerCase("en-US");
    return [...favorites.filter((favorite) => {
      const searchable = [favorite.title, favorite.source].join(" ").toLocaleLowerCase("en-US");
      return (!query || searchable.includes(query)) && (siteFilter.value === "all" || favorite.source === siteFilter.value);
    })].sort((first, second) => {
      if (sortSelect.value === "oldest") return new Date(first.addedAt) - new Date(second.addedAt);
      if (sortSelect.value === "duration-asc" || sortSelect.value === "duration-desc") {
        const firstDuration = Number(first.durationSeconds);
        const secondDuration = Number(second.durationSeconds);
        const firstKnown = Number.isFinite(firstDuration) && firstDuration > 0;
        const secondKnown = Number.isFinite(secondDuration) && secondDuration > 0;
        if (!firstKnown || !secondKnown) return firstKnown === secondKnown ? 0 : firstKnown ? -1 : 1;
        return sortSelect.value === "duration-asc" ? firstDuration - secondDuration : secondDuration - firstDuration;
      }
      return new Date(second.addedAt) - new Date(first.addedAt);
    });
  }

  function populateSiteFilter(favorites) {
    const current = siteFilter.value;
    const sites = [...new Set(favorites.map((favorite) => favorite.source).filter(Boolean))].sort((first, second) => first.localeCompare(second, "en"));
    siteFilter.replaceChildren(new Option("All sites", "all"));
    sites.forEach((site) => siteFilter.appendChild(new Option(site, site)));
    siteFilter.value = sites.includes(current) ? current : "all";
    rebuildCustomSelect(siteFilter);
  }

  function closeFolderPickers(except = null) {
    document.querySelectorAll(".folder-picker").forEach((picker) => {
      if (picker === except) return;
      picker.classList.add("hidden");
      picker.style.visibility = "";
      picker._trigger?.setAttribute("aria-expanded", "false");
    });
  }

  function removeFolderPickers() {
    document.querySelectorAll("body > .folder-picker").forEach((picker) => picker.remove());
  }

  function positionFolderPicker(trigger, picker) {
    const margin = 12;
    const gap = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const triggerRect = trigger.getBoundingClientRect();
    const width = Math.min(240, viewportWidth - margin * 2);

    picker.style.width = `${width}px`;
    picker.style.maxHeight = "none";
    picker.style.left = "0px";
    picker.style.top = "0px";
    picker.style.visibility = "hidden";
    picker.classList.remove("hidden");

    // Use the outer height so the border never creates a tiny, unnecessary
    // scrollbar when every folder already fits.
    const desiredHeight = picker.offsetHeight;
    const roomAbove = Math.max(0, triggerRect.top - margin - gap);
    const roomBelow = Math.max(0, viewportHeight - triggerRect.bottom - margin - gap);
    const placeBelow = roomBelow >= desiredHeight || (roomBelow > roomAbove && roomBelow >= 120);
    const availableHeight = placeBelow ? roomBelow : roomAbove;
    const height = Math.min(desiredHeight, Math.max(80, availableHeight));
    const centeredLeft = triggerRect.left + triggerRect.width / 2 - width / 2;
    const left = Math.min(Math.max(margin, centeredLeft), viewportWidth - width - margin);
    const top = placeBelow
      ? triggerRect.bottom + gap
      : Math.max(margin, triggerRect.top - gap - height);

    picker.style.left = `${Math.round(left)}px`;
    picker.style.top = `${Math.round(top)}px`;
    picker.style.maxHeight = `${Math.floor(height)}px`;
    picker.style.visibility = "visible";
  }

  async function copyFavoriteUrl(favorite) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(favorite.url);
      else {
        const helper = document.createElement("textarea");
        helper.value = favorite.url;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        helper.remove();
      }
      showStatus("Video URL copied.", "success");
    } catch (_) { showStatus("Could not copy the URL.", "error"); }
  }

  async function addFavoriteToFolder(favoriteId, folderId) {
    const folder = folders.find((item) => item.id === folderId);
    if (!folder) return;
    if (folder.favoriteIds.includes(favoriteId)) {
      showStatus("This video is already in the folder.");
      closeFolderPickers();
      return;
    }
    const organizingUncategorized = activeFolderId === UNCATEGORIZED_FOLDER_ID;
    const preservedScrollTop = organizingUncategorized ? currentLibraryScrollTop() : 0;
    const card = organizingUncategorized
      ? [...favoritesList.querySelectorAll(".video-card")].find((item) => item.dataset.favoriteId === favoriteId)
      : null;
    try {
      closeFolderPickers();
      if (card) {
        card.classList.add("is-organizing");
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      const nextFolders = folders.map((item) => item.id === folderId
        ? { ...item, favoriteIds: [...item.favoriteIds, favoriteId] }
        : item);
      await persistVault(allFavorites, trashFavorites, nextFolders);
      if (organizingUncategorized) libraryScrollContainer().scrollTop = preservedScrollTop;
      showStatus(`Video added to “${folder.name}”.`, "success");
    } catch (error) {
      card?.classList.remove("is-organizing");
      showStatus("Could not add video to folder: " + error.message, "error");
    }
  }

  async function removeFromActiveFolder(favoriteId) {
    const folder = folders.find((item) => item.id === activeFolderId);
    if (!folder) return;
    try {
      const nextFolders = folders.map((item) => item.id === folder.id
        ? { ...item, favoriteIds: item.favoriteIds.filter((id) => id !== favoriteId) }
        : item);
      await persistVault(allFavorites, trashFavorites, nextFolders);
      showStatus(`Video removed from “${folder.name}”.`);
    } catch (error) { showStatus("Could not remove video from folder: " + error.message, "error"); }
  }

  function setCardActionIcon(button, paths) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const definition of paths) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", definition);
      svg.appendChild(path);
    }
    button.replaceChildren(svg);
  }

  function createFolderPicker(favorite, card) {
    const wrap = document.createElement("div");
    wrap.className = "folder-action-wrap";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-action folder-add";
    trigger.dataset.tooltip = "Add to folder";
    trigger.setAttribute("aria-label", `Add ${favorite.title} to a folder`);
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    setCardActionIcon(trigger, ["M12 5v14", "M5 12h14"]);
    const picker = document.createElement("div");
    picker.className = "folder-picker hidden";
    picker.setAttribute("role", "menu");
    picker._trigger = trigger;
    const populatePicker = () => {
      if (picker.childElementCount) return;
      const label = document.createElement("div");
      label.className = "folder-picker-title";
      label.textContent = "Add to folder";
      picker.appendChild(label);
      if (!folders.length) {
        const empty = document.createElement("div");
        empty.className = "folder-picker-empty";
        empty.textContent = "Create a folder first with the “Create folder” button.";
        picker.appendChild(empty);
        return;
      }
      sortedRealFolders().forEach((folder) => {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "folder-picker-option";
        option.setAttribute("role", "menuitem");
        option.textContent = folder.name;
        option.addEventListener("click", () => addFavoriteToFolder(favorite.id, folder.id));
        picker.appendChild(option);
      });
    };
    trigger.addEventListener("click", () => {
      const opening = picker.classList.contains("hidden");
      if (!opening) {
        closeFolderPickers();
        return;
      }
      populatePicker();
      closeFolderPickers(picker);
      trigger.setAttribute("aria-expanded", "true");
      positionFolderPicker(trigger, picker);
    });
    wrap.appendChild(trigger);
    document.body.appendChild(picker);
    return wrap;
  }

  function checkOriginalLink(url) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "tissuebox-check-video-link", url }, (response) => {
        if (chrome.runtime.lastError) return resolve({ checked: false });
        resolve(response || { checked: false });
      });
    });
  }

  // ---- Alternative sources for videos that vanished from their original page ----
  const ALT_THUMBNAIL_WORKERS = 3;

  function setupCoverImageSearch(favorite, isCurrent) {
    const userId = activeCacheUserId;
    const current = () => isCurrent() && userId === activeCacheUserId;
    const preview = document.getElementById("alternatives-cover");
    const message = document.getElementById("alternatives-image-message");
    preview.hidden = true;
    preview.removeAttribute("src");
    message.textContent = "Sends only this cover to Google. Results open in a new tab.";
    const button = document.createElement("button");
    button.type = "button";
    button.id = "search-by-image-btn";
    button.className = "alt-image-button";
    button.textContent = "Search by image";
    alternativesImageLinks.replaceChildren(button);
    const cached = thumbnailCache.get(favorite.id) || {};
    const card = [...document.querySelectorAll("article[data-favorite-id]")].find(element => element.dataset.favoriteId === favorite.id);
    const displayedImage = card?.querySelector(".thumbnail-container img");
    const displayed = displayedImage?.naturalWidth ? displayedImage.currentSrc || displayedImage.src : "";
    const sources = [displayed, cached.thumbnail, cached.thumbnailFallback, favorite.thumbnail, favorite.thumbnailFallback];
    const showPreview = source => {
      if (!current() || !source) return;
      preview.src = source;
      preview.hidden = false;
    };
    preview.onerror = () => { preview.hidden = true; };
    showPreview(sources.find(Boolean));
    // Covers can exist only in the encrypted vault, before a card has loaded its image.
    const savedCover = (userId ? localVault.cover(userId, favorite.id, LIBRARY_SCOPE).catch(() => null) : Promise.resolve(null)).then(cover => {
      if (cover && current()) {
        sources.push(cover.thumbnail, cover.thumbnailFallback);
        if (!displayed) showPreview(cover.thumbnail || cover.thumbnailFallback);
      }
    });
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = "Preparing cover…";
      try {
        await savedCover;
        if (!current()) return;
        if (await TissueBOXImageSearch.open(sources, LIBRARY_SCOPE, current)) {
          if (current()) message.textContent = "Google Lens opened in a new tab using this cover.";
        }
      } catch (error) {
        if (current()) message.textContent = error.message || "The cover could not be opened. Please try again.";
      } finally {
        button.disabled = false;
        button.textContent = "Search by image";
      }
    });
  }

  function openAlternativesDialog(favorite) {
    const requestId = ++alternativesRequestId;
    const query = encodeURIComponent(String(favorite.title || "").replace(/\s+/g, " ").trim().slice(0, 140));
    const unavailable = favorite.availability?.state === "unavailable";
    const isCurrent = () => requestId === alternativesRequestId && alternativesDialog.open;
    alternativesTitle.textContent = "Find another source";
    alternativesDescription.textContent = favorite.title;
    alternativesStatus.className = "alt-status";
    alternativesStatus.textContent = unavailable
      ? `The original page is gone${favorite.availability.status ? ` (${favorite.availability.status})` : ""}. Looking for copies…`
      : "Looking for copies…";
    alternativesResults.replaceChildren();
    alternativesLinks.replaceChildren();
    alternativesImageLinks.replaceChildren();
    alternativesNote.textContent = "";
    alternativesMore.hidden = true;
    alternativesManual.open = false;
    alternativesOpenOriginal.onclick = () => chrome.tabs.create({ url: favorite.url });
    alternativesMarkAvailable.classList.toggle("hidden", !unavailable);
    alternativesMarkAvailable.onclick = async () => {
      alternativesMarkAvailable.disabled = true;
      try { await markFavoriteAvailable(favorite); alternativesDialog.close(); }
      catch (error) { showStatus("Could not update the video: " + error.message, "error"); }
      finally { alternativesMarkAvailable.disabled = false; }
    };

    // Placeholder rows while the search runs.
    for (let i = 0; i < 3; i += 1) {
      const skeleton = document.createElement("li");
      skeleton.className = "alt-skeleton";
      skeleton.setAttribute("aria-hidden", "true");
      alternativesResults.appendChild(skeleton);
    }

    const addLink = (container, label, url) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "alt-link";
      button.textContent = label;
      button.addEventListener("click", () => chrome.tabs.create({ url }));
      container.appendChild(button);
    };
    addLink(alternativesLinks, "Google", `https://www.google.com/search?tbm=vid&q=${query}`);
    addLink(alternativesLinks, "Yandex", `https://yandex.com/video/search?text=${query}`);
    if (!alternativesDialog.open) alternativesDialog.showModal();
    setupCoverImageSearch(favorite, isCurrent);

    // Thumbnails: try the image found by the search first, then fall back to
    // the result page's own preview image (read a few at a time).
    const pageThumbQueue = [];
    let pageThumbWorkers = 0;
    const loadImageInto = (box, src) => new Promise((resolve) => {
      if (!src || !isCurrent()) { resolve(false); return; }
      const image = new Image();
      image.alt = "";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("load", () => {
        // Placeholders (1x1 gifs, tiny favicons) load fine but are not covers.
        if (image.naturalWidth < 24 || image.naturalHeight < 24) { resolve(false); return; }
        box.classList.remove("no-image");
        box.classList.add("has-image");
        box.replaceChildren(image);
        resolve(true);
      });
      image.addEventListener("error", () => resolve(false));
      image.src = src;
    });
    const fetchPageThumbnail = (url) => new Promise((resolve) => {
      pageThumbQueue.push({ url, resolve });
      pumpPageThumbs();
    });
    function pumpPageThumbs() {
      while (pageThumbWorkers < ALT_THUMBNAIL_WORKERS && pageThumbQueue.length) {
        const { url, resolve } = pageThumbQueue.shift();
        pageThumbWorkers += 1;
        chrome.runtime.sendMessage({ type: "tissuebox-alt-thumbnail", url }, (reply) => {
          pageThumbWorkers -= 1;
          resolve(chrome.runtime.lastError ? "" : String(reply?.thumbnail || ""));
          if (isCurrent()) pumpPageThumbs();
        });
      }
    }
    const rowCache = new Map();
    const loadRowThumbnail = async (entry, item) => {
      const tried = entry.tried;
      if (item.thumbnail && !tried.has(item.thumbnail)) {
        tried.add(item.thumbnail);
        if (await loadImageInto(entry.thumb, item.thumbnail)) { entry.done = true; return; }
      }
      if (entry.done || !isCurrent()) return;
      if (!entry.pageTried) {
        entry.pageTried = true;
        const src = await fetchPageThumbnail(item.url);
        if (src && !tried.has(src)) {
          tried.add(src);
          if (await loadImageInto(entry.thumb, src)) { entry.done = true; return; }
        }
      }
      if (!entry.done) entry.thumb.classList.add("no-image");
    };

    // ---- Existing title search results; visual search opens its own visible tab. ----
    const merged = new Map();
    const keyOf = (value) => {
      try {
        const u = new URL(value);
        const id = u.searchParams.get("v");
        return `${u.hostname.replace(/^(?:www\.|m\.)/, "")}${u.pathname.replace(/\/+$/, "")}${id ? `?v=${id}` : ""}`.toLowerCase();
      } catch (_) { return String(value || "").toLowerCase(); }
    };
    const pending = { title: true, image: false };
    const failures = [];
    let sawError = "";

    const viaLabel = (via) => via.size > 1 ? "Title + cover" : via.has("image") ? "Cover image" : "Title";
    let listCleared = false;
    const render = () => {
      const items = [...merged.values()].sort((a, b) => b.score - a.score);
      const scroller = alternativesResults.closest(".dialog-scroll");
      const scrollTop = scroller ? scroller.scrollTop : 0;
      if (!listCleared) { alternativesResults.replaceChildren(); listCleared = true; }
      for (const item of items) {
        let entry = rowCache.get(item.key);
        if (!entry) {
          const row = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "alt-result";
          const thumb = document.createElement("span");
          thumb.className = "alt-thumb";
          thumb.textContent = "🎬";
          const body = document.createElement("span");
          body.className = "alt-result-body";
          const title = document.createElement("span");
          title.className = "alt-result-title";
          title.textContent = item.title || item.url;
          const meta = document.createElement("span");
          meta.className = "alt-result-host";
          body.append(title, meta);
          if (item.snippet) {
            const snippet = document.createElement("span");
            snippet.className = "alt-result-snippet";
            snippet.textContent = item.snippet;
            body.appendChild(snippet);
          }
          button.append(thumb, body);
          button.addEventListener("click", () => chrome.tabs.create({ url: item.url }));
          row.appendChild(button);
          entry = { row, thumb, meta, tried: new Set(), done: false, pageTried: false, started: false };
          rowCache.set(item.key, entry);
        }
        entry.meta.textContent = `${item.host} · ${viaLabel(item.via)}`;
        // Re-appending moves an existing row, so the list stays sorted without
        // rebuilding rows (and without reloading their images).
        alternativesResults.appendChild(entry.row);
        if (!entry.started) { entry.started = true; loadRowThumbnail(entry, item); }
        else if (!entry.done && item.thumbnail && !entry.tried.has(item.thumbnail)) loadRowThumbnail(entry, item);
      }
      if (scroller) scroller.scrollTop = scrollTop;
    };
    const updateStatus = () => {
      if (!isCurrent()) return;
      const running = [pending.title ? "title" : "", pending.image ? "cover image" : ""].filter(Boolean).join(" and ");
      const count = merged.size;
      if (running) {
        alternativesStatus.className = "alt-status";
        alternativesStatus.textContent = count
          ? `${count} possible ${count === 1 ? "copy" : "copies"} so far — still searching by ${running}…`
          : `Searching by ${running}…`;
        return;
      }
      if (count) {
        alternativesStatus.className = "alt-status";
        alternativesStatus.textContent = `${count} possible ${count === 1 ? "copy" : "copies"} — matches are guesses, so check before trusting.`;
        if (failures.length) alternativesNote.textContent = `Some searches did not answer: ${[...new Set(failures)].join(", ")}.`;
        return;
      }
      alternativesStatus.className = sawError ? "alt-status error" : "alt-status";
      alternativesStatus.textContent = sawError || "No matches found. Try the search links below.";
      alternativesManual.open = true;
    };
    const absorb = (via, response, runtimeError) => {
      if (!isCurrent()) return;
      pending[via] = false;
      if (runtimeError) sawError = "The search could not start. Reload the extension and try again.";
      else if (response?.error) sawError = response.error;
      for (const name of response?.failures || []) failures.push(name);
      for (const item of response?.results || []) {
        const key = keyOf(item.url);
        const existing = merged.get(key);
        if (existing) {
          existing.via.add(via);
          existing.score = Math.min(1.5, Math.max(existing.score, item.score) + 0.25);
          existing.thumbnail = existing.thumbnail || item.thumbnail;
          existing.snippet = existing.snippet || item.snippet;
        } else {
          merged.set(key, { ...item, key, via: new Set([via]) });
        }
      }
      render();
      updateStatus();
    };

    chrome.runtime.sendMessage({
      type: "tissuebox-find-alternatives",
      details: { mode: "title", title: favorite.title, url: favorite.url, source: favorite.source }
    }, (response) => absorb("title", response, chrome.runtime.lastError));

    updateStatus();
  }

  // ---- Automatic check of saved links --------------------------------------
  // Runs quietly after the library opens. It is deliberately conservative:
  //  * a card is only moved to "Unavailable" after TWO 404/410 answers at least
  //    six hours apart, so a VPN/region block or a hiccup cannot misfile it;
  //  * every card is re-checked at most once a week, 30 cards per run, three
  //    requests at a time; progress is remembered between runs;
  //  * cards the person marked "It still works" are never checked again;
  //  * check bookkeeping stays on this device and is not synced.
  const LINK_CHECK_KEY = `tissuebox.linkChecks.v1.${LIBRARY_SCOPE}`;
  const LINK_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
  const LINK_CONFIRM_MS = 6 * 60 * 60 * 1000;
  const LINK_RETRY_MS = 6 * 60 * 60 * 1000;
  const LINK_SWEEP_BATCH = 30;
  const LINK_SWEEP_WORKERS = 3;
  let linkSweepRunning = false;

  async function readLinkChecks() {
    const data = await storageGet(localStore, { [LINK_CHECK_KEY]: {} });
    return data[LINK_CHECK_KEY] && typeof data[LINK_CHECK_KEY] === "object" ? data[LINK_CHECK_KEY] : {};
  }

  function writeLinkChecks(records) {
    return storageSet(localStore, { [LINK_CHECK_KEY]: records });
  }

  function withoutAvailability(favorite) {
    const { availability, ...rest } = favorite;
    return rest;
  }

  async function markFavoriteAvailable(favorite) {
    const strip = (item) => item.id === favorite.id ? withoutAvailability(item) : item;
    await persistVault(allFavorites.map(strip), trashFavorites.map(strip));
    const records = await readLinkChecks();
    records[favorite.id] = { t: Date.now(), s: 0, x: true };
    await writeLinkChecks(records).catch(() => {});
    showStatus("Marked as available. It will not be checked automatically again.", "success");
  }

  async function runLinkSweep() {
    if (linkSweepRunning || !cloudLibraryReady || !activeCacheUserId || bulkBusy) return;
    if ((await getSettings()).autoLinkCheck === false) return;
    linkSweepRunning = true;
    try {
      const records = await readLinkChecks();
      const knownIds = new Set(allFavorites.map((favorite) => favorite.id));
      Object.keys(records).forEach((id) => { if (!knownIds.has(id)) delete records[id]; });
      const now = Date.now();
      const due = allFavorites.filter((favorite) => {
        const record = records[favorite.id];
        if (record?.x) return false;
        if (!record) return true;
        if (record.s) return now - record.s >= LINK_CONFIRM_MS;
        return now - (record.t || 0) >= LINK_RECHECK_MS;
      }).sort((first, second) => (records[first.id]?.t || 0) - (records[second.id]?.t || 0)).slice(0, LINK_SWEEP_BATCH);
      if (!due.length) return;

      const gone = new Map();
      const recovered = new Set();
      let cursor = 0;
      let sinceSave = 0;
      const worker = async () => {
        while (cursor < due.length) {
          const favorite = due[cursor++];
          const check = await checkOriginalLink(favorite.url);
          const record = records[favorite.id] || {};
          const wasUnavailable = favorite.availability?.state === "unavailable";
          const stamp = Date.now();
          if (!check?.checked) {
            // Network trouble says nothing about the video: try again in a few hours.
            records[favorite.id] = { ...record, t: stamp - LINK_RECHECK_MS + LINK_RETRY_MS };
          } else if (check.unavailable) {
            if (wasUnavailable) records[favorite.id] = { t: stamp, s: 0 };
            else if (record.s) { gone.set(favorite.id, check.status); records[favorite.id] = { t: stamp, s: record.s }; }
            else records[favorite.id] = { t: stamp, s: stamp };
          } else {
            records[favorite.id] = { t: stamp, s: 0 };
            if (wasUnavailable) recovered.add(favorite.id);
          }
          if (++sinceSave >= 8) { sinceSave = 0; writeLinkChecks(records).catch(() => {}); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(LINK_SWEEP_WORKERS, due.length) }, worker));

      if (gone.size || recovered.size) {
        const checkedAt = new Date().toISOString();
        const patch = (item) => gone.has(item.id)
          ? { ...item, availability: { state: "unavailable", status: Number(gone.get(item.id)) || 404, checkedAt } }
          : recovered.has(item.id) ? withoutAvailability(item) : item;
        await persistVault(allFavorites.map(patch), trashFavorites.map(patch));
        gone.forEach((_, id) => { records[id] = { t: Date.now(), s: 0 }; });
        if (gone.size) {
          showStatus(`${gone.size} video${gone.size === 1 ? " is" : "s are"} no longer available at the source. Find ${gone.size === 1 ? "it" : "them"} under Unavailable.`, "");
        }
      }
      await writeLinkChecks(records);
    } catch (_) {
      /* Best effort: the next library open continues where this one stopped. */
    } finally {
      linkSweepRunning = false;
    }
  }

  // ---- Bridge for social.js (friends & messages) ----------------------------
  // social.js is a separate file. It reuses this file's session handling, request
  // wrapper and save pipeline instead of duplicating them, and never touches the
  // library tables directly.
  // Commit the received metadata and its folder membership together. Saving an
  // already-rendered card needs neither a page scrape nor a service-worker port.
  let sharedSaveQueue = Promise.resolve();
  function saveSharedCard(card, folderId = null) {
    const run = async () => {
      const userId = activeCacheUserId;
      if (!userId) throw new Error("Sign in before saving a video.");
      const favorite = normaliseFavorite({
        ...card, id: newId(), canonicalUrl: /^https?:/i.test(card?.canonicalUrl || "") ? card.canonicalUrl : card?.url,
        thumbnail: card?.thumbnailData || card?.thumbnail || "", addedAt: new Date().toISOString()
      });
      if (!favorite) throw new Error("This video link cannot be saved.");
      const view = await localVault.read(userId, LIBRARY_SCOPE);
      if (userId !== activeCacheUserId) throw new Error("Your account changed. Please try again.");
      const folder = folderId ? view.folders.find(item => item.id === folderId) : null;
      if (folderId && !folder) throw new Error("This folder no longer exists. Choose another folder.");
      const existing = view.favorites.find(item => item.url === favorite.url || (item.canonicalUrl || item.url) === favorite.canonicalUrl);
      const saved = existing || favorite;
      const actions = existing ? [] : [{ type: "video.put", id: saved.id, value: { ...saved, deletedAt: null } }];
      if (folder && !folder.favoriteIds.includes(saved.id)) actions.push({ type: "link.put", value: { folderId, videoId: saved.id } });
      if (actions.length) await localVault.enqueue(userId, actions, { scope: LIBRARY_SCOPE });
      // A failed cloud wake-up must not turn a successful local save into an error.
      await localVault.status(userId, { state: "pending", message: "Saved on this device · sync pending" }, LIBRARY_SCOPE).catch(() => {});
      await reloadLocalLibrary(true);
      wakeLocalSync();
      return { id: saved.id, message: folder ? `Saved to “${folder.name}”.` : "Saved to your collection." };
    };
    const result = sharedSaveQueue.then(run);
    sharedSaveQueue = result.catch(() => {});
    return result;
  }

  // Every place a card's cover may live, best first: the encrypted local cover,
  // the in-memory cache, then the saved addresses. Used to embed a small preview
  // in a video card that is sent to a friend.
  async function coverCandidates(favorite) {
    const list = [];
    try {
      const cover = activeCacheUserId ? await localVault.cover(activeCacheUserId, favorite.id, LIBRARY_SCOPE) : null;
      if (cover) list.push(cover.thumbnail, cover.thumbnailFallback);
    } catch (_) { /* fall through to the other sources */ }
    const cached = thumbnailCache.get(favorite.id) || {};
    list.push(cached.thumbnail, cached.thumbnailFallback, favorite.thumbnail, favorite.thumbnailFallback);
    return [...new Set(list.filter((value) => typeof value === "string" && value))];
  }

  // Opens (or focuses) the dedicated Messages tab, like the full library tab.
  function openChatTab() {
    const page = new URL(chrome.runtime.getURL("popup.html"));
    page.searchParams.set("view", "chat");
    const finish = () => { if (!IS_FULL_PAGE_LIBRARY && !IS_CHAT_TAB) window.close(); };
    try {
      chrome.tabs.query({}, (tabs) => {
        const existing = (tabs || []).find((tab) => String(tab.url || "").startsWith(page.href));
        if (existing) {
          chrome.tabs.update(existing.id, { active: true }, () => {
            if (existing.windowId !== undefined) chrome.windows?.update?.(existing.windowId, { focused: true }, () => {});
            finish();
          });
        } else {
          chrome.tabs.create({ url: page.href }, finish);
        }
      });
    } catch (_) {
      chrome.tabs.create({ url: page.href }, finish);
    }
  }

  globalThis.TissueBOXBridge = Object.freeze({
    supabaseUrl: SUPABASE_URL,
    apiKey: SUPABASE_PUBLISHABLE_KEY,
    getSession: getCloudSession,
    request: supabaseRequest,
    favorites: () => allFavorites,
    loadCover: (favoriteId, container) => queueThumbnail(favoriteId, container),
    folders: () => folders.map((folder) => ({ id: folder.id, name: folder.name, favoriteIds: [...(folder.favoriteIds || [])] })),
    coverCandidates,
    isFullPageLibrary: IS_FULL_PAGE_LIBRARY,
    isChatTab: IS_CHAT_TAB,
    openChatTab,
    saveSharedCard,
    showStatus,
    setPopupLayout,
    restoreLibraryPopupLayout
  });

  function openFavorite(favorite) {
    if (favorite.availability?.state === "unavailable") {
      openAlternativesDialog(favorite);
      return;
    }
    // Opening a card must never wait for a VPN/server round trip. The original
    // page check continues in the background and only records an unambiguous
    // 404/410 result for the next time this card is opened.
    chrome.tabs.create({ url: favorite.url });
    checkOriginalLink(favorite.url).then(async (check) => {
      if (!check?.unavailable) return;
      const availability = { state: "unavailable", status: check.status, checkedAt: new Date().toISOString() };
      const nextFavorites = allFavorites.map((item) => item.id === favorite.id ? { ...item, availability } : item);
      const nextTrash = trashFavorites.map((item) => item.id === favorite.id ? { ...item, availability } : item);
      try { await persistVault(nextFavorites, nextTrash); } catch (_) { /* Opening the original page already succeeded. */ }
    }).catch(() => {});
  }

  function setThumbnailContent(container, thumbnail, thumbnailFallback = "") {
    container.querySelectorAll("img, .no-thumbnail, .thumbnail-loading").forEach((node) => node.remove());
    container.classList.remove("portrait-thumbnail");
    const displayThumbnail = (value) => {
      const url = String(value || "");
      if (url.startsWith("blob:") && thumbnailObjectUrls.has(url)) return url;
      return safeThumbnail(url);
    };
    const fallbackUrl = displayThumbnail(thumbnailFallback);
    const primary = displayThumbnail(thumbnail) || fallbackUrl;
    if (!primary) {
      const fallback = document.createElement("span");
      fallback.className = "no-thumbnail";
      fallback.textContent = "🎬 No preview";
      container.prepend(fallback);
      return;
    }
    const image = document.createElement("img");
    image.src = primary;
    image.referrerPolicy = "no-referrer";
    // Cards reach this function only after our own visibility observer fires.
    // Eager loading here avoids Chrome applying a second, unrelated lazy-load
    // threshold when the full-page library scrolls inside #main-content.
    image.loading = "eager";
    image.decoding = "async";
    image.alt = "";
    image.addEventListener("load", () => {
      const portrait = image.naturalHeight > image.naturalWidth * 1.08;
      container.classList.toggle("portrait-thumbnail", portrait);
    });
    let fallbackTried = false;
    image.addEventListener("error", () => {
      if (!fallbackTried && fallbackUrl) {
        fallbackTried = true;
        image.src = fallbackUrl;
        return;
      }
      container.classList.remove("portrait-thumbnail");
      image.remove();
      const unavailable = document.createElement("span");
      unavailable.className = "no-thumbnail";
      unavailable.textContent = "🎬 Preview unavailable";
      container.prepend(unavailable);
    });
    container.prepend(image);
  }

  async function queueThumbnail(favoriteId, container) {
    const epoch = thumbnailEpoch;
    if (!container.isConnected) return;
    const cached = thumbnailCache.get(favoriteId);
    if (cached) {
      setThumbnailContent(container, cached.thumbnail, cached.thumbnailFallback);
      return;
    }
    let localLookup = pendingLocalThumbnailLookups.get(favoriteId);
    if (!localLookup) {
      localLookup = localVault.cover(activeCacheUserId, favoriteId, LIBRARY_SCOPE).catch(() => null);
      pendingLocalThumbnailLookups.set(favoriteId, localLookup);
    }
    const localThumbnail = await localLookup;
    if (pendingLocalThumbnailLookups.get(favoriteId) === localLookup) pendingLocalThumbnailLookups.delete(favoriteId);
    if (epoch !== thumbnailEpoch || !container.isConnected) return;
    if (localThumbnail?.thumbnail || localThumbnail?.thumbnailFallback) {
      thumbnailCache.set(favoriteId, localThumbnail);
      deferredThumbnailIds.delete(favoriteId);
      if (container.isConnected) setThumbnailContent(container, localThumbnail.thumbnail, localThumbnail.thumbnailFallback);
      return;
    }
    const favorite = [...allFavorites, ...trashFavorites].find(item => item.id === favoriteId);
    setThumbnailContent(container, favorite?.thumbnail || "", favorite?.thumbnailFallback || "");
  }

  const thumbnailObserver = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          thumbnailObserver.unobserve(entry.target);
          queueThumbnail(entry.target.dataset.favoriteId, entry.target);
        });
      }, { root: mainContent, rootMargin: "360px 0px" })
    : null;

  function createCard(favorite, inTrash = false) {
    const card = document.createElement("article");
    card.className = `video-card${inTrash ? " trash-card" : ""}`;
    card.dataset.favoriteId = favorite.id;
    const select = document.createElement("input");
    select.type = "checkbox";
    select.className = "card-select";
    select.setAttribute("aria-label", `Select ${favorite.title}`);
    select.addEventListener("change", () => toggleFavoriteSelection(favorite.id));
    card.appendChild(select);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "card-open";
    open.setAttribute("aria-label", `Open ${favorite.title}`);
    let longPressTimer = 0;
    let longPressStart = null;
    let suppressClickUntil = 0;
    const cancelLongPress = () => {
      if (longPressTimer) clearTimeout(longPressTimer);
      longPressTimer = 0;
      longPressStart = null;
      open.classList.remove("is-long-pressing");
    };
    open.addEventListener("pointerdown", (event) => {
      if (selectionMode || bulkBusy || (event.pointerType === "mouse" && event.button !== 0)) return;
      cancelLongPress();
      longPressStart = { x: event.clientX, y: event.clientY };
      open.classList.add("is-long-pressing");
      longPressTimer = setTimeout(() => {
        longPressTimer = 0;
        longPressStart = null;
        open.classList.remove("is-long-pressing");
        if (!open.isConnected || selectionMode || bulkBusy) return;
        suppressClickUntil = Date.now() + 1000;
        beginSelection(favorite.id);
      }, LONG_PRESS_SELECTION_MS);
    });
    open.addEventListener("pointermove", (event) => {
      if (!longPressStart) return;
      if (Math.hypot(event.clientX - longPressStart.x, event.clientY - longPressStart.y) > LONG_PRESS_MOVE_TOLERANCE) cancelLongPress();
    });
    open.addEventListener("pointerup", cancelLongPress);
    open.addEventListener("pointercancel", cancelLongPress);
    open.addEventListener("pointerleave", cancelLongPress);
    open.addEventListener("click", (event) => {
      if (Date.now() < suppressClickUntil) {
        suppressClickUntil = 0;
        event.preventDefault();
        return;
      }
      if (selectionMode) toggleFavoriteSelection(favorite.id);
      else openFavorite(favorite);
    });
    // In selection mode, clicking anywhere on a card selects it. The native
    // checkbox handles its own click/change and remains keyboard accessible.
    card.addEventListener("click", (event) => {
      if (selectionMode && !event.target.closest("button, input")) toggleFavoriteSelection(favorite.id);
    });
    const thumbnail = document.createElement("div");
    thumbnail.className = "thumbnail-container";
    thumbnail.dataset.favoriteId = favorite.id;
    if (activeCacheUserId) {
      const loading = document.createElement("span"); loading.className = "thumbnail-loading";
      loading.setAttribute("aria-label", "Loading saved preview"); thumbnail.appendChild(loading);
      if (thumbnailObserver) thumbnailObserver.observe(thumbnail);
      else queueThumbnail(favorite.id, thumbnail);
    } else if (favorite.thumbnail || favorite.thumbnailFallback || thumbnailCache.has(favorite.id)) {
      const cached = thumbnailCache.get(favorite.id) || {};
      setThumbnailContent(thumbnail, favorite.thumbnail || cached.thumbnail || favorite.thumbnailFallback || cached.thumbnailFallback, favorite.thumbnailFallback || cached.thumbnailFallback);
      if (activeCacheUserId && (favorite.thumbnail || favorite.thumbnailFallback) && !scheduledThumbnailCacheIds.has(favorite.id)) {
        scheduledThumbnailCacheIds.add(favorite.id);
        scheduleThumbnailCacheWrite(activeCacheUserId, favorite.id, favorite.thumbnail, favorite.thumbnailFallback);
      }
    } else if (fastStorageAvailable && deferredThumbnailIds.has(favorite.id)) {
      const loading = document.createElement("span");
      loading.className = "thumbnail-loading";
      loading.setAttribute("aria-label", "Loading preview");
      thumbnail.appendChild(loading);
      thumbnail.dataset.favoriteId = favorite.id;
      if (thumbnailObserver) thumbnailObserver.observe(thumbnail);
      else queueThumbnail(favorite.id, thumbnail);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "no-thumbnail";
      fallback.textContent = "🎬 No preview";
      thumbnail.appendChild(fallback);
    }
    const shade = document.createElement("span");
    shade.className = "poster-shade";
    const play = document.createElement("span");
    play.className = "play-badge";
    play.textContent = "▶";
    thumbnail.append(shade, play);
    const info = document.createElement("div");
    info.className = "card-info";
    const title = document.createElement("div");
    title.className = "video-title";
    title.textContent = favorite.title;
    const source = document.createElement("p");
    source.className = "source-label";
    source.textContent = favorite.source;
    info.append(title, source);
    if (favorite.availability?.state === "unavailable") {
      const unavailable = document.createElement("p");
      unavailable.className = "unavailable-note";
      unavailable.textContent = `Original page unavailable${favorite.availability.status ? ` (${favorite.availability.status})` : ""}`;
      info.appendChild(unavailable);
    }
    const duration = formatDuration(favorite.durationSeconds);
    if (duration) {
      const durationLabel = document.createElement("p");
      durationLabel.className = "duration-label";
      durationLabel.textContent = duration;
      info.appendChild(durationLabel);
    }
    if (favorite.qualityLabel && !inTrash) {
      const quality = document.createElement("span");
      quality.className = "quality-badge";
      quality.textContent = favorite.qualityLabel;
      quality.title = "Highest available resolution";
      card.appendChild(quality);
    }
    if (inTrash) {
      const deletedNote = document.createElement("p");
      deletedNote.className = "deleted-note";
      const deletion = new Date(favorite.deletedAt);
      const daysLeft = Math.max(0, Math.ceil((deletion.valueOf() + TRASH_RETENTION_DAYS * 86400000 - Date.now()) / 86400000));
      deletedNote.textContent = daysLeft ? `Ready to be permanently deleted in ${daysLeft} days` : "Will be permanently deleted the next time you open TissueBOX";
      info.appendChild(deletedNote);
    }
    open.append(thumbnail, info);
    if (inTrash) {
      const actions = document.createElement("div");
      actions.className = "trash-card-actions";
      const restore = document.createElement("button");
      restore.type = "button";
      restore.className = "restore-button";
      restore.textContent = "Restore";
      restore.addEventListener("click", () => restoreFavorite(favorite.id));
      const permanentDelete = document.createElement("button");
      permanentDelete.type = "button";
      permanentDelete.className = "permanent-delete-button";
      permanentDelete.textContent = "Delete permanently";
      permanentDelete.addEventListener("click", () => permanentlyDeleteFavorite(favorite.id));
      actions.append(restore, permanentDelete);
      card.append(open, actions);
      updateCardSelection(card, favorite);
      return card;
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "card-action copy";
    copy.dataset.tooltip = "Copy URL";
    copy.setAttribute("aria-label", `Copy URL for ${favorite.title}`);
    setCardActionIcon(copy, ["M8 8h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z", "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"]);
    copy.addEventListener("click", () => copyFavoriteUrl(favorite));
    actions.appendChild(copy);
    const findAlternatives = document.createElement("button");
    findAlternatives.type = "button";
    findAlternatives.className = "card-action find-alternatives";
    findAlternatives.dataset.tooltip = "Find other sources";
    findAlternatives.setAttribute("aria-label", `Find other sources for ${favorite.title}`);
    setCardActionIcon(findAlternatives, ["M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14Z", "M20 20l-4-4"]);
    findAlternatives.addEventListener("click", () => openAlternativesDialog(favorite));
    actions.appendChild(findAlternatives);
    const sendToFriend = document.createElement("button");
    sendToFriend.type = "button";
    sendToFriend.className = "card-action send-to-friend";
    sendToFriend.dataset.tooltip = "Send to a friend";
    sendToFriend.setAttribute("aria-label", `Send ${favorite.title} to a friend`);
    setCardActionIcon(sendToFriend, ["M21 3 10.5 13.5", "M21 3l-6.5 18-4-8.5L2 8.5 21 3Z"]);
    sendToFriend.addEventListener("click", () => globalThis.TissueBOXSocial?.shareCard(favorite));
    actions.appendChild(sendToFriend);
    if (activeFolderId && !isSmartFolderId(activeFolderId)) {
      const folderRemove = document.createElement("button");
      folderRemove.type = "button";
      folderRemove.className = "card-action";
      folderRemove.dataset.tooltip = "Remove from folder";
      folderRemove.setAttribute("aria-label", `Remove ${favorite.title} from this folder`);
      setCardActionIcon(folderRemove, ["M5 12h14"]);
      folderRemove.addEventListener("click", () => removeFromActiveFolder(favorite.id));
      actions.appendChild(folderRemove);
    } else {
      actions.appendChild(createFolderPicker(favorite, card));
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "card-action delete";
    remove.dataset.tooltip = "Move to Trash";
    remove.setAttribute("aria-label", `Delete ${favorite.title}`);
    setCardActionIcon(remove, ["M4 7h16", "M9 7V4.8h6V7", "M7 7l.8 12h8.4L17 7", "M10 11v4", "M14 11v4"]);
    remove.addEventListener("click", () => removeFavorite(favorite.id));
    actions.appendChild(remove);
    card.append(open, actions);
    updateCardSelection(card, favorite);
    return card;
  }

  function updateCardSelection(card, favorite) {
    const selected = selectedFavoriteIds.has(favorite.id);
    card.classList.toggle("is-selected", selectionMode && selected);
    const checkbox = card.querySelector(".card-select");
    checkbox.checked = selected;
    checkbox.hidden = !selectionMode;
    checkbox.disabled = bulkBusy;
    const open = card.querySelector(".card-open");
    open.setAttribute("aria-label", `${selectionMode ? "Select" : "Open"} ${favorite.title}`);
    if (selectionMode) open.setAttribute("aria-pressed", String(selected));
    else open.removeAttribute("aria-pressed");
    card.querySelectorAll(".card-actions, .trash-card-actions").forEach(actions => {
      actions.inert = selectionMode;
    });
  }

  function updateSelectionUI() {
    const visibleIds = new Set(visibleFavorites.map(item => item.id));
    for (const id of selectedFavoriteIds) if (!visibleIds.has(id)) selectedFavoriteIds.delete(id);
    mainContent.classList.toggle("selection-mode", selectionMode);
    selectionToolbar.classList.toggle("hidden", !selectionMode);
    selectCardsBtn.textContent = selectionMode ? "Done" : "Select";
    selectCardsBtn.setAttribute("aria-pressed", String(selectionMode));
    selectCardsBtn.title = selectionMode ? "Finish selecting videos" : "Select videos, or press and hold a card";
    selectCardsBtn.disabled = bulkBusy || (!selectionMode && !visibleFavorites.length);
    selectionCount.textContent = `${selectedFavoriteIds.size} selected`;
    selectAllBtn.textContent = `Select all (${visibleFavorites.length})`;
    selectAllBtn.title = "Select every video matching the current folder, search and site filter, including videos below the visible area.";
    selectAllBtn.disabled = bulkBusy || !visibleFavorites.length || selectedFavoriteIds.size === visibleFavorites.length;
    clearSelectionBtn.disabled = bulkBusy || !selectedFavoriteIds.size;
    bulkDeleteBtn.textContent = isTrashView ? "Delete permanently" : "Move to Trash";
    bulkAddFolderBtn.classList.toggle("hidden", isTrashView);
    bulkRestoreBtn.classList.toggle("hidden", !isTrashView);
    bulkRemoveFolderBtn.classList.toggle("hidden", isTrashView || !activeFolderId || isSmartFolderId(activeFolderId));
    for (const button of [bulkAddFolderBtn, bulkDeleteBtn, bulkRestoreBtn, bulkRemoveFolderBtn]) {
      button.disabled = bulkBusy || !selectedFavoriteIds.size;
    }
    const favoriteMap = new Map(visibleFavorites.map(item => [item.id, item]));
    favoritesList.querySelectorAll(".video-card").forEach(card => {
      const favorite = favoriteMap.get(card.dataset.favoriteId);
      if (favorite) updateCardSelection(card, favorite);
    });
  }

  function resetSelection() {
    selectionMode = false;
    selectedFavoriteIds.clear();
    pendingBulkDelete = null;
    if (bulkDeleteDialog.open) bulkDeleteDialog.close();
    if (bulkFolderDialog.open) bulkFolderDialog.close();
    updateSelectionUI();
  }

  function beginSelection(id = null) {
    if (bulkBusy || !visibleFavorites.length) return;
    selectionMode = true;
    closeFolderPickers();
    if (id && visibleFavorites.some(item => item.id === id)) selectedFavoriteIds.add(id);
    updateSelectionUI();
  }

  function toggleFavoriteSelection(id) {
    if (!selectionMode || bulkBusy || !visibleFavorites.some(item => item.id === id)) return;
    if (selectedFavoriteIds.has(id)) {
      selectedFavoriteIds.delete(id);
      if (!selectedFavoriteIds.size) {
        resetSelection();
        return;
      }
    } else selectedFavoriteIds.add(id);
    updateSelectionUI();
  }

  function requestBulkDelete() {
    if (bulkBusy || !selectedFavoriteIds.size) return;
    if (!isTrashView) {
      runBulkAction("trash");
      return;
    }
    // Freeze the exact IDs the user is confirming; sync may repaint the list.
    pendingBulkDelete = { ids: [...selectedFavoriteIds], userId: activeCacheUserId };
    bulkDeleteDescription.textContent = `${pendingBulkDelete.ids.length} selected videos will be permanently deleted from this library and its folders. Other videos in Trash will stay. This cannot be undone.`;
    bulkDeleteError.textContent = "";
    bulkDeleteDialog.showModal();
  }

  function openBulkFolderDialog() {
    if (bulkBusy || isTrashView || !selectedFavoriteIds.size) return;
    bulkFolderList.replaceChildren();
    bulkFolderError.textContent = "";
    bulkFolderDescription.textContent = `${selectedFavoriteIds.size} selected ${selectedFavoriteIds.size === 1 ? "video" : "videos"}. Choose a folder.`;
    if (!folders.length) {
      const empty = document.createElement("p");
      empty.className = "bulk-folder-empty";
      empty.textContent = "Create a folder first, then return to your selection.";
      bulkFolderList.appendChild(empty);
    } else {
      sortedRealFolders().forEach((folder) => {
        const existingCount = [...selectedFavoriteIds].filter(id => folder.favoriteIds.includes(id)).length;
        const option = document.createElement("button");
        option.type = "button";
        option.className = "bulk-folder-option";
        const name = document.createElement("strong");
        name.textContent = folder.name;
        const detail = document.createElement("span");
        detail.textContent = existingCount
          ? `${existingCount} selected already here`
          : "Add selected videos";
        option.append(name, detail);
        option.addEventListener("click", () => runBulkAction("add-folder", { folderId: folder.id }));
        bulkFolderList.appendChild(option);
      });
    }
    bulkFolderDialog.showModal();
  }

  async function runBulkAction(action, options = null) {
    if (bulkBusy || !selectionMode || !activeCacheUserId) return;
    if (action === "delete" && (!options || options.userId !== activeCacheUserId || !isTrashView)) return;
    if ((action === "restore") !== isTrashView && action !== "delete") return;
    const ids = new Set(action === "delete" ? options.ids : selectedFavoriteIds);
    if (!ids.size) return;
    const userId = activeCacheUserId;
    const folderId = action === "add-folder" ? options?.folderId : activeFolderId;
    bulkBusy = true;
    mainContent.inert = true;
    mainContent.setAttribute("aria-busy", "true");
    bulkDeleteForm.querySelectorAll("button").forEach(button => { button.disabled = true; });
    bulkFolderDialog.querySelectorAll("button").forEach(button => { button.disabled = true; });
    updateSelectionUI();
    let committedCount = 0;
    let requestedCount = 0;
    try {
      // Read current local data, then enqueue only the requested ID-level edits.
      // This avoids replacing unrelated edits made by another popup or sync.
      const view = await localVault.read(userId, LIBRARY_SCOPE);
      if (userId !== activeCacheUserId) throw new Error("Your account changed. Select the videos again.");
      const source = action === "restore" || action === "delete" ? view.trash : view.favorites;
      let targets = source.filter(item => ids.has(item.id));
      const actions = [];
      if (action === "add-folder") {
        const folder = view.folders.find(item => item.id === folderId);
        if (!folder) throw new Error("This folder no longer exists.");
        targets = targets.filter(item => !folder.favoriteIds.includes(item.id));
        for (const item of targets) actions.push({ type: "link.put", value: { folderId, videoId: item.id } });
      } else if (action === "remove-folder") {
        const folder = view.folders.find(item => item.id === folderId);
        if (!folder) throw new Error("This folder no longer exists.");
        targets = targets.filter(item => folder.favoriteIds.includes(item.id));
        for (const item of targets) actions.push({ type: "link.delete", value: { folderId, videoId: item.id } });
      } else {
        const deletedAt = action === "trash" ? new Date().toISOString() : null;
        for (const item of targets) actions.push(action === "delete"
          ? { type: "video.delete", id: item.id }
          : { type: "video.patch", id: item.id, value: { deletedAt } });
      }
      if (!actions.length) {
        await reloadLocalLibrary(true);
        const folder = action === "add-folder" ? view.folders.find(item => item.id === folderId) : null;
        resetSelection();
        showStatus(folder
          ? `All selected videos are already in “${folder.name}”.`
          : "Those videos have already changed. Your library is up to date.");
        return;
      }
      requestedCount = actions.length;
      // The existing cloud RPC accepts at most 10,000 actions per operation.
      for (let offset = 0; offset < actions.length; offset += 10000) {
        const batch = actions.slice(offset, offset + 10000);
        await localVault.enqueue(userId, batch, { scope: LIBRARY_SCOPE });
        committedCount += batch.length;
      }
      await localVault.status(userId, { state: "pending", message: "Saved on this device · sync pending" }, LIBRARY_SCOPE).catch(() => {});
      wakeLocalSync();
      await reloadLocalLibrary(true);
      resetSelection();
      const result = { trash: "moved to Trash", restore: "restored", delete: "permanently deleted", "add-folder": "added to the folder", "remove-folder": "removed from this folder" }[action];
      showStatus(`${targets.length} ${targets.length === 1 ? "video" : "videos"} ${result}.`, "success");
    } catch (error) {
      const message = committedCount
        ? `${committedCount} of ${requestedCount} changes were saved. Reopen TissueBOX to refresh the library${committedCount < requestedCount ? " and select the remaining videos" : ""}.`
        : "Could not update selected videos: " + error.message;
      if (committedCount) {
        wakeLocalSync();
        resetSelection();
      }
      if (bulkDeleteDialog.open) bulkDeleteError.textContent = message;
      if (bulkFolderDialog.open) bulkFolderError.textContent = message;
      showStatus(message, committedCount === requestedCount && committedCount ? "" : "error");
    } finally {
      bulkBusy = false;
      mainContent.inert = false;
      mainContent.removeAttribute("aria-busy");
      bulkDeleteForm.querySelectorAll("button").forEach(button => { button.disabled = false; });
      bulkFolderDialog.querySelectorAll("button").forEach(button => { button.disabled = false; });
      updateSelectionUI();
      if (!selectionMode && !mainContent.classList.contains("hidden")) selectCardsBtn.focus();
    }
  }

  function appendFavoriteBatch(generation = renderGeneration) {
    if (generation !== renderGeneration || renderedFavoriteCount >= visibleRenderItems.length) return;
    // A typical full-page library should be completely laid out before the
    // user starts scrolling. content-visibility keeps off-screen cards cheap,
    // while avoiding repeated DOM insertions in the middle of a trackpad
    // gesture. Very large libraries still continue in bounded batches.
    const batchSize = IS_FULL_PAGE_LIBRARY ? 200 : CARD_RENDER_BATCH_SIZE;
    const end = Math.min(visibleRenderItems.length, renderedFavoriteCount + batchSize);
    const fragment = document.createDocumentFragment();
    for (let index = renderedFavoriteCount; index < end; index += 1) {
      const item = visibleRenderItems[index];
      if (item.type === "group") fragment.appendChild(createFolderGroupSection(item));
      else fragment.appendChild(createCard(item.favorite, isTrashView));
    }
    renderedFavoriteCount = end;
    favoritesList.appendChild(fragment);
  }

  function maybeRenderMoreCards() {
    if (renderedFavoriteCount >= visibleRenderItems.length) return;
    if (IS_FULL_PAGE_LIBRARY) {
      if (mainContent.scrollTop + mainContent.clientHeight >= mainContent.scrollHeight - 1400) appendFavoriteBatch();
      return;
    }
    if (mainContent.scrollTop + mainContent.clientHeight >= mainContent.scrollHeight - 520) {
      appendFavoriteBatch();
    }
  }

  function createFolderGroupHeading(group) {
    const heading = document.createElement("div");
    heading.className = `folder-group-heading${group.smart ? " is-smart" : ""}`;
    heading.dataset.folderId = group.folderId;
    const title = document.createElement("strong");
    title.textContent = group.name;
    const count = document.createElement("span");
    count.textContent = `${group.count} ${group.count === 1 ? "video" : "videos"}`;
    heading.append(title, count);
    return heading;
  }

  function createFolderGroupSection(group) {
    const section = document.createElement("section");
    section.className = `folder-group-section${group.smart ? " is-smart" : ""}`;
    section.dataset.folderId = group.folderId;
    const cards = document.createElement("div");
    cards.className = "folder-group-grid";
    group.favorites.forEach((favorite) => cards.appendChild(createCard(favorite, false)));
    section.append(createFolderGroupHeading(group), cards);
    return section;
  }

  function groupedRenderItems(favorites) {
    if (isTrashView || activeFolderId || sortSelect.value !== "folders-az") {
      return favorites.map((favorite) => ({ type: "card", favorite }));
    }
    const items = [];
    displayFolders().forEach((folder) => {
      const folderIds = new Set(folder.favoriteIds || []);
      const groupedFavorites = favorites.filter((favorite) => folderIds.has(favorite.id));
      items.push({ type: "group", folderId: folder.id, name: folder.name, count: groupedFavorites.length, smart: folder.smart, favorites: groupedFavorites });
    });
    return items;
  }

  function renderFavorites(preservedScrollTop = 0) {
    removeFolderPickers();
    const activeFolder = activeFolderForView();
    const folderFavoriteIds = activeFolder ? new Set(activeFolder.favoriteIds) : null;
    const sourceFavorites = isTrashView
      ? trashFavorites
      : activeFolder
        ? allFavorites.filter((favorite) => folderFavoriteIds.has(favorite.id))
        : allFavorites;
    populateSiteFilter(sourceFavorites);
    const favorites = filteredFavorites(sourceFavorites);
    libraryPopupLayout = libraryLayoutForCount(sourceFavorites.length);
    if (!mainContent.classList.contains("hidden") && !accountDialog.open) setPopupLayout(libraryPopupLayout);
    const filterActive = Boolean(searchInput.value.trim()) || siteFilter.value !== "all";
    renderGeneration += 1;
    visibleFavorites = favorites;
    visibleRenderItems = groupedRenderItems(favorites);
    updateSelectionUI();
    renderedFavoriteCount = 0;
    thumbnailObserver?.disconnect();
    favoritesList.replaceChildren();
    favoritesList.classList.toggle("folder-grouped", !isTrashView && !activeFolderId && sortSelect.value === "folders-az");
    const scroller = libraryScrollContainer();
    scroller.scrollTop = 0;
    favoritesCount.textContent = filterActive ? `${favorites.length} / ${sourceFavorites.length} videos` : `${sourceFavorites.length} videos`;
    emptyTrashBtn.disabled = !isTrashView || !trashFavorites.length;
    if (!favorites.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const title = document.createElement("strong");
      title.textContent = filterActive ? "No matching videos" : isTrashView ? "Your Trash is empty" : activeFolder?.smart ? (activeFolder.id === UNAVAILABLE_FOLDER_ID ? "No unavailable videos" : "Everything is categorized") : activeFolder ? "This folder is empty" : "Your video library is empty";
      empty.append(title, filterActive ? "Try changing your search or site filter." : isTrashView ? "Deleted videos are cleaned up the first time you open TissueBOX after 30 days." : activeFolder?.smart ? (activeFolder.id === UNAVAILABLE_FOLDER_ID ? "Videos whose original page disappears are collected here automatically." : "Videos with no folder will appear here automatically.") : activeFolder ? "Use the + button on a card to add videos to this folder." : "While watching a video, press “Save this video”.");
      favoritesList.appendChild(empty);
      return;
    }
    appendFavoriteBatch(renderGeneration);
    while (renderedFavoriteCount < visibleRenderItems.length
      && scroller.scrollHeight - scroller.clientHeight < preservedScrollTop) {
      appendFavoriteBatch(renderGeneration);
    }
    scroller.scrollTop = Math.min(preservedScrollTop, Math.max(0, scroller.scrollHeight - scroller.clientHeight));
    requestAnimationFrame(maybeRenderMoreCards);
  }

  async function removeFavorite(id) {
    try {
      const favorite = allFavorites.find((item) => item.id === id);
      if (!favorite) return;
      const deleted = { ...favorite, deletedAt: new Date().toISOString() };
      await persistVault(allFavorites.filter((item) => item.id !== id), [deleted, ...trashFavorites.filter((item) => item.id !== id)]);
      showStatus("Video moved to Trash.");
    } catch (error) { showStatus("Could not delete video: " + error.message, "error"); }
  }

  async function restoreFavorite(id) {
    try {
      const favorite = trashFavorites.find((item) => item.id === id);
      if (!favorite) return;
      await persistVault([normaliseFavorite(favorite), ...allFavorites], trashFavorites.filter((item) => item.id !== id));
      showStatus("Video restored.", "success");
    } catch (error) { showStatus("Could not restore video: " + error.message, "error"); }
  }

  async function permanentlyDeleteFavorite(id) {
    try {
      const nextFolders = folders.map((folder) => ({
        ...folder,
        favoriteIds: folder.favoriteIds.filter((favoriteId) => favoriteId !== id)
      }));
      await persistVault(allFavorites, trashFavorites.filter((item) => item.id !== id), nextFolders);
      showStatus("Video permanently deleted.");
    } catch (error) { showStatus("Could not delete video: " + error.message, "error"); }
  }

  function openEmptyTrashDialog() {
    if (!trashFavorites.length) {
      showStatus("Trash is already empty.");
      return;
    }
    const count = trashFavorites.length;
    emptyTrashDescription.textContent = `${count} videos will be permanently deleted. This cannot be undone.`;
    emptyTrashDialog.showModal();
  }

  async function emptyTrash(event) {
    event.preventDefault();
    if (!trashFavorites.length) {
      emptyTrashDialog.close();
      return;
    }
    try {
      const deletedIds = new Set(trashFavorites.map((favorite) => favorite.id));
      const nextFolders = folders.map((folder) => ({
        ...folder,
        favoriteIds: folder.favoriteIds.filter((id) => !deletedIds.has(id))
      }));
      const count = trashFavorites.length;
      await persistVault(allFavorites, [], nextFolders);
      emptyTrashDialog.close();
      showStatus(`${count} videos permanently deleted from Trash.`);
    } catch (error) { showStatus("Could not empty Trash: " + error.message, "error"); }
  }

  async function deleteFolder(folderId) {
    const folder = folders.find((item) => item.id === folderId);
    if (!folder) return;
    try {
      await persistVault(allFavorites, trashFavorites, folders.filter((item) => item.id !== folderId));
      if (activeFolderId === folderId) setMainView();
      else {
        updateViewDecorations();
        renderFavorites();
      }
      showStatus(`Folder “${folder.name}” deleted. Your videos are still safe.`);
    } catch (error) { showStatus("Could not delete folder: " + error.message, "error"); }
  }

  function openDeleteFolderDialog() {
    if (!folders.some((folder) => folder.id === activeFolderId)) return;
    deleteFolderDialog.showModal();
  }

  async function confirmDeleteActiveFolder(event) {
    event.preventDefault();
    const folderId = activeFolderId;
    if (!folderId) return;
    deleteFolderDialog.close();
    await deleteFolder(folderId);
  }

  function updateViewDecorations() {
    const activeFolder = activeFolderForView();
    mainContent.classList.toggle("trash-mode", isTrashView);
    mainContent.classList.toggle("folder-view-mode", Boolean(activeFolder));
    pageTitle.textContent = isTrashView
      ? "Trash"
      : activeFolder
        ? activeFolder.name
        : "My videos";
    backToVideosBtn.textContent = activeFolder || isTrashView ? "← Back" : "← Back to my videos";
    deleteFolderBtn.classList.toggle("hidden", !activeFolder || activeFolder.smart);
    renameFolderBtn.classList.toggle("hidden", !activeFolder || activeFolder.smart);
    emptyTrashBtn.disabled = !isTrashView || !trashFavorites.length;
    renderFolderCarousel();
  }

  function setMainView() {
    if (bulkBusy) return;
    resetSelection();
    isTrashView = false;
    activeFolderId = null;
    updateViewDecorations();
    renderFavorites();
  }

  function setTrashView(enabled = true) {
    if (bulkBusy) return;
    resetSelection();
    isTrashView = enabled;
    activeFolderId = null;
    updateViewDecorations();
    renderFavorites();
  }

  function openFolder(folderId) {
    if (bulkBusy) return;
    resetSelection();
    if (!isSmartFolderId(folderId) && !folders.some((folder) => folder.id === folderId)) {
      setMainView();
      return;
    }
    isTrashView = false;
    activeFolderId = folderId;
    updateViewDecorations();
    renderFavorites();
  }

  function openFolderDialog() {
    editingFolderId = null;
    folderForm.reset();
    folderError.textContent = "";
    folderDialogTitle.textContent = "Create folder";
    folderDialogDescription.textContent = "Create as many folders as you need.";
    folderDone.textContent = "Create";
    folderDialog.showModal();
    folderName.focus();
  }

  function openRenameFolderDialog(folderId = activeFolderId) {
    const folder = folders.find((item) => item.id === folderId);
    if (!folder) return;
    editingFolderId = folder.id;
    folderForm.reset();
    folderError.textContent = "";
    folderDialogTitle.textContent = "Rename folder";
    folderDialogDescription.textContent = "Choose a new name for this folder.";
    folderDone.textContent = "Save name";
    folderName.value = folder.name;
    folderDialog.showModal();
    folderName.focus();
    folderName.select();
  }

  async function saveFolder(event) {
    event.preventDefault();
    const name = folderName.value.trim().replace(/\s+/g, " ");
    if (!name) {
      folderError.textContent = "Enter a folder name.";
      return;
    }
    if (folders.some((folder) => folder.id !== editingFolderId && folder.name.localeCompare(name, "tr", { sensitivity: "accent" }) === 0)) {
      folderError.textContent = "A folder with this name already exists.";
      return;
    }
    try {
      const renamedFolder = editingFolderId ? folders.find((folder) => folder.id === editingFolderId) : null;
      const nextFolders = renamedFolder
        ? folders.map((folder) => folder.id === renamedFolder.id ? { ...folder, name } : folder)
        : [{ id: newId(), name, favoriteIds: [], createdAt: new Date().toISOString() }, ...folders];
      await persistVault(allFavorites, trashFavorites, nextFolders);
      folderDialog.close();
      editingFolderId = null;
      if (renamedFolder) {
        updateViewDecorations();
        renderFavorites();
        showStatus(`Folder renamed to “${name}”.`, "success");
      } else {
        setMainView();
        showStatus(`Folder “${name}” created.`, "success");
      }
    } catch (error) { folderError.textContent = `Could not ${editingFolderId ? "rename" : "create"} folder: ${error.message}`; }
  }

  async function openAccountDialog() {
    passwordForm.reset();
    passwordError.textContent = "";
    passwordError.style.color = "";
    try {
      const [session, settings] = await Promise.all([getCloudSession(), getSettings()]);
      accountEmailLabel.textContent = session.email || "TissueBOX account";
      askEveryOpen.checked = settings.lockEveryOpen;
      askOnRestart.checked = settings.lockOnBrowserRestart;
      incognitoOnlyMode.checked = settings.incognitoOnly;
      floatingButtonEnabled.checked = settings.floatingButtonEnabled;
      autoLinkCheck.checked = settings.autoLinkCheck !== false;
      headerFloatingButtonEnabled.checked = settings.floatingButtonEnabled;
      updateModeDescriptions(settings.incognitoOnly);
      renderDeviceSessions();
      selectSettingsTab("experience");
      setPopupLayout("settings");
      accountDialog.showModal();
      globalThis.TissueBOXSocial?.refreshPreferences?.();
      deviceSessionsDetails.open = false;
      await registerCurrentDevice();
      await refreshDeviceSessions();
    } catch (error) { showStatus(error.message, "error"); }
  }

  function selectSettingsTab(name) {
    settingsTabs.forEach((tab) => {
      const selected = tab.dataset.settingsTab === name;
      tab.classList.toggle("is-active", selected);
      tab.setAttribute("aria-selected", String(selected));
    });
    settingsPanes.forEach((pane) => pane.classList.toggle("hidden", pane.dataset.settingsPane !== name));
    accountDialog.querySelector(".dialog-scroll").scrollTop = 0;
  }

  async function updatePassword(event) {
    event.preventDefault();
    passwordError.style.color = "";
    if (!currentPassword.value || newPassword.value.length < 6) {
      passwordError.textContent = "Enter your current password and a new password with at least 6 characters.";
      return;
    }
    if (newPassword.value !== newPasswordConfirm.value) {
      passwordError.textContent = "New passwords do not match.";
      return;
    }
    try {
      const session = await getCloudSession();
      const authData = await supabaseRequest("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email: session.email, password: currentPassword.value }
      });
      await supabaseRequest("/auth/v1/user", {
        method: "PUT",
        accessToken: authData.access_token,
        body: { password: newPassword.value }
      });
      await localVault.rewrapUnlocked(session.userId, newPassword.value);
      await saveCloudSession(authData);
      passwordForm.reset();
      passwordError.textContent = "Your cloud account password has been updated.";
      passwordError.style.color = "var(--success)";
    } catch (error) {
      passwordError.style.color = "";
      passwordError.textContent = error.message || "Could not change password.";
    }
  }

  async function changeSecuritySetting(changedControl) {
    // İki seçenek birer alternatif oturum davranışıdır. İkisi aynı anda
    // açıksa “her açılışta” kuralı baskın kalıyordu ve bu kafa karıştırıyordu.
    if (changedControl === askEveryOpen && askEveryOpen.checked) askOnRestart.checked = false;
    if (changedControl === askOnRestart && askOnRestart.checked) askEveryOpen.checked = false;
    try {
      await saveSettings({ lockEveryOpen: askEveryOpen.checked, lockOnBrowserRestart: askOnRestart.checked });
      const text = askEveryOpen.checked
        ? "Your password will be requested every time."
        : askOnRestart.checked
          ? "Your password will be requested after the browser restarts."
          : "You will stay signed in on this browser.";
      passwordError.style.color = "var(--success)";
      passwordError.textContent = text;
    } catch (error) { showStatus("Could not save this setting: " + error.message, "error"); }
  }

  function updateModeDescriptions(incognitoOnly) {
    floatingButtonDescription.textContent = incognitoOnly
      ? "Controls the + button shown over pages in Incognito windows. Drag it into position and save a video with one tap."
      : "Controls the + button shown over pages in regular and Incognito windows. Drag it into position and save a video with one tap.";
  }

  function updateScopedDangerCopy() {
    const currentName = IS_PRIVATE_LIBRARY ? "private-window" : "regular-window";
    const otherName = IS_PRIVATE_LIBRARY ? "regular-window" : "private-window";
    deleteLibraryDescription.textContent = `Permanently delete only your ${currentName} videos, folders, and Trash. Your ${otherName} library stays untouched.`;
    deleteLibraryDialogTitle.textContent = `Delete your ${currentName} library?`;
    const deleteLibraryWord = document.createElement("strong");
    deleteLibraryWord.textContent = "DELETE";
    deleteLibraryDialogDescription.replaceChildren(`Only the ${currentName} library will be permanently deleted. Your ${otherName} library and account will stay intact. Type `, deleteLibraryWord, " to continue.");
    deleteAccountDescription.textContent = "Permanently delete your account and everything stored in both the private-window and regular-window libraries.";
    const bothLibraries = document.createElement("strong");
    bothLibraries.textContent = "both libraries";
    const deleteAccountWord = document.createElement("strong");
    deleteAccountWord.textContent = "DELETE";
    deleteAccountDialogDescription.replaceChildren("Deletes your account and ", bothLibraries, ". Type ", deleteAccountWord, " in uppercase.");
  }

  async function applyIncognitoModeSetting(incognitoOnly) {
    try {
      await saveSettings({ incognitoOnly });
      incognitoOnlyMode.checked = incognitoOnly;
      updateModeDescriptions(incognitoOnly);
      passwordError.style.color = "var(--success)";
      passwordError.textContent = incognitoOnly
        ? "TissueBOX will only work in Incognito windows."
        : "TissueBOX will work in regular and Incognito windows.";
      if (incognitoOnly && !IS_PRIVATE_LIBRARY) {
        passwordError.textContent = "Private-window only is now enabled. Closing this regular-window panel…";
        setTimeout(() => window.close(), 850);
      }
    } catch (error) {
      showStatus("Could not save this setting: " + error.message, "error");
    }
  }

  async function changeIncognitoModeSetting() {
    const incognitoOnly = Boolean(incognitoOnlyMode.checked);
    if (incognitoOnly && !IS_PRIVATE_LIBRARY) {
      // Do not change the setting until the user confirms that this regular
      // panel is about to become unavailable. The library itself is retained.
      incognitoOnlyMode.checked = false;
      privateModeDialog.showModal();
      return;
    }
    await applyIncognitoModeSetting(incognitoOnly);
  }

  async function confirmPrivateOnlyMode(event) {
    event.preventDefault();
    privateModeDialog.close();
    await applyIncognitoModeSetting(true);
  }

  async function changeFloatingButtonSetting(changedControl) {
    const enabled = Boolean(changedControl?.checked);
    floatingButtonEnabled.checked = enabled;
    headerFloatingButtonEnabled.checked = enabled;
    try {
      await saveSettings({ floatingButtonEnabled: enabled });
      chrome.tabs?.query?.({}, (tabs) => {
        if (chrome.runtime.lastError) return;
        (tabs || []).forEach((tab) => {
          if (!Number.isInteger(tab?.id) || !/^https?:/i.test(tab.url || "")) return;
          chrome.tabs.sendMessage?.(tab.id, { type: "tissuebox-floating-setting", enabled }, () => void chrome.runtime.lastError);
        });
      });
      passwordError.style.color = "var(--success)";
      passwordError.textContent = enabled
        ? (incognitoOnlyMode.checked
          ? "The floating + button will be shown in Incognito windows."
          : "The floating + button will be shown in regular and Incognito windows.")
        : "The floating + button is hidden.";
    } catch (error) { showStatus("Could not save this setting: " + error.message, "error"); }
  }

  function openSignOutAllDialog() {
    signOutAllDialog.showModal();
  }

  async function signOutAllDevices(event) {
    event.preventDefault();
    const session = await getCloudSession();
    const signedOutAt = new Date().toISOString();
    try {
      // This record is only TissueBOX's device list; Supabase logout below is
      // what invalidates refresh tokens for every actual device session.
      await supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}`, {
        method: "PATCH",
        accessToken: session.accessToken,
        body: { signed_out_at: signedOutAt }
      }).catch(() => {});
      await supabaseRequest("/auth/v1/logout?scope=global", { method: "POST", accessToken: session.accessToken });
      signOutAllDialog.close();
      accountDialog.close();
      await signOut(true, null);
      errorMsg.textContent = "Signed out of all devices. Sign in again to continue.";
    } catch (error) {
      showStatus(error.message || "Could not sign out all devices.", "error");
    }
  }

  function exportableFavoriteUrls() {
    return allFavorites
      .map((favorite) => String(favorite.url || "").trim())
      .filter((url) => /^https?:\/\//i.test(url));
  }

  function openExportLinksDialog() {
    const urls = exportableFavoriteUrls();
    const scopeLabel = IS_PRIVATE_LIBRARY ? "private-window" : "regular-window";
    exportLinksDescription.textContent = urls.length
      ? `Download ${urls.length} active video ${urls.length === 1 ? "URL" : "URLs"} from this ${scopeLabel} library as a plain text file. Trash is not included.`
      : `There are no active video links in this ${scopeLabel} library to export. Trash is not included.`;
    exportLinksConfirm.disabled = !urls.length;
    exportLinksDialog.showModal();
    (urls.length ? exportLinksConfirm : exportLinksNo).focus();
  }

  function exportVideoLinks(event) {
    event.preventDefault();
    const urls = exportableFavoriteUrls();
    if (!urls.length) {
      exportLinksDialog.close();
      showStatus("There are no active video links to export.");
      return;
    }

    const date = new Date().toISOString().slice(0, 10);
    const scope = IS_PRIVATE_LIBRARY ? "private" : "regular";
    const blob = new Blob([`${urls.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const downloadLink = document.createElement("a");
    downloadLink.href = objectUrl;
    downloadLink.download = `tissuebox-${scope}-video-links-${date}.txt`;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

    exportLinksDialog.close();
    showStatus(`${urls.length} video ${urls.length === 1 ? "link" : "links"} exported. Nothing was deleted.`, "success");
  }

  function openDeleteLibraryDialog() {
    deleteLibraryForm.reset();
    deleteLibraryDialog.showModal();
    deleteLibraryConfirm.focus();
  }

  async function deleteEntireLibrary(event) {
    event.preventDefault();
    if (deleteLibraryConfirm.value.trim() !== "DELETE") {
      deleteLibraryConfirm.setCustomValidity("Type DELETE exactly to confirm.");
      deleteLibraryConfirm.reportValidity();
      deleteLibraryConfirm.setCustomValidity("");
      return;
    }
    try {
      await persistVault([], [], []);
      const session = await getCloudSession();
      if (fastStorageAvailable && IS_PRIVATE_LIBRARY) {
        // The old JSON row is retained only as a rollback copy after the
        // performance migration. A deliberate full-library deletion must
        // clear that copy too, otherwise rerunning an old migration could
        // resurrect deleted cards.
        await supabaseRequest(`/rest/v1/${CLOUD_TABLE}?on_conflict=user_id`, {
          method: "POST",
          accessToken: session.accessToken,
          prefer: "resolution=merge-duplicates,return=minimal",
          body: [{ user_id: session.userId, favorites: [], trash: [], folders: [], updated_at: new Date().toISOString() }]
        });
      }
      if (IS_PRIVATE_LIBRARY) await deleteCachedThumbnails(session.userId).catch(() => {});
      const scopePrefix = localVault.userPrefix(session.userId, LIBRARY_SCOPE);
      const scopeMediaKeys = (await localVault.keys()).filter((key) =>
        key.startsWith(scopePrefix + "cover:") ||
        key.startsWith(scopePrefix + "cover-info:") ||
        key.startsWith(scopePrefix + "poster:")
      );
      await localVault.remove(scopeMediaKeys);
      clearMemoryThumbnailCache();
      // Older versions may still have a local one-time migration source. Mark
      // it as completed so deleted items cannot silently return on next open.
      if (IS_PRIVATE_LIBRARY) await storageSet(localStore, { [LEGACY_FAVORITES_MIGRATION_KEY]: true });
      deleteLibraryDialog.close();
      accountDialog.close();
      renderFavorites();
      showStatus(`Your ${IS_PRIVATE_LIBRARY ? "private-window" : "regular-window"} library has been deleted.`, "success");
    } catch (error) {
      showStatus(error.message || "Could not delete your library.", "error");
    }
  }

  function openDeleteAccountDialog() {
    deleteAccountForm.reset();
    deleteAccountError.textContent = "";
    deleteAccountForm.querySelector('button[type="submit"]').disabled = false;
    deleteAccountDialog.showModal();
    deleteAccountConfirm.focus();
  }

  async function deleteEntireAccount(event) {
    event.preventDefault();
    if (deleteAccountConfirm.value.trim() !== "DELETE") {
      deleteAccountConfirm.setCustomValidity("Type DELETE exactly to confirm.");
      deleteAccountConfirm.reportValidity();
      deleteAccountConfirm.setCustomValidity("");
      return;
    }
    const submitButton = deleteAccountForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const session = await getCloudSession();
      // Best effort: clears usernames, friendships and messages. The social setup
      // may not be installed, and that must never block deleting the account.
      try { await globalThis.TissueBOXSocial?.deleteMyData?.(); } catch (_) { /* nothing social to remove */ }
      await supabaseRequest("/rest/v1/rpc/delete_tissuebox_account", {
        method: "POST",
        accessToken: session.accessToken,
        body: {}
      });
      await localVault.purge(session.userId, session.email);
      await Promise.all([
        storageRemove(sessionStore, [
          CLOUD_SESSION_KEY,
          `${localVault.PREFIX}syncSession`,
          `${localVault.PREFIX}syncSession:private`,
          `${localVault.PREFIX}syncSession:regular`
        ]),
        storageRemove(localStore, [
          PERSISTENT_SESSION_KEY,
          REMEMBERED_EMAIL_KEY,
          LEGACY_FAVORITES_MIGRATION_KEY,
          `${LIBRARY_CACHE_PREFIX}${session.userId}`,
          `${LIBRARY_CACHE_PREFIX}regular:${session.userId}`
        ]),
        deleteCachedThumbnails(session.userId).catch(() => {})
      ]);
      clearMemoryThumbnailCache();
      allFavorites = [];
      trashFavorites = [];
      folders = [];
      deviceSessions = [];
      activeCacheUserId = "";
      cloudLibraryReady = false;
      popupSessionGranted = false;
      deleteAccountDialog.close();
      accountDialog.close();
      mainContent.classList.add("hidden");
      authBox.classList.remove("hidden");
      emailInput.value = "";
      setAuthScreen("signup", "");
      errorMsg.textContent = "Your TissueBOX account has been permanently deleted.";
      errorMsg.style.color = "var(--success)";
      emailInput.focus();
    } catch (error) {
      const setupMissing = /delete_tissuebox_account|schema cache|function/i.test(error.message || "");
      deleteAccountError.textContent = setupMissing
        ? "Account deletion needs the latest Supabase SQL setup."
        : (error.message || "Could not delete your account.");
      submitButton.disabled = false;
    }
  }

  async function signOut(showMessage = true, remoteScope = "local") {
    try { globalThis.TissueBOXSocial?.stop?.(); } catch (_) { /* social is optional */ }
    const sessionData = await storageGet(sessionStore, { [CLOUD_SESSION_KEY]: null });
    const session = sessionData[CLOUD_SESSION_KEY];
    const token = session?.accessToken;
    if (token && remoteScope === "local") {
      const deviceId = (await storageGet(localStore, { [DEVICE_ID_KEY]: "" }))[DEVICE_ID_KEY];
      if (deviceId && session?.userId) {
        supabaseRequest(`/rest/v1/${DEVICE_TABLE}?user_id=eq.${encodeURIComponent(session.userId)}&device_id=eq.${encodeURIComponent(deviceId)}`, {
          method: "PATCH",
          accessToken: token,
          body: { signed_out_at: new Date().toISOString() }
        }).catch(() => {});
      }
    }
    if (token && remoteScope) supabaseRequest(`/auth/v1/logout?scope=${remoteScope}`, { method: "POST", accessToken: token }).catch(() => {});
    await Promise.all([
      storageRemove(sessionStore, [
        CLOUD_SESSION_KEY,
        `${localVault.PREFIX}syncSession`,
        `${localVault.PREFIX}syncSession:private`,
        `${localVault.PREFIX}syncSession:regular`
      ]),
      storageRemove(localStore, PERSISTENT_SESSION_KEY),
      session?.userId ? localVault.lock(session.userId, "private").catch(() => {}) : Promise.resolve(),
      session?.userId ? localVault.lock(session.userId, "regular").catch(() => {}) : Promise.resolve()
    ]);
    allFavorites = [];
    trashFavorites = [];
    folders = [];
    activeCacheUserId = "";
    cloudLibraryReady = false;
    clearMemoryThumbnailCache();
    mainContent.classList.add("hidden");
    authBox.classList.remove("hidden");
    const data = await storageGet(localStore, { [REMEMBERED_EMAIL_KEY]: "" });
    setAuthScreen("login", data[REMEMBERED_EMAIL_KEY]);
    passwordInput.focus();
    if (showMessage) errorMsg.textContent = "Signed out.";
  }

  async function confirmSignOut(event) {
    event.preventDefault();
    signOutDialog.close();
    await signOut();
  }

  async function startApplication() {
    updateScopedDangerCopy();
    const settings = await getSettings();
    if (settings.incognitoOnly && !chrome.extension.inIncognitoContext) {
      showPrivateModeWarning();
      return;
    }
    await restoreCardColumns();
    const migration = await storageGet(localStore, { [LEGACY_MIGRATION_KEY]: false });
    if (!migration[LEGACY_MIGRATION_KEY]) {
      await Promise.all([
        storageRemove(localStore, ["bangcloudCloudSession", "bangcloudPersistentCloudSession"]),
        storageRemove(sessionStore, "bangcloudCloudSession"),
        storageSet(localStore, { [LEGACY_MIGRATION_KEY]: true })
      ]);
    }
    try {
      const session = await getCloudSession();
      if (!await localVault.identity(LIBRARY_SCOPE)) {
        showScopeUnlock(session.email);
        return;
      }
      await showMainContent();
      return;
    } catch (_) { /* Giriş ekranı gösterilir. */ }
    onboarding.classList.add("hidden");
    privateModeWarning.classList.add("hidden");
    mainContent.classList.add("hidden");
    const data = await storageGet(localStore, { [REMEMBERED_EMAIL_KEY]: "" });
    setAuthScreen(data[REMEMBERED_EMAIL_KEY] ? "login" : "signup", data[REMEMBERED_EMAIL_KEY]);
    authBox.classList.remove("hidden");
    (data[REMEMBERED_EMAIL_KEY] ? passwordInput : emailInput).focus();
  }

  async function initialise() {
    const firstRun = await storageGet(localStore, { [ONBOARDING_KEY]: false });
    if (!firstRun[ONBOARDING_KEY]) {
      showOnboarding();
      return;
    }
    await startApplication();
  }

  authForm.addEventListener("submit", authenticate);
  switchAuthBtn.addEventListener("click", () => setAuthScreen(authMode === "signup" ? "login" : "signup"));
  forgotPasswordBtn.addEventListener("click", openForgotPasswordDialog);
  forgotPasswordClose.addEventListener("click", () => forgotPasswordDialog.close());
  forgotPasswordCancel.addEventListener("click", () => forgotPasswordDialog.close());
  forgotPasswordForm.addEventListener("submit", sendPasswordReset);
  forgotPasswordDialog.addEventListener("close", () => clearTimeout(resetEmailTimer));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[RESET_EMAIL_RETRY_KEY]) return;
    const deadline = Number(changes[RESET_EMAIL_RETRY_KEY].newValue);
    if (Number.isFinite(deadline)) resetEmailRetryAt = Math.max(resetEmailRetryAt, deadline);
    updateResetEmailButton();
  });
  resetLocalCopyBtn.addEventListener("click", openResetLocalCopyDialog);
  resetLocalCopyClose.addEventListener("click", () => resetLocalCopyDialog.close());
  resetLocalCopyCancel.addEventListener("click", () => resetLocalCopyDialog.close());
  resetLocalCopyForm.addEventListener("submit", resetLocalCopyFromCloud);
  onboardingSkip.addEventListener("click", () => completeOnboarding(true));
  onboardingBack.addEventListener("click", () => {
    onboardingStep = Math.max(0, onboardingStep - 1);
    renderOnboardingStep();
  });
  onboardingNext.addEventListener("click", () => {
    if (onboardingStep < onboardingPages.length - 1) {
      onboardingStep += 1;
      renderOnboardingStep();
      return;
    }
    completeOnboarding(false);
  });
  onboardingModeOptions.forEach((option) => option.addEventListener("click", () => chooseOnboardingMode(option.dataset.onboardingMode)));
  searchInput.addEventListener("input", () => {
    selectedFavoriteIds.clear();
    updateSelectionUI();
    clearTimeout(searchRenderTimer);
    searchRenderTimer = setTimeout(renderFavorites, 120);
  });
  siteFilter.addEventListener("change", () => {
    selectedFavoriteIds.clear();
    renderFavorites();
  });
  selectCardsBtn.addEventListener("click", () => {
    if (bulkBusy) return;
    if (selectionMode) resetSelection();
    else beginSelection();
  });
  selectAllBtn.addEventListener("click", () => {
    if (bulkBusy) return;
    // Flush a pending search before selecting, including lazily rendered cards.
    clearTimeout(searchRenderTimer);
    renderFavorites();
    visibleFavorites.forEach(item => selectedFavoriteIds.add(item.id));
    updateSelectionUI();
  });
  clearSelectionBtn.addEventListener("click", () => {
    if (bulkBusy) return;
    resetSelection();
  });
  bulkDeleteBtn.addEventListener("click", requestBulkDelete);
  bulkAddFolderBtn.addEventListener("click", openBulkFolderDialog);
  bulkRestoreBtn.addEventListener("click", () => runBulkAction("restore"));
  bulkRemoveFolderBtn.addEventListener("click", () => runBulkAction("remove-folder"));
  bulkDeleteForm.addEventListener("submit", event => {
    event.preventDefault();
    runBulkAction("delete", pendingBulkDelete);
  });
  ["bulk-delete-close", "bulk-delete-cancel"].forEach(id => {
    document.getElementById(id).addEventListener("click", () => {
      if (!bulkBusy) bulkDeleteDialog.close();
    });
  });
  bulkDeleteDialog.addEventListener("close", () => { pendingBulkDelete = null; });
  bulkDeleteDialog.addEventListener("cancel", event => { if (bulkBusy) event.preventDefault(); });
  ["bulk-folder-close", "bulk-folder-cancel"].forEach(id => {
    document.getElementById(id).addEventListener("click", () => {
      if (!bulkBusy) bulkFolderDialog.close();
    });
  });
  bulkFolderDialog.addEventListener("cancel", event => { if (bulkBusy) event.preventDefault(); });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || bulkBusy || !selectionMode || document.querySelector("dialog[open]")) return;
    resetSelection();
    selectCardsBtn.focus();
  });
  let panelScrollFrame = 0;
  let panelDeferredRender = 0;
  mainContent.addEventListener("scroll", () => {
    if (IS_FULL_PAGE_LIBRARY || panelScrollFrame) return;
    panelScrollFrame = requestAnimationFrame(() => {
      panelScrollFrame = 0;
      if (document.querySelector(".folder-picker:not(.hidden)")) closeFolderPickers();
      if (panelDeferredRender || renderedFavoriteCount >= visibleRenderItems.length) return;
      const run = () => {
        panelDeferredRender = 0;
        maybeRenderMoreCards();
      };
      panelDeferredRender = typeof requestIdleCallback === "function"
        ? requestIdleCallback(run, { timeout: 180 })
        : setTimeout(run, 0);
    });
  }, { passive: true });
  if (IS_FULL_PAGE_LIBRARY) {
    let scrollFrame = 0;
    let deferredRender = 0;
    const headerHeight = document.querySelector(".app-header")?.offsetHeight || 70;
    let pageScrolled = null;
    const updateFullPageScrollState = () => {
      const nextScrolled = mainContent.scrollTop >= headerHeight;
      if (nextScrolled === pageScrolled) return;
      pageScrolled = nextScrolled;
      document.documentElement.classList.toggle("library-page-scrolled", nextScrolled);
    };
    const scheduleMoreCards = () => {
      if (deferredRender || renderedFavoriteCount >= visibleRenderItems.length) return;
      const run = () => {
        deferredRender = 0;
        maybeRenderMoreCards();
      };
      deferredRender = typeof requestIdleCallback === "function"
        ? requestIdleCallback(run, { timeout: 240 })
        : setTimeout(run, 0);
    };
    mainContent.addEventListener("scroll", () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        updateFullPageScrollState();
        if (document.querySelector(".folder-picker:not(.hidden)")) closeFolderPickers();
        scheduleMoreCards();
      });
    }, { passive: true });
    updateFullPageScrollState();
  }
  sortSelect.addEventListener("change", () => {
    rebuildCustomSelect(sortSelect);
    renderFavorites();
  });
  [siteFilter, sortSelect].forEach(initialiseCustomSelect);
  // Every modal follows the same lightweight interaction: clicking the dimmed
  // panel around its card dismisses it, while clicks inside the card do not.
  document.querySelectorAll("dialog").forEach((dialog) => {
    let pressedOnBackdrop = false;
    dialog.addEventListener("pointerdown", (event) => {
      pressedOnBackdrop = event.target === dialog;
    });
    dialog.addEventListener("click", (event) => {
      if (pressedOnBackdrop && event.target === dialog && dialog.open && !(dialog === bulkDeleteDialog && bulkBusy)) dialog.close();
      pressedOnBackdrop = false;
    });
    dialog.addEventListener("pointercancel", () => { pressedOnBackdrop = false; });
  });
  accountDialog.addEventListener("close", restoreLibraryPopupLayout);
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".select-menu")) closeCustomSelects();
    if (!event.target.closest(".folder-action-wrap, .folder-picker")) closeFolderPickers();
  });
  logoutBtn.addEventListener("click", () => signOutDialog.showModal());
  signOutCancel.addEventListener("click", () => signOutDialog.close());
  signOutNo.addEventListener("click", () => signOutDialog.close());
  signOutForm.addEventListener("submit", confirmSignOut);
  openLibraryBtn.addEventListener("click", openFullPageLibrary);
  trashBtn.addEventListener("click", () => setTrashView(true));
  sidebarAllVideos.addEventListener("click", setMainView);
  sidebarTrash.addEventListener("click", () => setTrashView(true));
  sidebarUncategorized.addEventListener("click", () => openFolder(UNCATEGORIZED_FOLDER_ID));
  panelUncategorized.addEventListener("click", () => openFolder(UNCATEGORIZED_FOLDER_ID));
  sidebarUnavailable.addEventListener("click", () => openFolder(UNAVAILABLE_FOLDER_ID));
  panelUnavailable.addEventListener("click", () => openFolder(UNAVAILABLE_FOLDER_ID));
  sidebarCreateFolder.addEventListener("click", openFolderDialog);
  emptyTrashBtn.addEventListener("click", openEmptyTrashDialog);
  backToVideosBtn.addEventListener("click", setMainView);
  createFolderBtn.addEventListener("click", openFolderDialog);
  folderCancel.addEventListener("click", () => folderDialog.close());
  folderDialog.addEventListener("close", () => { editingFolderId = null; });
  folderForm.addEventListener("submit", saveFolder);
  renameFolderBtn.addEventListener("click", () => openRenameFolderDialog());
  deleteFolderBtn.addEventListener("click", openDeleteFolderDialog);
  deleteFolderCancel.addEventListener("click", () => deleteFolderDialog.close());
  deleteFolderNo.addEventListener("click", () => deleteFolderDialog.close());
  deleteFolderForm.addEventListener("submit", confirmDeleteActiveFolder);
  emptyTrashCancel.addEventListener("click", () => emptyTrashDialog.close());
  alternativesClose.addEventListener("click", () => alternativesDialog.close());
  alternativesDialog.addEventListener("close", () => { alternativesRequestId += 1; });
  emptyTrashNo.addEventListener("click", () => emptyTrashDialog.close());
  emptyTrashForm.addEventListener("submit", emptyTrash);
  signOutAllBtn.addEventListener("click", openSignOutAllDialog);
  signOutAllCancel.addEventListener("click", () => signOutAllDialog.close());
  signOutAllNo.addEventListener("click", () => signOutAllDialog.close());
  signOutAllForm.addEventListener("submit", signOutAllDevices);
  exportLinksBtn.addEventListener("click", openExportLinksDialog);
  exportLinksCancel.addEventListener("click", () => exportLinksDialog.close());
  exportLinksNo.addEventListener("click", () => exportLinksDialog.close());
  exportLinksForm.addEventListener("submit", exportVideoLinks);
  deleteLibraryBtn.addEventListener("click", openDeleteLibraryDialog);
  deleteLibraryCancel.addEventListener("click", () => deleteLibraryDialog.close());
  deleteLibraryNo.addEventListener("click", () => deleteLibraryDialog.close());
  deleteLibraryForm.addEventListener("submit", deleteEntireLibrary);
  deleteAccountBtn.addEventListener("click", openDeleteAccountDialog);
  deleteAccountCancel.addEventListener("click", () => deleteAccountDialog.close());
  deleteAccountNo.addEventListener("click", () => deleteAccountDialog.close());
  deleteAccountForm.addEventListener("submit", deleteEntireAccount);
  cardColumnsControl.querySelectorAll(".column-choice").forEach((button) => {
    button.addEventListener("click", () => setCardColumns(button.dataset.columns));
  });
  folderScrollPrev.addEventListener("click", () => scrollFolderCarousel(-1));
  folderScrollNext.addEventListener("click", () => scrollFolderCarousel(1));
  folderCarouselViewport.addEventListener("scroll", updateFolderCarouselControls, { passive: true });
  folderCarouselViewport.addEventListener("wheel", (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    folderCarouselViewport.scrollBy({ left: event.deltaY, behavior: "auto" });
  }, { passive: false });
  accountBtn.addEventListener("click", openAccountDialog);
  settingsTabs.forEach((tab) => tab.addEventListener("click", () => selectSettingsTab(tab.dataset.settingsTab)));
  accountDialog.querySelector("#account-cancel").addEventListener("click", () => accountDialog.close());
  accountDone.addEventListener("click", () => accountDialog.close());
  passwordForm.addEventListener("submit", updatePassword);
  askEveryOpen.addEventListener("change", () => changeSecuritySetting(askEveryOpen));
  askOnRestart.addEventListener("change", () => changeSecuritySetting(askOnRestart));
  incognitoOnlyMode.addEventListener("change", changeIncognitoModeSetting);
  privateModeCancel.addEventListener("click", () => privateModeDialog.close());
  privateModeNo.addEventListener("click", () => privateModeDialog.close());
  privateModeForm.addEventListener("submit", confirmPrivateOnlyMode);
  floatingButtonEnabled.addEventListener("change", () => changeFloatingButtonSetting(floatingButtonEnabled));
  autoLinkCheck.addEventListener("change", () => { saveSettings({ autoLinkCheck: autoLinkCheck.checked }).catch(() => {}); });
  headerFloatingButtonEnabled.addEventListener("change", () => changeFloatingButtonSetting(headerFloatingButtonEnabled));
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[SECURITY_SETTINGS_KEY]) {
      const enabled = changes[SECURITY_SETTINGS_KEY].newValue?.floatingButtonEnabled !== false;
      floatingButtonEnabled.checked = enabled;
      headerFloatingButtonEnabled.checked = enabled;
    }
    if (areaName !== "local" || !activeCacheUserId) return;
    const prefix = localVault.userPrefix(activeCacheUserId, LIBRARY_SCOPE);
    const changedKeys = Object.keys(changes).filter(key => key.startsWith(prefix));
    if (!changedKeys.length) return;
    const libraryChanged = changedKeys.some(key => /:(?:snapshot|op|ack|cover|cover-info):/.test(key));
    clearTimeout(localReloadTimer);
    localReloadTimer = setTimeout(() => {
      (libraryChanged ? reloadLocalLibrary(true) : updateSyncStatus()).catch(() => {});
    }, libraryChanged ? 90 : 140);
  });
  window.addEventListener("pagehide", () => {
    try { chrome.runtime.sendMessage({ type: "tissuebox-popup-closed" }); } catch (_) { /* Popup kapanırken yanıt beklenmez. */ }
  });
  initialise();
});
