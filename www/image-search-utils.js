// Shared by the card dialog and its one-time image upload page.
(() => {
  const PREFIX = "tissueboxImageSearch:";
  const MAX_BYTES = 8 * 1024 * 1024;
  async function readImage(source) {
    if (source instanceof Blob) return source;
    if (typeof source !== "string" || !/^(?:data:image\/|blob:|https?:\/\/)/i.test(source)) throw new Error("Invalid preview.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(source, { credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
      if (!response.ok || Number(response.headers.get("Content-Length")) > MAX_BYTES) throw new Error("Preview unavailable.");
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Preview unavailable.");
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { await reader.cancel(); throw new Error("Preview too large."); }
        chunks.push(value);
      }
      return new Blob(chunks, { type: response.headers.get("Content-Type") || "application/octet-stream" });
    } finally { clearTimeout(timer); }
  }

  async function prepare(sources) {
    const candidates = [...new Set(sources.filter(Boolean))];
    candidates.sort((a, b) => Number(/^https?:/i.test(String(a))) - Number(/^https?:/i.test(String(b))));
    for (const source of candidates) {
      let bitmap;
      try {
        const blob = await readImage(source);
        if (!blob.size || blob.size > MAX_BYTES) continue;
        bitmap = await createImageBitmap(blob);
        if (!bitmap.width || !bitmap.height) continue;
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) continue;
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const image = canvas.toDataURL("image/jpeg", 0.9);
        if (image.length > 2 * 1024 * 1024) continue;
        return { image, width: canvas.width, height: canvas.height };
      } catch (_) { /* Try the next saved preview. */ }
      finally { bitmap?.close(); }
    }
    throw new Error("This card has no readable saved cover. Try searching by title.");
  }

  function imageFile(image) {
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image || "") || image.length > 2 * 1024 * 1024) throw new Error("This preview is invalid. Start the search again.");
    const bytes = Uint8Array.from(atob(image.split(",")[1]), character => character.charCodeAt(0));
    return new File([bytes], "tissuebox-preview.jpg", { type: "image/jpeg" });
  }

  function makeUploadForm(preview) {
    // Use the native form upload also used by Chromium's Lens entry point.
    const url = new URL("https://lens.google.com/v3/upload");
    url.searchParams.set("ep", "cntpubb");
    url.searchParams.set("hl", navigator.language || "en");
    url.searchParams.set("st", String(Date.now()));
    url.searchParams.set("vpw", String(preview.width));
    url.searchParams.set("vph", String(preview.height));
    const form = document.createElement("form");
    form.method = "POST";
    form.enctype = "multipart/form-data";
    form.action = url.href;
    form.hidden = true;
    const input = document.createElement("input");
    input.type = "file";
    input.name = "encoded_image";
    const transfer = new DataTransfer();
    transfer.items.add(imageFile(preview.image));
    input.files = transfer.files;
    form.append(input);
    return form;
  }

  const sessionCall = (method, input) => new Promise((resolve, reject) => {
    if (!chrome.storage.session) { reject(new Error("Please update your browser to use image search.")); return; }
    chrome.storage.session[method](input, result => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(result));
  });

  async function open(sources, scope, isCurrent = () => true) {
    const preview = await prepare(sources);
    if (!isCurrent()) return false;
    const stored = await sessionCall("get", null);
    const expired = Object.keys(stored).filter(key => key.startsWith(PREFIX) && !(stored[key]?.expiresAt > Date.now()));
    if (expired.length) await sessionCall("remove", expired);
    const token = crypto.randomUUID();
    const key = PREFIX + token;
    await sessionCall("set", { [key]: { ...preview, scope, expiresAt: Date.now() + 5 * 60 * 1000 } });
    try {
      if (!isCurrent()) { await sessionCall("remove", key); return false; }
      await new Promise((resolve, reject) => chrome.tabs.create({ url: chrome.runtime.getURL(`image-search.html#${token}`) }, tab => {
        if (chrome.runtime.lastError || !tab) reject(new Error(chrome.runtime.lastError?.message || "The search tab could not be opened."));
        else resolve(tab);
      }));
      return true;
    } catch (error) { await sessionCall("remove", key).catch(() => {}); throw error; }
  }

  async function consume(token, scope) {
    if (!/^[a-f0-9-]{36}$/.test(token)) throw new Error("Start image search from a card in TissueBOX.");
    const key = PREFIX + token;
    const record = (await sessionCall("get", key))[key];
    if (!record || record.scope !== scope) throw new Error("This preview is not available in this window. Start the search again from its card.");
    await sessionCall("remove", key);
    if (!Number.isFinite(record.expiresAt) || record.expiresAt < Date.now()) throw new Error("This search has expired. Start it again from the card.");
    if (!Number.isInteger(record.width) || !Number.isInteger(record.height) || record.width < 1 || record.height < 1 || Math.max(record.width, record.height) > 1280) throw new Error("The preview is invalid.");
    return record;
  }
  globalThis.TissueBOXImageSearch = Object.freeze({ PREFIX, prepare, makeUploadForm, imageFile, open, consume });
})();
