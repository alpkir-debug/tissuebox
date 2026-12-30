/* Persistent local-first storage. Password-derived keys wrap a random AES key;
 * titles, links, images, snapshots and pending operations are encrypted at rest.
 * Raw keys live only in chrome.storage.session, never in storage.local.
 * Each pending operation has its own immutable key, so closing the popup and
 * simultaneous normal/Incognito writers cannot overwrite each other's edits.
 */
(() => {
  "use strict";
  const PREFIX = "tbLocal3:";
  const ITERATIONS = 600000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const cachedKeys = new Map();
  const normalizeScope = scope => scope === "regular" ? "regular" : "private";
  const cacheId = (userId, scope) => `${normalizeScope(scope)}:${userId}`;
  const bytes64 = bytes => {
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  };
  const un64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  // Keep the existing private prefix byte-for-byte compatible. Regular-window
  // data gets a disjoint prefix so neither scope can enumerate the other by
  // accident, even though chrome.storage.local itself is shared.
  const userPrefix = (id, scope = "private") => normalizeScope(scope) === "regular"
    ? `${PREFIX}regular:${id}:`
    : `${PREFIX}${id}:`;
  const identityName = scope => normalizeScope(scope) === "regular"
    ? PREFIX + "identity:regular"
    : PREFIX + "identity";
  const uuid = () => crypto.randomUUID();
  const call = (area, method, argument) => new Promise((resolve, reject) => {
    if (!area) return reject(new Error("Update your browser to use encrypted local storage."));
    area[method](argument, result => chrome.runtime.lastError
      ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result));
  });
  const get = async key => (await call(chrome.storage.local, "get", key))[key];
  const set = values => call(chrome.storage.local, "set", values);
  const remove = keys => keys.length ? call(chrome.storage.local, "remove", keys) : Promise.resolve();
  async function keys() {
    if (chrome.storage.local.getKeys) return new Promise((resolve, reject) => chrome.storage.local.getKeys(result => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result)));
    // Compatibility fallback for older Opera builds; current Chromium returns
    // keys only and never loads all encrypted image bytes just to list records.
    return Object.keys(await call(chrome.storage.local, "get", null));
  }
  async function passwordKey(password, salt) {
    const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: un64(salt), iterations: ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(key, value, aad) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(aad) }, key, encoder.encode(JSON.stringify(value)));
    return { version: 1, iv: bytes64(iv), data: bytes64(new Uint8Array(data)) };
  }
  async function unseal(key, value, aad) {
    if (!value || value.version !== 1) throw new Error("The local archive format is not supported.");
    const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(value.iv), additionalData: encoder.encode(aad) }, key, un64(value.data));
    return JSON.parse(decoder.decode(data));
  }
  async function emailKey(email) {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(email.trim().toLowerCase()));
    return PREFIX + "account:" + bytes64(new Uint8Array(digest));
  }
  async function keyFor(userId, scope = "private") {
    scope = normalizeScope(scope);
    const name = userPrefix(userId, scope) + "key";
    const stored = (await call(chrome.storage.session, "get", name))[name];
    const cacheName = cacheId(userId, scope);
    if (!stored) { cachedKeys.delete(cacheName); throw new Error("Unlock your local library with your TissueBOX password."); }
    const cached = cachedKeys.get(cacheName);
    if (cached?.raw === stored) return cached.key;
    const key = await crypto.subtle.importKey("raw", un64(stored), "AES-GCM", false, ["encrypt", "decrypt"]);
    cachedKeys.set(cacheName, { raw: stored, key });
    return key;
  }
  async function wrap(userId, raw, password, scope = "private") {
    const salt = bytes64(crypto.getRandomValues(new Uint8Array(16)));
    return { salt, iterations: ITERATIONS, wrapped: await seal(await passwordKey(password, salt), raw, userPrefix(userId, scope) + "master") };
  }
  async function unlock(userId, email, password, { create = false, scope = "private" } = {}) {
    scope = normalizeScope(scope);
    const lockName = userPrefix(userId, scope) + "lock";
    const lock = await get(lockName);
    let raw;
    if (lock) {
      try { raw = await unseal(await passwordKey(password, lock.salt), lock.wrapped, userPrefix(userId, scope) + "master"); }
      catch (_) {
        const error = new Error("This device's archive is locked with its previous password. Enter that password to keep your offline changes.");
        error.code = "LOCAL_PASSWORD";
        throw error;
      }
    } else {
      if (!create) throw new Error("Sign in online once to set up this device's offline library.");
      raw = bytes64(crypto.getRandomValues(new Uint8Array(32)));
      const wrapper = await wrap(userId, raw, password, scope);
      // A second window may have completed first. Reuse that key rather than
      // silently replacing the key for an existing encrypted archive.
      if (await get(lockName)) return unlock(userId, email, password, { create, scope });
      await set({ [lockName]: wrapper, [await emailKey(email)]: { userId, email } });
    }
    await call(chrome.storage.session, "set", {
      [userPrefix(userId, scope) + "key"]: raw,
      [identityName(scope)]: { userId, email, scope }
    });
    cachedKeys.delete(cacheId(userId, scope));
    return { userId, email, scope };
  }
  async function unlockOffline(email, password, { scope = "private" } = {}) {
    const identity = await get(await emailKey(email));
    if (!identity) throw new Error("Connect to the internet to sign in on this device for the first time.");
    return unlock(identity.userId, identity.email, password, { scope });
  }
  async function identity(scope = "private") {
    scope = normalizeScope(scope);
    const name = identityName(scope);
    const value = (await call(chrome.storage.session, "get", name))[name];
    if (!value) return null;
    try { await keyFor(value.userId, scope); return { ...value, scope }; } catch (_) { return null; }
  }
  async function rewrap(userId, password, scope = "private") {
    scope = normalizeScope(scope);
    const name = userPrefix(userId, scope) + "key";
    const raw = (await call(chrome.storage.session, "get", name))[name];
    if (!raw) throw new Error("Unlock this device before changing its password.");
    const wrapper = await wrap(userId, raw, password, scope);
    await set({ [userPrefix(userId, scope) + "lock"]: wrapper });
  }
  // Called only after a successful online sign-in/password update. Preserve
  // every record and outbox operation; change only password-wrapped keys.
  async function rewrapUnlocked(userId, password) {
    const updates = {}, updated = [], locked = [];
    for (const scope of ["regular", "private"]) {
      const prefix = userPrefix(userId, scope);
      if (!await get(prefix + "lock")) continue;
      const raw = (await call(chrome.storage.session, "get", prefix + "key"))[prefix + "key"];
      if (!raw) { locked.push(scope); continue; }
      updates[prefix + "lock"] = await wrap(userId, raw, password, scope);
      updated.push(scope);
    }
    if (updated.length) await set(updates);
    return { updated, locked };
  }
  async function lock(userId, scope = "private") {
    scope = normalizeScope(scope);
    cachedKeys.delete(cacheId(userId, scope));
    await call(chrome.storage.session, "remove", [userPrefix(userId, scope) + "key", identityName(scope)]);
  }
  async function readEncrypted(userId, name, scope = "private") {
    const value = await get(name);
    return value ? unseal(await keyFor(userId, scope), value, name) : null;
  }
  async function writeEncrypted(userId, name, value, scope = "private") {
    await set({ [name]: await seal(await keyFor(userId, scope), value, name) });
  }
  const emptyBase = () => ({ cursor: 0, initialized: false, bootstrapped: false, videos: {}, folders: {}, memberships: {} });
  function apply(base, actions) {
    for (const action of actions) {
      const value = action.value || {};
      const id = String(action.id || value.id || "");
      if (action.type === "video.put") base.videos[id] = { ...value, id };
      else if (action.type === "video.patch" && base.videos[id]) Object.assign(base.videos[id], value);
      else if (action.type === "video.delete") {
        delete base.videos[id];
        for (const [key, link] of Object.entries(base.memberships)) if (link.videoId === id) delete base.memberships[key];
      } else if (action.type === "folder.put") base.folders[id] = { ...value, id };
      else if (action.type === "folder.delete") {
        delete base.folders[id];
        for (const [key, link] of Object.entries(base.memberships)) if (link.folderId === id) delete base.memberships[key];
      } else if (action.type === "link.put") base.memberships[JSON.stringify([value.folderId, value.videoId])] = value;
      else if (action.type === "link.delete") delete base.memberships[JSON.stringify([value.folderId, value.videoId])];
      else if (action.type === "library.clear") { base.videos = {}; base.folders = {}; base.memberships = {}; }
      // Poster data is held separately from the lightweight metadata snapshot.
    }
    return base;
  }
  async function readBase(userId, knownKeys = null, scope = "private") {
    const prefix = userPrefix(userId, scope) + "snapshot:";
    const snapshots = (knownKeys || await keys()).filter(k => k.startsWith(prefix)).sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
    return snapshots.length ? readEncrypted(userId, snapshots[0], scope) : emptyBase();
  }
  async function pending(userId, knownKeys = null, scope = "private") {
    const prefix = userPrefix(userId, scope) + "op:";
    const names = (knownKeys || await keys()).filter(k => k.startsWith(prefix)).sort();
    const result = [];
    for (let offset = 0; offset < names.length; offset += 30) {
      const values = await call(chrome.storage.local, "get", names.slice(offset, offset + 30));
      const key = await keyFor(userId, scope);
      for (const name of names.slice(offset, offset + 30)) if (values[name]) result.push({ ...(await unseal(key, values[name], name)), storageKey: name });
    }
    return result;
  }
  function present(base, count = 0) {
    const favorites = [], trash = [];
    for (const value of Object.values(base.videos)) (value.deletedAt ? trash : favorites).push(value);
    favorites.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));
    trash.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));
    const folders = Object.values(base.folders).map(folder => ({ ...folder, favoriteIds: [] }));
    const folderMap = new Map(folders.map(f => [f.id, f]));
    for (const link of Object.values(base.memberships)) if (base.videos[link.videoId]) folderMap.get(link.folderId)?.favoriteIds.push(link.videoId);
    return { favorites, trash, folders, pending: count, initialized: base.initialized, cursor: base.cursor };
  }
  async function read(userId, scope = "private") {
    const names = await keys();
    const [base, operations] = await Promise.all([readBase(userId, names, scope), pending(userId, names, scope)]);
    const acknowledgments = await call(chrome.storage.local, "get", operations.map(op => userPrefix(userId, scope) + "ack:" + op.id));
    const waiting = operations.filter(op => !(acknowledgments[userPrefix(userId, scope) + "ack:" + op.id]?.cursor <= base.cursor));
    for (const op of waiting) apply(base, op.actions);
    return present(base, waiting.length);
  }
  async function enqueue(userId, actions, { poster = null, scope = "private" } = {}) {
    scope = normalizeScope(scope);
    if (!actions.length) return null;
    const id = uuid();
    const operation = { id, createdAt: Date.now(), actions };
    const name = userPrefix(userId, scope) + "op:" + String(operation.createdAt).padStart(16, "0") + ":" + id;
    const values = {};
    const key = await keyFor(userId, scope);
    if (poster) {
      const jobName = userPrefix(userId, scope) + "poster:" + poster.id;
      values[jobName] = await seal(key, poster, jobName);
    }
    for (const action of actions) {
      if (action.type !== "video.put") continue;
      const value = action.value;
      if (/^data:image\//.test(value.thumbnail || "")) {
        const coverName = userPrefix(userId, scope) + "cover:" + value.id;
        values[coverName] = await seal(key, { thumbnail: value.thumbnail, thumbnailFallback: "" }, coverName);
        // Avoid putting the image in every metadata snapshot/outbox entry.
        action.value = { ...value, thumbnail: "", hasLocalCover: true };
      }
    }
    values[name] = await seal(key, operation, name);
    await set(values); // A successful local write is required before reporting success.
    return { ...operation, storageKey: name };
  }
  async function checkpoint(userId, base, scope = "private") {
    const name = userPrefix(userId, scope) + "snapshot:" + base.cursor;
    await writeEncrypted(userId, name, base, scope);
    const prefix = userPrefix(userId, scope) + "snapshot:";
    const old = (await keys()).filter(k => k.startsWith(prefix) && Number(k.slice(prefix.length)) < base.cursor);
    await remove(old);
  }
  async function acknowledge(userId, op, cursor, scope = "private") {
    await set({ [userPrefix(userId, scope) + "ack:" + op.id]: { cursor } });
  }
  async function retireAcknowledged(userId, scope = "private") {
    const base = await readBase(userId, null, scope);
    const operations = await pending(userId, null, scope);
    for (const op of operations) {
      const name = userPrefix(userId, scope) + "ack:" + op.id;
      const receipt = await get(name);
      if (receipt && receipt.cursor <= base.cursor) await remove([op.storageKey, name]);
    }
  }
  const cover = (userId, id, scope = "private") => readEncrypted(userId, userPrefix(userId, scope) + "cover:" + id, scope);
  const saveCover = (userId, id, value, scope = "private") => writeEncrypted(userId, userPrefix(userId, scope) + "cover:" + id, value, scope);
  const saveJob = (userId, id, value, scope = "private") => writeEncrypted(userId, userPrefix(userId, scope) + "poster:" + id, value, scope);
  async function jobs(userId, scope = "private") {
    const names = (await keys()).filter(k => k.startsWith(userPrefix(userId, scope) + "poster:"));
    const result = [];
    for (const name of names) { const value = await readEncrypted(userId, name, scope); if (value) result.push({ ...value, storageKey: name }); }
    return result;
  }
  async function purge(userId, email = "") {
    const privatePrefix = userPrefix(userId, "private");
    const regularPrefix = userPrefix(userId, "regular");
    const names = (await keys()).filter(k => k.startsWith(privatePrefix) || k.startsWith(regularPrefix));
    if (email) names.push(await emailKey(email));
    await remove(names);
    await Promise.all([lock(userId, "private"), lock(userId, "regular")]);
  }
  async function status(userId, value, scope = "private") {
    const name = userPrefix(userId, scope) + "status";
    if (value) await set({ [name]: { ...value, at: Date.now() } });
    return get(name);
  }
  globalThis.TissueBOXLocal = { PREFIX, normalizeScope, userPrefix, get, set, keys, remove, unlock, unlockOffline, identity, rewrap, rewrapUnlocked, lock,
    read, readBase, pending, enqueue, apply, checkpoint, acknowledge, retireAcknowledged, cover, saveCover, saveJob, jobs, purge, status,
    readEncrypted, writeEncrypted, emptyBase, present };
})();
