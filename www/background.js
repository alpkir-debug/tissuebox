if (typeof importScripts === "function" && typeof window === "undefined") importScripts("local-vault.js", "sync-engine.js");
// TissueBOX oturumu, seçilen güvenlik tercihlerine göre saklanır.
// storage.session Opera tamamen kapandığında silinir.
const sessionStorageArea = chrome.storage.session || chrome.storage.local;
const SUPABASE_URL = "https://yaujdcrmczlubdzglmzg.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Ecx45d3ZilDXdDCyg4IBEA_1wuT8FDJ";
const CLOUD_SESSION_KEY = "tissueboxCloudSession";
const MAX_INLINE_THUMBNAIL_LENGTH = 1400000;
const MAX_ORIGINAL_THUMBNAIL_BYTES = 1000000;
const MAX_THUMBNAIL_CANDIDATES = 5;
const THUMBNAIL_DOWNLOAD_BUDGET_MS = 7000;
const LOCAL_SYNC_ALARM = "tissuebox-local-sync";
const localVault = globalThis.TissueBOXLocal;
const LIBRARY_SCOPE = chrome.extension.inIncognitoContext ? "private" : "regular";
const LOCAL_SYNC_SESSION_KEY = `${localVault.PREFIX}syncSession:${LIBRARY_SCOPE}`;
let syncRefresh = null;
const ACTION_ICON_PATHS = {
  regular: { 16: "icon-blue-16.png", 32: "icon-blue-32.png", 48: "icon-blue-48.png", 128: "icon-blue-128.png" },
  private: { 16: "icon-16.png", 32: "icon-32.png", 48: "icon-48.png", 128: "icon-128.png" }
};

function setActionIconForTab(tab) {
  if (!Number.isInteger(tab?.id)) return;
  chrome.action.setIcon({ tabId: tab.id, path: tab.incognito ? ACTION_ICON_PATHS.private : ACTION_ICON_PATHS.regular }, () => {
    void chrome.runtime.lastError;
  });
}

function refreshActionIcons() {
  chrome.tabs.query({}, (tabs) => {
    if (chrome.runtime.lastError) return;
    tabs.forEach(setActionIconForTab);
  });
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError) return;
    setActionIconForTab(tab);
  });
});
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" || changeInfo.status === "complete") setActionIconForTab(tab);
});
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId }, (tabs) => {
    if (!chrome.runtime.lastError) setActionIconForTab(tabs[0]);
  });
});

async function sessionForLocalSync(userId) {
  const unlocked = await localVault.identity(LIBRARY_SCOPE);
  if (unlocked?.userId !== userId) return null;
  const stored = await storageGet(chrome.storage.session, { [LOCAL_SYNC_SESSION_KEY]: null, [localVault.PREFIX + "syncSession"]: null, [CLOUD_SESSION_KEY]: null });
  let session = stored[LOCAL_SYNC_SESSION_KEY] || stored[localVault.PREFIX + "syncSession"] || stored[CLOUD_SESSION_KEY];
  if (session?.userId !== userId || !session.accessToken) return null;
  if (session.expiresAt > Date.now()) return session;
  if (!session.refreshToken) return null;
  if (!syncRefresh) {
    syncRefresh = cloudRequest("/auth/v1/token?grant_type=refresh_token", {
      method: "POST", body: { refresh_token: session.refreshToken }
    }).then(async data => {
      const updated = { accessToken: data.access_token, refreshToken: data.refresh_token, userId: data.user.id,
        email: data.user.email, expiresAt: Date.now() + Math.max(0, data.expires_in - 60) * 1000 };
      await new Promise((resolve, reject) => chrome.storage.session.set({ [LOCAL_SYNC_SESSION_KEY]: updated, [CLOUD_SESSION_KEY]: updated }, () => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve()));
      return updated;
    }).finally(() => { syncRefresh = null; });
  }
  return syncRefresh;
}

// Runs in the original page only to retrieve the original poster file. It
// never draws a video frame or captures the screen.
async function originalPosterInPage(details) {
  if (location.href !== (details.pageUrl || details.url)) return null;
  const candidates = [...new Set([details.thumbnail, details.thumbnailFallback, ...(details.thumbnailCandidates || [])])]
    .filter(url => /^https?:/.test(url || "")).slice(0, 3);
  const deadline = Date.now() + 6500;
  for (const url of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(2200, remaining));
    try {
      const response = await fetch(url, { credentials: "include", cache: "force-cache", signal: controller.signal });
      if (!response.ok || !(response.headers.get("content-type") || "").startsWith("image/")) continue;
      const blob = await response.blob();
      if (!blob.size || blob.size > 1000000) continue;
      const thumbnail = await new Promise(resolve => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => resolve(""); reader.readAsDataURL(blob);
      });
      if (thumbnail) return { thumbnail, thumbnailFallback: "" };
    } catch (_) { /* Fall back to extension-context retrieval. */ }
    finally { clearTimeout(timer); }
  }
  return null;
}

