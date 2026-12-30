// Background-only coordinator. Pending writes and preview jobs survive popup
// closure / worker suspension. The server applies each operation ID once.
(() => {
  "use strict";
  const local = globalThis.TissueBOXLocal;
  const running = new Map();
  const rerunRequested = new Set();
  const photoRunning = new Set();
  let scope = "private";
  let request, capture, getSession;
  const missingSetup = error => error?.code === "PGRST202" || error?.code === "PGRST205" || /tissuebox_(regular_)?(pull_changes|apply_operation|thumbnail_batch).*schema cache/i.test(error?.message || "");
  const names = () => scope === "regular" ? {
    videos: "tissuebox_regular_videos",
    folders: "tissuebox_regular_folders",
    links: "tissuebox_regular_folder_videos",
    pull: "tissuebox_regular_pull_changes",
    apply: "tissuebox_regular_apply_operation",
    thumbnails: "tissuebox_regular_thumbnail_batch"
  } : {
    videos: "tissuebox_videos",
    folders: "tissuebox_folders",
    links: "tissuebox_folder_videos",
    pull: "tissuebox_pull_changes",
    apply: "tissuebox_apply_operation",
    thumbnails: "tissuebox_thumbnail_batch"
  };
  const runKey = userId => `${scope}:${userId}`;
  function configure(options) {
    ({ request, capture, getSession } = options);
    scope = local.normalizeScope(options.scope);
  }
  async function fetchPages(path, session) {
    const rows = [];
    for (let offset = 0; offset < 10000; offset += 500) {
      const page = await request(`${path}&limit=500&offset=${offset}`, { accessToken: session.accessToken });
      if (!Array.isArray(page)) throw new Error("The cloud returned an incomplete library baseline.");
      rows.push(...page);
      if (page.length < 500) return rows;
    }
    throw new Error("The library baseline is larger than the supported safety limit.");
  }
  async function bootstrap(session) {
    // A fresh browser may have no local snapshot even though the account has
    // years of existing rows. Read one lightweight baseline directly from the
    // normalized tables, then let the ordered change stream bring it current.
    // Thumbnail bytes are intentionally excluded and downloaded separately.
    const table = names();
    const [videos, folders, links] = await Promise.all([
      fetchPages(`/rest/v1/${table.videos}?select=id,title,url,canonical_url,source,duration_seconds,quality_label,added_at,deleted_at,availability&order=added_at.asc`, session),
      fetchPages(`/rest/v1/${table.folders}?select=id,name,created_at&order=created_at.asc`, session),
      fetchPages(`/rest/v1/${table.links}?select=folder_id,video_id`, session)
    ]);
    const base = local.emptyBase();
    base.bootstrapped = true;
    local.apply(base, videos.map(row => ({
      type: "video.put",
      id: row.id,
      value: {
        id: row.id,
        title: row.title,
        url: row.url,
        canonicalUrl: row.canonical_url || row.url,
        source: row.source,
        durationSeconds: row.duration_seconds,
        qualityLabel: row.quality_label,
        addedAt: row.added_at,
        deletedAt: row.deleted_at,
        availability: row.availability,
        hasRemoteCover: true,
        coverStamp: "bootstrap"
      }
    })));
    local.apply(base, folders.map(row => ({
      type: "folder.put",
      id: row.id,
      value: { id: row.id, name: row.name, createdAt: row.created_at }
    })));
    local.apply(base, links.map(row => ({
      type: "link.put",
      value: { folderId: row.folder_id, videoId: row.video_id }
    })));
    return base;
  }
  async function pull(userId, session) {
    let base = await local.readBase(userId, null, scope);
    // Old 12.5 snapshots did not have this marker. Rebuilding that baseline
    // once also repairs accounts whose original rows were never seeded into
    // the change feed; pending local writes were uploaded just before this.
    if (base.bootstrapped !== true) {
      const cloudBase = await bootstrap(session);
      cloudBase.cursor = Number(base.cursor) || 0;
      base = cloudBase;
    }
    for (let pages = 0; pages < 50; pages++) {
      const result = await request(`/rest/v1/rpc/${names().pull}`, {
        method: "POST", accessToken: session.accessToken,
        body: { after_sequence: base.cursor, page_size: 200 }
      });
      if (!result || !Array.isArray(result.changes)) throw new Error("The cloud returned an incomplete sync response.");
      const next = structuredClone(base);
      for (const change of result.changes) {
        local.apply(next, [change.action]);
        if (change.action.type === "video.delete") {
          await local.remove([local.userPrefix(userId, scope) + "cover:" + change.action.id, local.userPrefix(userId, scope) + "cover-info:" + change.action.id]);
        }
      }
      next.cursor = Number(result.cursor);
      if (!Number.isSafeInteger(next.cursor) || next.cursor < base.cursor) throw new Error("The sync cursor is invalid.");
      next.initialized = !result.hasMore;
      if (result.changes.length || !base.initialized) await local.checkpoint(userId, next, scope);
      base = next;
      await local.retireAcknowledged(userId, scope);
      if (!result.hasMore) return;
    }
    // A very large first import continues on the next scheduled run.
  }
  async function upload(userId, session) {
    const operations = await local.pending(userId, null, scope);
    for (const op of operations) {
      const receipt = await local.get(local.userPrefix(userId, scope) + "ack:" + op.id);
      if (receipt) continue;
      const actions = structuredClone(op.actions);
      for (const action of actions) {
        if (action.type === "video.put" && action.value.hasLocalCover) {
          const image = await local.cover(userId, action.value.id, scope);
          action.value.thumbnail = image?.thumbnail || "";
          action.value.thumbnailFallback = image?.thumbnailFallback || "";
        }
        if (action.type === "video.cover") {
          const image = await local.cover(userId, action.id, scope);
          action.value = { thumbnail: image?.thumbnail || "", thumbnailFallback: image?.thumbnailFallback || "" };
        }
      }
      const result = await request(`/rest/v1/rpc/${names().apply}`, {
        method: "POST", accessToken: session.accessToken,
        body: { operation_id: op.id, actions }
      });
      if (!Number.isSafeInteger(Number(result?.cursor))) throw new Error("The cloud did not confirm this operation.");
      await local.acknowledge(userId, op, Number(result.cursor), scope);
    }
  }
  async function photos(userId, session) {
    const taskKey = runKey(userId);
    if (photoRunning.has(taskKey)) return;
    photoRunning.add(taskKey);
    let more = false;
    let progress = false;
    try {
      const started = Date.now();
      const jobs = await local.jobs(userId, scope);
      for (const job of jobs.slice(0, 6)) {
        if (Date.now() - started > 20000) { more = true; break; }
        const view = await local.read(userId, scope);
        if (![...view.favorites, ...view.trash].some(v => v.id === job.id)) {
          await local.remove([job.storageKey]); continue;
        }
        const image = await capture(job.details, job.tabId);
        if (!/^data:image\//.test(image?.thumbnail || "")) { more = true; continue; }
        await local.saveCover(userId, job.id, image, scope);
        await local.set({ [local.userPrefix(userId, scope) + "cover-info:" + job.id]: { ready: true, stamp: "local" } });
        await local.enqueue(userId, [{ type: "video.cover", id: job.id }], { scope });
        await local.remove([job.storageKey]);
        progress = true;
      }
      if (jobs.length > 6) more = true;
      const base = await local.readBase(userId, null, scope);
      const videos = Object.values(base.videos)
        .filter(v => v.hasRemoteCover)
        .sort((left, right) => {
          const newest = Date.parse(right.addedAt || right.added_at || 0) || 0;
          const oldest = Date.parse(left.addedAt || left.added_at || 0) || 0;
          return newest - oldest;
        });
      const infoNames = videos.map(v => local.userPrefix(userId, scope) + "cover-info:" + v.id);
      const info = {};
      for (let offset = 0; offset < infoNames.length; offset += 200) {
        const chunk = infoNames.slice(offset, offset + 200);
        Object.assign(info, await new Promise((resolve, reject) => chrome.storage.local.get(chunk, result => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result))));
      }
      const missing = videos.filter(v => info[local.userPrefix(userId, scope) + "cover-info:" + v.id]?.stamp !== v.coverStamp);
      const expectedCoverStamps = new Map(missing.map(video => [String(video.id), video.coverStamp]));
      const totalPreviews = videos.length;
      let completedPreviews = totalPreviews - missing.length;
      more ||= missing.length > 0;
      // Only small thumbnail batches, separate from all metadata requests.
      for (let offset = 0; offset < Math.min(missing.length, 24) && Date.now() - started < 20000; offset += 4) {
        const rows = await request(`/rest/v1/rpc/${names().thumbnails}`, {
          method: "POST", accessToken: session.accessToken,
          body: { video_ids: missing.slice(offset, offset + 4).map(v => v.id) }
        });
        for (const row of rows || []) {
          let image = { thumbnail: row.thumbnail || "", thumbnailFallback: row.thumbnail_fallback || "" };
          if (!/^data:image\//.test(image.thumbnail)) image = await capture({ ...image, url: row.url });
          if (!/^data:image\//.test(image?.thumbnail || "")) continue;
          await local.saveCover(userId, row.id, image, scope);
          await local.set({ [local.userPrefix(userId, scope) + "cover-info:" + row.id]: {
            ready: true,
            stamp: expectedCoverStamps.get(String(row.id)) || row.stamp
          } });
          completedPreviews += 1;
          progress = true;
        }
        await local.status(userId, {
          state: "previews",
          message: `Saved and encrypted · Downloading previews… ${completedPreviews}/${totalPreviews}`,
          current: completedPreviews,
          total: totalPreviews
        }, scope);
      }
      if (more && totalPreviews) await local.status(userId, {
        state: "previews",
        message: `Saved and encrypted · Downloading previews… ${completedPreviews}/${totalPreviews}`,
        current: completedPreviews,
        total: totalPreviews
      }, scope);
    } catch (_) { /* Images never discard or block a durable library operation. */ }
    finally {
      photoRunning.delete(taskKey);
      if (progress) setTimeout(() => kick(userId), more ? 750 : 50);
    }
  }
  async function sync(userId) {
    try {
      const session = await getSession(userId);
      if (!session) return;
      await local.status(userId, { state: "syncing", message: "Syncing in the background…" }, scope);
      await upload(userId, session);
      await pull(userId, session);
      const view = await local.read(userId, scope);
      await local.status(userId, { state: view.pending ? "pending" : "synced", message: view.pending ? "Saved on this device · sync pending" : "Saved on this device · cloud up to date" }, scope);
      photos(userId, session).catch(() => {});
    } catch (error) {
      const setup = missingSetup(error);
      await local.status(userId, {
        state: setup ? "setup" : "offline",
        message: setup ? (scope === "regular"
          ? "Saved on this device. Run SUPABASE_SPLIT_LIBRARIES_SETUP.sql to enable regular-library cloud sync."
          : "Saved on this device. Run SUPABASE_LOCAL_FIRST_SETUP.sql to enable cloud sync.")
          : "Saved on this device · offline or sync paused. Will retry automatically."
      }, scope).catch(() => {});
    }
  }
  function kick(userId) {
    if (!userId) return Promise.resolve();
    const taskKey = runKey(userId);
    if (running.has(taskKey)) {
      // A save can arrive after the current pass has already uploaded its
      // outbox. Remember it and run one more pass immediately instead of
      // leaving the new card for the one-minute safety alarm.
      rerunRequested.add(taskKey);
      return running.get(taskKey);
    }
    const task = (async () => {
      do {
        rerunRequested.delete(taskKey);
        await sync(userId);
      } while (rerunRequested.has(taskKey));
    })().finally(() => {
      rerunRequested.delete(taskKey);
      running.delete(taskKey);
    });
    running.set(taskKey, task);
    return task;
  }
  globalThis.TissueBOXSync = { configure, kick, pull, upload };
})();