// The floating button lives in an isolated content-script world. Re-read the
// active player in the page's MAIN world so it gets the same title, poster and
// live-frame access as the popup's Save button.
async function enrichFloatingDetailsInPage(details) {
  const toUrl = (value) => {
    try {
      const url = new URL(String(value || "").trim(), document.baseURI);
      return /^https?:$/.test(url.protocol) ? url.href : "";
    } catch (_) { return ""; }
  };
  const cleanTitle = (value) => String(value || "").replace(/\s+/g, " ").trim();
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
  const oEmbed = await readOEmbed();
  const pageMetadataCandidates = [
    oEmbed?.thumbnail_url,
    oEmbed?.thumbnailUrl,
    document.querySelector('meta[property="og:image:secure_url"]')?.content,
    document.querySelector('meta[property="og:image"]')?.content,
    document.querySelector('meta[name="twitter:image"]')?.content,
    document.querySelector('meta[property="twitter:image"]')?.content,
    document.querySelector('meta[itemprop="thumbnailUrl"]')?.content,
    document.querySelector('link[rel="image_src"]')?.href
  ].map(toUrl).filter(Boolean);
  const pageTitle = cleanTitle(oEmbed?.title)
    || cleanTitle(document.querySelector('meta[property="og:title"]')?.content)
    || cleanTitle(document.querySelector('meta[name="twitter:title"]')?.content);
  const pageSource = cleanTitle(oEmbed?.provider_name)
    || cleanTitle(document.querySelector('meta[property="og:site_name"]')?.content)
    || location.hostname.replace(/^www\./, "");
  const visibleArea = (element) => {
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    return Math.max(0, Math.min(innerWidth, rect.right) - Math.max(0, rect.left))
      * Math.max(0, Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top));
  };
  const fullscreen = document.fullscreenElement;
  const fullscreenVideo = fullscreen?.matches?.("video")
    ? fullscreen
    : fullscreen?.querySelector?.("video");
  const video = fullscreenVideo
    || [...document.querySelectorAll("video")].find((item) => item.offsetParent !== null)
    || document.querySelector("video");
  if (!video) {
    const candidates = [...new Set([
      ...pageMetadataCandidates,
      ...[details?.thumbnail, details?.thumbnailFallback, ...(details?.thumbnailCandidates || [])].map(toUrl)
    ].filter(Boolean))];
    return {
      ...details,
      pageUrl: location.href,
      title: pageTitle || details?.title || cleanTitle(document.title) || "Video page",
      source: pageSource || details?.source,
      thumbnail: candidates[0] || details?.thumbnail || "",
      thumbnailFallback: candidates[1] || details?.thumbnailFallback || "",
      thumbnailCandidates: candidates
    };
  }

  const semanticScope = video.closest("article, [role='article'], [data-testid*='post'], [data-e2e*='feed']");
  const scope = semanticScope || video.closest("figure")
    || (() => {
      let parent = video.parentElement;
      for (let depth = 0; parent && parent !== document.body && depth < 7; depth += 1, parent = parent.parentElement) {
        if (parent.querySelector("h1, h2, h3, [role='heading'], [data-testid*='title'], [data-a-target*='title']")) return parent;
      }
      return video.parentElement?.parentElement || video.parentElement || document;
    })();
  const siteName = pageSource;
  const genericTitle = /^(?:(?:.+\s)?(?:video|media)\s+player(?:\s.+)?|(?:.+\s)?medya oynatıcısı(?:\s.+)?|player|home|watch|watch live|videos?|popular videos?|discover(?: popular)? videos?|explore|for you|following|live|share|follow|subscribe|chat|settings|fullscreen|theater mode)$/i;
  const titleCandidates = [
    ...[...document.querySelectorAll("[data-a-target*='stream-title'], [data-testid*='stream-title'], [data-test-selector*='stream-title']")]
      .slice(0, 20).map((element) => element.textContent || element.getAttribute("aria-label")),
    ...[...(scope.querySelectorAll?.("h1, h2, h3, [role='heading'], figcaption, [data-testid*='title'], [data-testid*='message'], [data-testid*='caption'], [data-ad-rendering-role='story_message'], [data-e2e*='desc'], [data-e2e*='title'], [data-a-target*='title'], [aria-label*='title' i]") || [])]
      .slice(0, 60).map((element) => element.textContent || element.getAttribute("aria-label")),
    video.getAttribute("title"), video.getAttribute("aria-label")
  ].map(cleanTitle).filter((title) => title.length >= 3 && title.length <= 300
    && !genericTitle.test(title) && title.toLowerCase() !== siteName.toLowerCase());

  const isContentUrl = (value) => {
    try {
      const url = new URL(value, location.href);
      return /\/(?:video|videos|watch|clip|clips|reel|reels|shorts|status|post|posts|comments|live)(?:\/|$)/i.test(url.pathname)
        || [...url.searchParams.keys()].some((key) => /^(?:v|video|video_id|clip|story_fbid)$/i.test(key));
    } catch (_) { return false; }
  };
  const currentUrl = toUrl(location.href);
  const currentPage = new URL(currentUrl);
  const pageIdentityUrl = [
    toUrl(document.querySelector('link[rel="canonical"]')?.href),
    toUrl(document.querySelector('meta[property="og:url"], meta[name="twitter:url"]')?.content)
  ].find((candidate) => {
    if (!candidate) return false;
    const url = new URL(candidate);
    return url.origin === currentPage.origin
      && ((url.pathname.replace(/\/$/, "") === currentPage.pathname.replace(/\/$/, "") && url.search === currentPage.search)
        || isContentUrl(candidate));
  });
  const directVideoUrl = toUrl(video.closest?.("a[href]")?.href);
  const nearbyUrl = semanticScope
    ? [...semanticScope.querySelectorAll("a[href]")].map((anchor) => toUrl(anchor.href)).find(isContentUrl)
    : "";
  const contentUrl = isContentUrl(currentUrl)
    ? currentUrl
    : (pageIdentityUrl || (isContentUrl(directVideoUrl) ? directVideoUrl : "") || nearbyUrl || currentUrl);

  let liveFrame = "";
  if (video.duration === Infinity && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    try {
      const scale = Math.min(1, 640 / video.videoWidth, 640 / video.videoHeight);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let light = 0;
      const step = Math.max(4, Math.floor(pixels.length / 400 / 4) * 4);
      for (let index = 0; index < pixels.length; index += step) light += pixels[index] + pixels[index + 1] + pixels[index + 2];
      if (light >= 1200) liveFrame = canvas.toDataURL("image/webp", .78);
    } catch (_) { /* Protected players safely fall back to their poster. */ }
  }

  const candidates = [...new Set([
    ...pageMetadataCandidates,
    ...[details?.thumbnail, details?.thumbnailFallback, ...(details?.thumbnailCandidates || [])].map(toUrl),
    toUrl(video.poster || video.getAttribute("poster"))
  ].filter(Boolean))];

  let inlineThumbnail = liveFrame;
  if (!inlineThumbnail) {
    const deadline = Date.now() + 5000;
    for (const candidate of candidates.slice(0, 6)) {
      if (Date.now() >= deadline) break;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(300, Math.min(1800, deadline - Date.now())));
      try {
        const response = await fetch(candidate, { credentials: "include", cache: "force-cache", signal: controller.signal });
        if (!response.ok || !(response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) continue;
        const blob = await response.blob();
        if (!blob.size || blob.size > 1000000) continue;
        inlineThumbnail = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        });
        if (inlineThumbnail) break;
      } catch (_) { /* Try the next original image candidate. */ }
      finally { clearTimeout(timer); }
    }
  }
  const duration = Number(video.duration);
  return {
    ...details,
    pageUrl: location.href,
    url: contentUrl || details?.url || location.href,
    canonicalUrl: contentUrl || details?.canonicalUrl || details?.url || location.href,
    title: pageTitle || titleCandidates[0] || (!genericTitle.test(cleanTitle(details?.title)) ? details?.title : "") || cleanTitle(document.title) || "Video page",
    source: pageSource || details?.source || siteName,
    thumbnail: inlineThumbnail || candidates[0] || details?.thumbnail || "",
    thumbnailFallback: inlineThumbnail ? "" : (candidates[1] || details?.thumbnailFallback || ""),
    thumbnailCandidates: candidates,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : details?.durationSeconds || null
  };
}

async function enrichFloatingDetails(details, tabId) {
  if (!Number.isInteger(tabId)) return details;
  try {
    const result = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: enrichFloatingDetailsInPage, args: [details || {}] });
    return result?.[0]?.result || details;
  } catch (_) { return details; }
}

// YouTube is a single-page application, so its ordinary meta tags can briefly
// describe the previous route (or only the site itself). Resolve the current
// player by video ID at the final save boundary so panel and floating saves use
// the same title, destination and original thumbnail.
function repairYouTubeDetailsInPage(input) {
  const details = input && typeof input === "object" ? input : {};
  let page;
  try { page = new URL(location.href); } catch (_) { return details; }
  const isYouTube = /(^|\.)youtube\.com$/i.test(page.hostname) || /^youtu\.be$/i.test(page.hostname);
  if (!isYouTube) return details;
  const pathId = page.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/i)?.[1]
    || (page.hostname === "youtu.be" ? page.pathname.split("/").filter(Boolean)[0] : "");
  const videoId = String(page.searchParams.get("v") || pathId || "").trim();
  if (!/^[\w-]{6,}$/.test(videoId)) return details;

  const responses = [];
  const addResponse = (value) => {
    if (!value || typeof value !== "object") return;
    const responseId = String(value.videoDetails?.videoId || value.currentVideoEndpoint?.watchEndpoint?.videoId || "");
    if (!responseId || responseId === videoId) responses.push(value);
  };
  try { addResponse(document.getElementById("movie_player")?.getPlayerResponse?.()); } catch (_) {}
  try { addResponse(document.querySelector("ytd-player")?.getPlayerResponse?.()); } catch (_) {}
  try { addResponse(document.querySelector("ytd-watch-flexy")?.playerData); } catch (_) {}
  try { addResponse(window.ytInitialPlayerResponse); } catch (_) {}
  const player = responses.find((value) => String(value.videoDetails?.videoId || "") === videoId) || responses[0] || null;
  let videoData = null;
  try { videoData = document.getElementById("movie_player")?.getVideoData?.() || null; } catch (_) {}
  if (videoData?.video_id && String(videoData.video_id) !== videoId) videoData = null;

  const cleanTitle = (value) => {
    const title = String(value || "").replace(/\s+/g, " ").replace(/\s*-\s*YouTube\s*$/i, "").trim();
    return /^(?:youtube|youtube\.com|youtube video)$/i.test(title) ? "" : title;
  };
  const title = cleanTitle(player?.videoDetails?.title)
    || cleanTitle(videoData?.title)
    || cleanTitle(document.querySelector("ytd-watch-metadata h1 yt-formatted-string, #title h1 yt-formatted-string, h1.ytd-watch-metadata, ytd-reel-player-overlay-renderer h2")?.textContent)
    || cleanTitle(document.querySelector('meta[name="title"], meta[property="og:title"], meta[name="twitter:title"]')?.content)
    || cleanTitle(document.title)
    || cleanTitle(details.title);
  const responseThumbnails = [...(player?.videoDetails?.thumbnail?.thumbnails || [])]
    .map((item) => String(item?.url || "")).filter((url) => /^https?:/i.test(url)).reverse();
  const directThumbnails = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
  ];
  const candidates = [...new Set([...directThumbnails, ...responseThumbnails,
    details.thumbnail, details.thumbnailFallback, ...(details.thumbnailCandidates || [])]
    .filter((value) => /^https?:/i.test(String(value || ""))))];
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  return {
    ...details,
    pageUrl: location.href,
    url: location.href,
    canonicalUrl,
    title: title || "YouTube video",
    source: "YouTube",
    thumbnail: candidates[0] || "",
    thumbnailFallback: candidates[1] || "",
    thumbnailCandidates: candidates
  };
}

async function repairYouTubeDetails(details, tabId) {
  let repaired = details && typeof details === "object" ? details : {};
  if (Number.isInteger(tabId)) {
    try {
      const result = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: repairYouTubeDetailsInPage, args: [repaired] });
      repaired = result?.[0]?.result || repaired;
    } catch (_) { /* The page extractor below still has a network fallback. */ }
  }
  let page;
  try { page = new URL(repaired.canonicalUrl || repaired.url || ""); } catch (_) { return repaired; }
  const isYouTube = /(^|\.)youtube\.com$/i.test(page.hostname) || /^youtu\.be$/i.test(page.hostname);
  if (!isYouTube) return repaired;
  const pathId = page.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/i)?.[1]
    || (page.hostname === "youtu.be" ? page.pathname.split("/").filter(Boolean)[0] : "");
  const videoId = String(page.searchParams.get("v") || pathId || "").trim();
  if (!/^[\w-]{6,}$/.test(videoId)) return repaired;
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const genericTitle = /^(?:youtube|youtube\.com|youtube video)$/i.test(String(repaired.title || "").trim());
  let oEmbed = null;
  if (!repaired.title || genericTitle) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`, { cache: "force-cache", credentials: "omit", signal: controller.signal });
      if (response.ok) oEmbed = await response.json();
    } catch (_) { /* Direct ID-based cover and page title remain available. */ }
    finally { clearTimeout(timer); }
  }
  const candidates = [...new Set([
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    oEmbed?.thumbnail_url,
    repaired.thumbnail,
    repaired.thumbnailFallback,
    ...(repaired.thumbnailCandidates || [])
  ].filter((value) => /^https?:/i.test(String(value || ""))))];
  return {
    ...repaired,
    canonicalUrl,
    title: String(oEmbed?.title || (!genericTitle ? repaired.title : "") || "YouTube video").trim(),
    source: "YouTube",
    thumbnail: candidates[0] || "",
    thumbnailFallback: candidates[1] || "",
    thumbnailCandidates: candidates
  };
}

async function captureLocalPoster(details, tabId) {
  if (Number.isInteger(tabId) && !/^data:image\//.test(details.thumbnail || "")) {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: originalPosterInPage, args: [details] });
      if (results?.[0]?.result?.thumbnail) return cacheOriginalThumbnail(results[0].result);
    } catch (_) { /* The page may have closed; the durable job still has its URLs. */ }
  }
  return cacheOriginalThumbnail(details);
}

async function saveLocalVideo(details, tabId) {
  const identity = await localVault.identity(LIBRARY_SCOPE);
  if (!identity) throw new Error("Unlock TissueBOX from its panel before saving a video.");
  details = await repairYouTubeDetails(details, tabId);
  const url = String(details?.url || "");
  if (!/^https?:/.test(url)) throw new Error("Open a video page first.");
  const view = await localVault.read(identity.userId, LIBRARY_SCOPE);
  const canonicalUrl = /^https?:/.test(details.canonicalUrl || "") ? details.canonicalUrl : url;
  // Duplicate detection is deliberately limited to the active library. Trash
  // is historical data: even one hundred deleted copies must not block a new
  // save of the same page.
  const activeFavorites = view.favorites.filter((video) => !video.deletedAt);
  if (activeFavorites.some(v => (v.canonicalUrl || v.url) === canonicalUrl)) return { message: "This video is already in TissueBOX." };
  const favorite = {
    id: newId(), url, canonicalUrl, title: String(details.title || "Video page").slice(0, 300),
    source: String(details.source || new URL(url).hostname).slice(0, 120),
    durationSeconds: Number.isFinite(Number(details.durationSeconds)) && Number(details.durationSeconds) > 0 ? Math.round(Number(details.durationSeconds)) : null,
    qualityLabel: cleanQualityLabel(details.qualityLabel), addedAt: new Date().toISOString(), deletedAt: null,
    thumbnail: cleanThumbnail(details.thumbnail), thumbnailFallback: cleanThumbnail(details.thumbnailFallback)
  };
  await localVault.enqueue(identity.userId, [{ type: "video.put", id: favorite.id, value: favorite }], {
    poster: /^data:image\//.test(favorite.thumbnail) ? null : { id: favorite.id, details, tabId },
    scope: LIBRARY_SCOPE
  });
  await localVault.status(identity.userId, { state: "pending", message: "Saved on this device · sync pending" }, LIBRARY_SCOPE);
  TissueBOXSync.kick(identity.userId);
  return { message: "Saved on this device. Cloud sync runs in the background.", id: favorite.id };
}

TissueBOXSync.configure({ request: cloudRequest, capture: captureLocalPoster, getSession: sessionForLocalSync, scope: LIBRARY_SCOPE });
async function wakeLocalSync() {
  const identity = await localVault.identity(LIBRARY_SCOPE);
  if (identity) TissueBOXSync.kick(identity.userId);
}
// `alarms` keeps pending offline changes moving after Chromium suspends the
// service worker. Guarding the API also prevents one unsupported browser build
// from taking down every message listener below it.
// ---- Messages badge on the toolbar icon ------------------------------------
// The popup shows the exact count while it is open. While it is closed, this
// quick alarm asks one tiny RPC for "unread messages + waiting friend requests"
// and mirrors it onto the extension icon as a red number.
const SOCIAL_BADGE_ALARM = "tissuebox-social-badge";

function setSocialBadge(count) {
  const total = Math.max(0, Math.floor(Number(count) || 0));
  try {
    chrome.action.setBadgeBackgroundColor({ color: "#ff453a" });
    chrome.action.setBadgeText({ text: total > 99 ? "99+" : total ? String(total) : "" });
    chrome.action.setTitle({ title: total ? `TissueBOX · ${total} new` : "TissueBOX" });
  } catch (_) { /* action API unavailable in this context */ }
}

async function refreshSocialBadge() {
  try {
    const identity = await localVault.identity(LIBRARY_SCOPE);
    const session = identity ? await sessionForLocalSync(identity.userId) : null;
    if (!session) { setSocialBadge(0); return; }
    const count = await cloudRequest("/rest/v1/rpc/social_unread_count", { method: "POST", accessToken: session.accessToken, body: {}, timeoutMs: 8000 });
    setSocialBadge(count);
  } catch (error) {
    // Messaging not installed yet (function missing) means there is nothing to show.
    if (error?.status === 404) setSocialBadge(0);
    // Any other failure (offline, VPN, expired session): keep the last number.
  }
}

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === LOCAL_SYNC_ALARM) wakeLocalSync().catch(() => {});
    if (alarm.name === SOCIAL_BADGE_ALARM) refreshSocialBadge();
  });
  chrome.alarms.get(LOCAL_SYNC_ALARM, alarm => {
    if (!alarm) chrome.alarms.create(LOCAL_SYNC_ALARM, { periodInMinutes: 1 });
  });
  chrome.alarms.get(SOCIAL_BADGE_ALARM, alarm => {
    if (!alarm) chrome.alarms.create(SOCIAL_BADGE_ALARM, { delayInMinutes: 0.2, periodInMinutes: 0.5 });
  });
}
chrome.runtime.onStartup?.addListener(() => refreshSocialBadge());
chrome.runtime.onInstalled?.addListener(() => refreshSocialBadge());
chrome.storage.onChanged.addListener((changes, area) => {
  const operationChanged = Object.keys(changes).some((key) => {
    const inScope = LIBRARY_SCOPE === "regular"
      ? key.startsWith(localVault.PREFIX + "regular:")
      : key.startsWith(localVault.PREFIX) && !key.startsWith(localVault.PREFIX + "regular:");
    return inScope && key.includes(":op:") && changes[key].newValue;
  });
  if (area === "local" && operationChanged) wakeLocalSync().catch(() => {});
});

function storageGet(area, keys) {
  return new Promise((resolve, reject) => {
    area.get(keys, (result) => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result));
  });
}

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function cleanThumbnail(value) {
  const thumbnail = String(value || "");
  if (/^https?:/i.test(thumbnail)) return thumbnail;
  if (/^data:image\/(?:avif|gif|jpe?g|png|webp);base64,/i.test(thumbnail) && thumbnail.length <= MAX_INLINE_THUMBNAIL_LENGTH) return thumbnail;
  return "";
}

function cleanQualityLabel(value) {
  const label = String(value || "").trim();
  return /^(?:[248]K|(?:[1-9]\d{2,3})p(?:\d{1,2})?)$/i.test(label) ? label.toUpperCase() : "";
}

function thumbnailCandidates(details) {
  const extraCandidates = Array.isArray(details?.thumbnailCandidates) ? details.thumbnailCandidates : [];
  return [details?.thumbnail, details?.thumbnailFallback, ...extraCandidates]
    .map(cleanThumbnail)
    .filter(Boolean)
    .filter((url, index, all) => all.indexOf(url) === index);
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${blob.type || "image/jpeg"};base64,${btoa(binary)}`;
}

async function compactImageBlob(blob) {
  if (!blob || blob.size <= 64 * 1024 || typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return blob;
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 640 / Math.max(1, bitmap.width), 360 / Math.max(1, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return blob;
    context.drawImage(bitmap, 0, 0, width, height);
    const compact = await canvas.convertToBlob({ type: "image/webp", quality: 0.78 });
    return compact?.size && compact.size < blob.size ? compact : blob;
  } catch (_) {
    return blob;
  } finally {
    try { bitmap?.close(); } catch (_) { /* Older Chromium versions do not expose close(). */ }
  }
}

async function downloadThumbnailCandidate(url, pageUrl, deadline) {
  if (!/^https?:/i.test(url)) return "";
  const validPageUrl = /^https?:/i.test(String(pageUrl || "")) ? pageUrl : undefined;
  const requests = [
    { cache: "force-cache", credentials: "include", referrer: validPageUrl, referrerPolicy: "strict-origin-when-cross-origin" },
    { cache: "force-cache", credentials: "omit", referrer: validPageUrl, referrerPolicy: "strict-origin-when-cross-origin" },
    { cache: "force-cache", credentials: "omit", referrerPolicy: "no-referrer" }
  ];
  for (const request of requests) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return "";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(350, Math.min(2400, remaining)));
    try {
      if (!request.referrer) delete request.referrer;
      const response = await fetch(url, { ...request, signal: controller.signal });
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      if (!response.ok || !contentType.startsWith("image/")) continue;
      const blob = await response.blob();
      if (!blob.size || blob.size > MAX_ORIGINAL_THUMBNAIL_BYTES) continue;
      return await blobToDataUrl(await compactImageBlob(blob));
    } catch (_) { /* Try the next safe request form. */ }
    finally { clearTimeout(timer); }
  }
  return "";
}

async function cacheOriginalThumbnail(details) {
  const candidates = thumbnailCandidates(details).slice(0, MAX_THUMBNAIL_CANDIDATES);
  const deadline = Date.now() + THUMBNAIL_DOWNLOAD_BUDGET_MS;
  for (const candidate of candidates) {
    // A page/popup may already supply the original image as data. Do not
    // discard that working cover and download another candidate instead.
    if (candidate.startsWith("data:image/")) {
      try {
        const match = candidate.match(/^data:([^;]+);base64,(.+)$/i);
        const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
        const blob = await compactImageBlob(new Blob([bytes], { type: match[1] }));
        return { thumbnail: await blobToDataUrl(blob), thumbnailFallback: "" };
      } catch (_) { return { thumbnail: candidate, thumbnailFallback: "" }; }
    }
    const thumbnail = await downloadThumbnailCandidate(candidate, details?.url, deadline);
    if (thumbnail) return { thumbnail, thumbnailFallback: "" };
    if (Date.now() >= deadline) break;
  }
  return { thumbnail: candidates[0] || "", thumbnailFallback: candidates[1] || "" };
}

// YouTube and Vimeo answer 200 for a removed video's page, but their public
// oEmbed endpoints correctly answer 404 for removed/private items.
function oEmbedCheckUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^(?:www\.|m\.)/, "");
    const isYouTube = (host === "youtube.com" && (url.pathname === "/watch" && url.searchParams.has("v")
        || /^\/(?:shorts|live)\/[\w-]{6,}/.test(url.pathname)))
      || (host === "youtu.be" && /^\/[\w-]{6,}/.test(url.pathname));
    if (isYouTube) return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`;
    if ((host === "vimeo.com" || host === "player.vimeo.com") && /\/\d{5,}/.test(url.pathname)) {
      return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.href)}`;
    }
  } catch (_) { /* Not a recognised URL. */ }
  return "";
}

async function checkOriginalVideoLink(value) {
  const url = String(value || "");
  if (!/^https?:/i.test(url)) return { checked: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const oEmbed = oEmbedCheckUrl(url);
    if (oEmbed) {
      try {
        const probe = await fetch(oEmbed, { credentials: "omit", cache: "no-store", signal: controller.signal });
        if (probe.status === 404 || probe.status === 410) return { checked: true, unavailable: true, status: 404 };
        if (probe.ok) return { checked: true, unavailable: false, status: probe.status };
      } catch (_) { /* Fall through to the normal page check. */ }
    }
    let response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    });
    // A few video services intentionally disable HEAD. In that limited case,
    // make one normal request only to read its status, then cancel its body.
    if (response.status === 405 || response.status === 501) {
      response = await fetch(url, { method: "GET", redirect: "follow", credentials: "omit", cache: "no-store", signal: controller.signal });
      response.body?.cancel().catch(() => {});
    }
    // 404/410 are the two standard, unambiguous signals that the original
    // item has been removed. Login walls, privacy pages and HEAD-disabled
    // services intentionally remain "unknown" rather than being mislabelled.
    if (response.status === 404 || response.status === 410) return { checked: true, unavailable: true, status: response.status };
    return { checked: true, unavailable: false, status: response.status };
  } catch (_) {
    return { checked: false };
  } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------------------
// Alternative-source finder: when the original page of a saved video is gone,
// search the web for the same title and rank the matches. No account/API key is
// needed; results come from DuckDuckGo's HTML endpoint, which the extension may
// read through its host permissions.
// ---------------------------------------------------------------------------
const ALT_SEARCH_ENGINE_HOSTS = /(^|\.)(duckduckgo|google|bing|yahoo|yandex|baidu|ecosia|brave|startpage)\.[a-z.]+$/i;
const ALT_VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|rumble\.com|odysee\.com|bilibili\.com|ok\.ru|vk\.com|tiktok\.com|twitch\.tv|facebook\.com|instagram\.com|x\.com|twitter\.com|reddit\.com|archive\.org|streamable\.com|bitchute\.com)$/i;
const ALT_STOP_WORDS = new Set(["the","and","for","with","video","videos","official","full","hd","new","watch","ve","bir","bu","ile","icin","için","de","da","mi","mu"]);

function decodeHtmlText(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, " ").trim();
}

function searchTitleFor(details) {
  let title = String(details?.title || "").replace(/#[\p{L}\p{N}_]+/gu, " ");
  // Drop a trailing "- YouTube" / "| SiteName" style suffix.
  title = title.replace(/\s*[-|–—•·]\s*[^-|–—•·]{2,40}$/u, (suffix) => /youtube|vimeo|dailymotion|tiktok|facebook|twitch|rumble|instagram|reddit/i.test(suffix)
    || suffix.toLowerCase().includes(String(details?.source || "").split(".")[0].toLowerCase()) ? "" : suffix);
  title = title.replace(/\s+/g, " ").trim();
  if (title.length < 4 || /^video page$/i.test(title)) {
    try {
      const slug = new URL(details?.url).pathname.split("/").filter(Boolean).pop() || "";
      title = decodeURIComponent(slug).replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[-_+]+/g, " ").replace(/\b\d{6,}\b/g, " ").trim();
    } catch (_) { /* Keep whatever title exists. */ }
  }
  return title.slice(0, 110).trim();
}

function titleTokens(value) {
  return [...new Set(String(value || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .match(/[\p{L}\p{N}]{2,}/gu) || [])].filter((token) => !ALT_STOP_WORDS.has(token));
}

function comparableUrl(value) {
  try {
    const url = new URL(value);
    const id = url.searchParams.get("v");
    return `${url.hostname.replace(/^(?:www\.|m\.)/, "")}${url.pathname.replace(/\/+$/, "")}${id ? `?v=${id}` : ""}`.toLowerCase();
  } catch (_) { return String(value || "").toLowerCase(); }
}

async function duckDuckGoSearch(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      credentials: "omit", cache: "no-store", signal: controller.signal
    });
    const html = await response.text();
    if (response.status === 202 || /anomaly|unusual traffic|captcha/i.test(html.slice(0, 6000)) && !/result__a/.test(html)) {
      return { blocked: true, results: [] };
    }
    const results = [];
    const anchor = /<a\b([^>]*\bresult__a\b[^>]*)>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = anchor.exec(html)) && results.length < 25) {
      let href = (/href="([^"]*)"/i.exec(match[1]) || [])[1] || "";
      href = decodeHtmlText(href).replace(/^\/\//, "https://");
      try {
        const parsed = new URL(href, "https://duckduckgo.com");
        if (parsed.searchParams.get("uddg")) href = parsed.searchParams.get("uddg");
      } catch (_) { continue; }
      if (!/^https?:\/\//i.test(href)) continue;
      const tail = html.slice(anchor.lastIndex, anchor.lastIndex + 2500);
      const snippet = decodeHtmlText((/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i.exec(tail) || [])[1]);
      results.push({ url: href, title: decodeHtmlText(match[2]), snippet });
    }
    return { blocked: false, results };
  } finally { clearTimeout(timer); }
}

// ---- Thumbnails for alternative-source results ------------------------------
// Known video hosts expose a predictable thumbnail address, so no page needs
// to be downloaded for them. Any other host is read once for its og:image tag.
function altDirectThumbnail(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^(?:www\.|m\.)/, "");
    let id = "";
    if (host === "youtube.com") {
      id = url.searchParams.get("v") || (/^\/(?:shorts|live|embed)\/([\w-]{6,})/.exec(url.pathname) || [])[1] || "";
    } else if (host === "youtu.be") {
      id = (/^\/([\w-]{6,})/.exec(url.pathname) || [])[1] || "";
    }
    if (/^[\w-]{6,}$/.test(id)) return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    if (host === "dailymotion.com") {
      const dm = /^\/video\/([a-z0-9]+)/i.exec(url.pathname);
      if (dm) return `https://www.dailymotion.com/thumbnail/video/${dm[1]}`;
    }
  } catch (_) { /* Not a recognised URL. */ }
  return "";
}

async function fetchAltThumbnail(value) {
  const url = String(value || "");
  if (!/^https?:\/\//i.test(url)) return "";
  const direct = altDirectThumbnail(url);
  if (direct) return direct;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const host = new URL(url).hostname.replace(/^(?:www\.|m\.)/, "");
    if ((host === "vimeo.com" || host === "player.vimeo.com") && /\/\d{5,}/.test(new URL(url).pathname)) {
      const response = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`, { credentials: "omit", signal: controller.signal });
      if (response.ok) {
        const data = await response.json();
        if (/^https?:\/\//i.test(data?.thumbnail_url || "")) return data.thumbnail_url;
      }
    }
    const response = await fetch(url, { credentials: "omit", redirect: "follow", signal: controller.signal });
    if (!response.ok || !response.body) return "";
    // Only the <head> is needed; stop reading as soon as it is complete.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < 200000) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      html += decoder.decode(chunk, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    reader.cancel().catch(() => {});
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
      if (!/(?:property|name)=["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i.test(tag)) continue;
      const content = (/content=["']([^"']+)["']/i.exec(tag) || [])[1];
      if (!content) continue;
      try {
        const resolved = new URL(decodeHtmlText(content), response.url || url).href;
        if (/^https?:\/\//i.test(resolved)) return resolved;
      } catch (_) { /* Try the next tag. */ }
    }
  } catch (_) { /* No thumbnail; the card keeps its placeholder. */ }
  finally { clearTimeout(timer); }
  return "";
}

// ---- Extra search engines -------------------------------------------------
// DuckDuckGo's HTML endpoint often answers with a captcha, so several engines
// are queried. Plain fetches are tried first (fast); engines that need a real
// browser (Google, Google Lens, Yandex) are read from a short-lived background
// tab, which uses the browser's own cookies and rarely gets challenged.
function decodeBingUrl(href) {
  try {
    const parsed = new URL(href, "https://www.bing.com");
    const wrapped = parsed.searchParams.get("u");
    if (/bing\.com$/i.test(parsed.hostname) && wrapped && /^a1/.test(wrapped)) {
      const b64 = wrapped.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      const decoded = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
      if (/^https?:\/\//i.test(decoded)) return decoded;
    }
    return parsed.href;
  } catch (_) { return ""; }
}

async function bingSearch(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en&cc=us`, {
      credentials: "omit", cache: "no-store", signal: controller.signal
    });
    const html = await response.text();
    const results = [];
    for (const block of html.split(/<li[^>]+class="[^"]*\bb_algo\b[^"]*"/i).slice(1)) {
      const link = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
      if (!link) continue;
      const url = decodeBingUrl(decodeHtmlText(link[1]));
      if (!/^https?:\/\//i.test(url)) continue;
      const snippet = decodeHtmlText((/<p[^>]*>([\s\S]*?)<\/p>/i.exec(block) || [])[1]);
      results.push({ url, title: decodeHtmlText(link[2]), snippet });
      if (results.length >= 20) break;
    }
    if (!results.length) return { blocked: /captcha|unusual traffic|verify/i.test(html.slice(0, 8000)), results: [] };
    return { blocked: false, results };
  } finally { clearTimeout(timer); }
}

const altSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitTabComplete(tabId, timeoutMs, notUrl) {
  return new Promise((resolve) => {
    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve();
    }
    function listener(id, info, tab) {
      if (id === tabId && info.status === "complete" && (!notUrl || tab.url !== notUrl)) finish();
    }
    chrome.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === "complete" && (!notUrl || tab.url !== notUrl)) finish();
    }).catch(finish);
  });
}

// Runs inside the search page. Must stay self-contained.
function altPageExtractor(options) {
  const skip = new RegExp(options.skip, "i");
  const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const bodyStart = clean(document.body?.innerText || "").slice(0, 600);
  if (/\/sorry\/|showcaptcha|captcha/i.test(location.href) || /unusual traffic|not a robot|are you a robot|verify you are human/i.test(bodyStart)) {
    return { blocked: true, results: [] };
  }
  // Real cover images only: Google first paints 1x1 placeholder gifs and the
  // result also contains small site favicons, which must not win.
  const imageSource = (img) => {
    const candidates = [img.currentSrc, img.src, img.getAttribute("data-src"), img.getAttribute("data-iurl"), img.getAttribute("data-lazy-src")];
    for (const raw of candidates) {
      if (!raw) continue;
      let value = raw;
      try { if (!/^data:/i.test(raw)) value = new URL(raw, location.href).href; } catch (_) { continue; }
      if (/^data:image\/gif/i.test(value) || (/^data:image\//i.test(value) && (value.length < 1200 || value.length > 250000))) continue;
      if (!/^(https?:\/\/|data:image\/)/i.test(value)) continue;
      if (/favicon|\/s2\/favicons|faviconV2|gstatic\.com\/images\/branding|\/logo/i.test(value)) continue;
      return value;
    }
    return "";
  };
  const bestImage = (root) => {
    let best = "";
    let bestArea = 0;
    for (const img of root.querySelectorAll("img")) {
      const src = imageSource(img);
      if (!src) continue;
      const rect = img.getBoundingClientRect();
      const area = Math.max(img.naturalWidth * img.naturalHeight, rect.width * rect.height, Number(img.getAttribute("width") || 0) * Number(img.getAttribute("height") || 0));
      if (area && area < 1600) continue;
      if (!best || area > bestArea) { best = src; bestArea = area; }
    }
    return best;
  };
  const pickCover = (anchor, box) => {
    let node = anchor;
    for (let depth = 0; node && depth < 5; depth += 1, node = node.parentElement) {
      if (node.querySelectorAll("a[href]").length > 6) break;
      const found = bestImage(node);
      if (found) return found;
      if (node === box && depth >= 2) break;
    }
    return bestImage(box);
  };
  const results = [];
  const seen = new Set();
  for (const anchor of document.querySelectorAll("a[href]")) {
    let href = anchor.getAttribute("href") || "";
    try {
      const parsed = new URL(href, location.href);
      href = /(^|\.)google\.[a-z.]+$/i.test(parsed.hostname) && parsed.pathname === "/url"
        ? (parsed.searchParams.get("q") || parsed.searchParams.get("url") || "") : parsed.href;
      if (!/^https?:\/\//i.test(href)) continue;
      const host = new URL(href).hostname.replace(/^www\./, "");
      if (skip.test(host) || seen.has(href)) continue;
      const heading = anchor.querySelector("h3, [role='heading']");
      if (options.needHeading && !heading) continue;
      let title = clean(heading?.innerText || anchor.getAttribute("aria-label") || anchor.getAttribute("title") || "");
      if (!title) {
        const lines = String(anchor.innerText || "").split("\n").map(clean).filter((line) => line.length >= 4);
        title = lines.sort((a, b) => b.length - a.length)[0] || "";
      }
      if (title.length < 4 || /^https?:\/\//i.test(title)) continue;
      const box = anchor.closest("[data-hveid], .g, .MjjYud, li, [role='listitem']") || anchor;
      const thumbnail = pickCover(anchor, box);
      const snippet = clean(box.innerText || "").replace(title, "").slice(0, 200);
      seen.add(href);
      results.push({ url: href, title: title.slice(0, 200), snippet: options.needHeading ? snippet : "", thumbnail });
      if (results.length >= 30) break;
    } catch (_) { /* Skip links that cannot be parsed. */ }
  }
  return { blocked: false, results };
}

// Fills a file input with the saved cover and posts it to Google Lens.
function altUploadCover(dataUrl) {
  const parts = String(dataUrl).split(",");
  const mime = (/data:([^;]+)/.exec(parts[0]) || [])[1] || "image/jpeg";
  const bytes = Uint8Array.from(atob(parts[1] || ""), (c) => c.charCodeAt(0));
  const form = document.createElement("form");
  form.method = "POST";
  form.enctype = "multipart/form-data";
  form.action = "https://www.google.com/searchbyimage/upload";
  const input = document.createElement("input");
  input.type = "file";
  input.name = "encoded_image";
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], "cover.jpg", { type: mime }));
  input.files = transfer.files;
  form.appendChild(input);
  (document.body || document.documentElement).appendChild(form);
  form.submit();
}

async function scrapeInTab(url, { skip, needHeading = false, uploadDataUrl = "", timeoutMs = 16000 } = {}) {
  let tab;
  try {
    tab = await chrome.tabs.create({ url, active: false });
    await waitTabComplete(tab.id, 12000);
    if (uploadDataUrl) {
      const before = (await chrome.tabs.get(tab.id)).url;
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: altUploadCover, args: [uploadDataUrl] });
      await altSleep(500);
      await waitTabComplete(tab.id, 14000, before);
    }
    const deadline = Date.now() + timeoutMs;
    let best = [];
    let last = -1;
    let stable = 0;
    while (Date.now() < deadline) {
      const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: altPageExtractor, args: [{ skip, needHeading }] });
      const page = injection?.result || {};
      if (page.blocked) return { blocked: true, results: [] };
      const list = page.results || [];
      if (list.length >= best.length) best = list;
      stable = list.length === last ? stable + 1 : 0;
      last = list.length;
      if ((list.length >= 6 && stable >= 1) || (list.length > 0 && stable >= 3)) break;
      await altSleep(1200);
    }
    return { blocked: false, results: best };
  } catch (_) {
    return { blocked: false, failed: true, results: [] };
  } finally {
    if (tab?.id != null) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

function altScore(item, wanted, via) {
  const haystack = new Set(titleTokens(`${item.title} ${item.snippet || ""}`));
  const titleSet = new Set(titleTokens(item.title));
  const overlap = wanted.length ? wanted.filter((token) => haystack.has(token)).length / wanted.length : 0;
  const titleOverlap = wanted.length ? wanted.filter((token) => titleSet.has(token)).length / wanted.length : 0;
  const hostBonus = ALT_VIDEO_HOSTS.test(item.host) ? 0.15 : 0;
  const pathBonus = /\/(?:watch|video|videos|clip|reel|shorts|embed|v)\b/i.test(item.url) ? 0.05 : 0;
  // A visual match is already evidence on its own; title overlap only refines it.
  const base = via === "image" ? 0.35 + overlap * 0.25 + titleOverlap * 0.15 : overlap * 0.6 + titleOverlap * 0.4;
  return Math.round((base + hostBonus + pathBonus) * 100) / 100;
}

function collectAltResults(batches, details, via) {
  const wanted = titleTokens(searchTitleFor(details));
  const original = comparableUrl(details?.url);
  const seen = new Set();
  const out = [];
  for (const list of batches) {
    for (const item of list) {
      const key = comparableUrl(item.url);
      if (key === original || seen.has(key)) continue;
      let host = "";
      try { host = new URL(item.url).hostname.replace(/^www\./, ""); } catch (_) { continue; }
      if (ALT_SEARCH_ENGINE_HOSTS.test(host)) continue;
      seen.add(key);
      const entry = { ...item, host, via, thumbnail: item.thumbnail || altDirectThumbnail(item.url) };
      entry.score = altScore(entry, wanted, via);
      out.push(entry);
    }
  }
  out.sort((a, b) => b.score - a.score);
  if (via === "image") return out.slice(0, 25);
  const strong = out.filter((item) => item.score >= 0.4);
  return (strong.length >= 3 ? strong : out.filter((item) => item.score >= 0.2)).slice(0, 20);
}

const ALT_GOOGLE_SKIP = "(^|\\.)(google|gstatic|googleusercontent|googleapis|ggpht)\\.[a-z.]+$";

async function findAlternativeSources(details) {
  const base = searchTitleFor(details);
  const mode = details?.mode === "image" ? "image" : "title";
  const failures = [];

  if (mode === "title") {
    if (!base) return { results: [], query: "", mode, error: "This card has no usable title to search for." };
    const quoted = base.split(/\s+/).length >= 3 ? `"${base}"` : "";
    const jobs = [
      { name: "DuckDuckGo", run: () => duckDuckGoSearch(quoted || `${base} video`) },
      { name: "Bing", run: () => bingSearch(`${base} video`) },
      { name: "Google", run: () => scrapeInTab(`https://www.google.com/search?hl=en&tbm=vid&q=${encodeURIComponent(base)}`, { skip: ALT_GOOGLE_SKIP, needHeading: true }) },
      { name: "Google web", run: () => scrapeInTab(`https://www.google.com/search?hl=en&q=${encodeURIComponent(quoted || base)}`, { skip: ALT_GOOGLE_SKIP, needHeading: true }) }
    ];
    const settled = await Promise.allSettled(jobs.map((job) => job.run()));
    const batches = [];
    settled.forEach((item, index) => {
      const value = item.status === "fulfilled" ? item.value : null;
      if (value && !value.blocked && !value.failed && value.results.length) batches.push(value.results);
      else failures.push(value?.blocked ? `${jobs[index].name}: verification required` : `${jobs[index].name}: no response`);
    });
    return { results: collectAltResults(batches, details, "title"), query: base, mode, failures };
  }

  const imageUrl = /^https?:\/\//i.test(details?.imageUrl || "") ? details.imageUrl : "";
  const imageData = /^data:image\//i.test(details?.imageData || "") ? details.imageData : "";
  if (!imageUrl && !imageData) return { results: [], query: base, mode, error: "This card has no cover image that can be searched." };
  const jobs = [];
  if (imageData) {
    jobs.push({ name: "Google Lens", run: () => scrapeInTab("https://www.google.com/robots.txt", { skip: ALT_GOOGLE_SKIP, uploadDataUrl: imageData, timeoutMs: 20000 }) });
  } else {
    jobs.push({ name: "Google Lens", run: () => scrapeInTab(`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imageUrl)}&hl=en`, { skip: ALT_GOOGLE_SKIP, timeoutMs: 20000 }) });
  }
  if (imageUrl) {
    jobs.push({ name: "Yandex", run: () => scrapeInTab(`https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(imageUrl)}`, { skip: "(^|\\.)(yandex|ya)\\.[a-z.]+$", timeoutMs: 18000 }) });
  }
  const settled = await Promise.allSettled(jobs.map((job) => job.run()));
  const batches = [];
  settled.forEach((item, index) => {
    const value = item.status === "fulfilled" ? item.value : null;
    if (value && !value.blocked && !value.failed && value.results.length) batches.push(value.results);
    else failures.push(value?.blocked ? `${jobs[index].name}: verification required` : `${jobs[index].name}: no response`);
  });
  return { results: collectAltResults(batches, details, "image"), query: base, mode, failures };
}

async function cloudRequest(path, { method = "GET", body, accessToken, prefer, timeoutMs } = {}) {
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
    const text = await response.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (_) { data = text; } }
    if (!response.ok) {
      const error = new Error(data?.message || data?.error_description || `Cloud request failed (${response.status}).`);
      error.status = response.status;
      error.code = data?.code;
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

function clearSession() {
  sessionStorageArea.remove("tissueboxCloudSession");
  chrome.storage.local.remove("tissueboxPersistentCloudSession");
}

chrome.runtime.onInstalled.addListener(() => {
  sessionStorageArea.remove("tissueboxCloudSession");
  refreshActionIcons();
});
chrome.runtime.onStartup.addListener(() => {
  clearSession();
  refreshActionIcons();
});

// Popup kısayolu manifestteki _execute_action komutu ile Opera tarafından açılır.
// Actions that fetch addresses or change the toolbar are for TissueBOX's own pages only
// (popup, library tab, messages tab). The floating button's content script, which runs
// inside ordinary web pages, only needs the four messages it sends itself.
const OWN_PAGE_ONLY_MESSAGES = new Set([
  "tissuebox-thumbnail-fallback", "tissuebox-image-data", "tissuebox-social-badge",
  "tissuebox-find-alternatives", "tissuebox-alt-thumbnail", "tissuebox-check-video-link"
]);
const isOwnExtensionPage = (sender) => sender?.id === chrome.runtime.id
  && String(sender.url || "").startsWith(chrome.runtime.getURL(""));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (OWN_PAGE_ONLY_MESSAGES.has(message?.type) && !isOwnExtensionPage(sender)) return false;
  if (sender.tab) setActionIconForTab(sender.tab);
  if (message?.type === "tissuebox-open-popup") {
    if (!chrome.action?.openPopup) {
      sendResponse({ error: "This browser version cannot open the extension panel programmatically." });
      return;
    }
    const options = Number.isInteger(sender.tab?.windowId) ? { windowId: sender.tab.windowId } : undefined;
    chrome.action.openPopup(options).then(() => sendResponse({ opened: true }))
      .catch((error) => sendResponse({ error: error?.message || "The extension panel could not be opened." }));
    return true;
  }
  if (message?.type === "tissuebox-local-wake") {
    // Keep the MV3 message event alive until this sync pass finishes. Without
    // this, Chromium may suspend the worker as soon as the popup closes (or
    // the floating button reports success) and a fresh card can remain local
    // until a later alarm.
    wakeLocalSync()
      .then(() => sendResponse({ synced: true }))
      .catch((error) => sendResponse({ synced: false, error: error?.message || "Sync paused." }));
    return true;
  }
  if (sender.id === chrome.runtime.id && String(sender.url || "").startsWith(chrome.runtime.getURL("")) && message?.type === "tissuebox-local-save-video") {
    saveLocalVideo(message.details, message.tabId).then(sendResponse).catch(error => sendResponse({ error: error.message }));
    return true;
  }
  if (message?.type === "tissuebox-floating-button-state") {
    chrome.storage.local.get({ tissueboxSecuritySettings: { floatingButtonEnabled: true, incognitoOnly: true } }, (data) => {
      const incognito = Boolean(sender.tab?.incognito);
      const settings = data.tissueboxSecuritySettings;
      const incognitoOnly = settings.incognitoOnly !== false;
      const allowed = !incognitoOnly || incognito;
      sendResponse({ incognito, allowed, enabled: allowed && settings.floatingButtonEnabled !== false });
    });
    return true;
  }
  if (message?.type === "tissuebox-floating-add") {
    chrome.storage.local.get({ tissueboxSecuritySettings: { incognitoOnly: true } }, (data) => {
      const incognito = Boolean(sender.tab?.incognito);
      if (data.tissueboxSecuritySettings.incognitoOnly !== false && !incognito) {
        sendResponse({ error: "This button only works in Incognito windows." });
        return;
      }
      enrichFloatingDetails(message.details, sender.tab?.id)
        .then((details) => saveLocalVideo(details, sender.tab?.id))
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error.message || "Video could not be saved." }));
    });
    return true;
  }
  if (message?.type === "tissuebox-thumbnail-fallback") {
    cacheOriginalThumbnail(message.details)
      .then(sendResponse)
      .catch(() => sendResponse({ thumbnail: "", thumbnailFallback: "" }));
    return true;
  }
  if (message?.type === "tissuebox-image-data") {
    // Downloads a cover exactly like saving a video does (page referrer hint, cookies
    // or none, no-referrer), so hotlink-protected covers work for chat previews too.
    const imageUrl = cleanThumbnail(message.url);
    const job = !imageUrl ? Promise.resolve("")
      : imageUrl.startsWith("data:") ? Promise.resolve(imageUrl)
      : downloadThumbnailCandidate(imageUrl, message.pageUrl, Date.now() + 9000);
    job.then((data) => sendResponse({ data: data || "" })).catch(() => sendResponse({ data: "" }));
    return true;
  }
  if (message?.type === "tissuebox-social-badge") {
    setSocialBadge(message.count);
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "tissuebox-find-alternatives") {
    findAlternativeSources(message.details)
      .then(sendResponse)
      .catch((error) => sendResponse({ results: [], error: error?.message || "The search failed." }));
    return true;
  }
  if (message?.type === "tissuebox-alt-thumbnail") {
    fetchAltThumbnail(message.url)
      .then((thumbnail) => sendResponse({ thumbnail }))
      .catch(() => sendResponse({ thumbnail: "" }));
    return true;
  }
  if (message?.type === "tissuebox-check-video-link") {
    checkOriginalVideoLink(message.url).then(sendResponse).catch(() => sendResponse({ checked: false }));
    return true;
  }
  if (message?.type !== "tissuebox-popup-closed") return;
  chrome.storage.local.get({ tissueboxSecuritySettings: { lockEveryOpen: false } }, (data) => {
    if (data.tissueboxSecuritySettings.lockEveryOpen) {
      sessionStorageArea.remove("tissueboxCloudSession");
      chrome.storage.local.remove("tissueboxPersistentCloudSession");
    }
  });
});

