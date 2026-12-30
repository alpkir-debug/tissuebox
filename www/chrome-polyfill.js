/* TissueBOX Mobile Chrome API Polyfill
 * Maps Chrome MV3 Extension APIs to standard Web Storage & in-page messaging
 * so the original TissueBOX UI, Local Vault, Social & Supabase sync run inside Capacitor/Android WebView.
 */
(function () {
  if (typeof globalThis.chrome !== "undefined" && globalThis.chrome.runtime && globalThis.chrome.runtime.id && globalThis.chrome.storage) {
    return;
  }

  const STORAGE_PREFIX_LOCAL = "tb_local::";
  const STORAGE_PREFIX_SESSION = "tb_session::";
  const MODE_KEY = "tb_mobile_incognito_mode";
  const ORIGIN_BASE = (typeof location !== "undefined" && location.origin && location.origin !== "null")
    ? location.origin + "/"
    : "https://localhost/";

  const memoryFallback = { local: new Map(), session: new Map() };

  function safeStorage(type) {
    try {
      const s = globalThis.localStorage;
      const testKey = "__tb_test__";
      s.setItem(testKey, "1");
      s.removeItem(testKey);
      return s;
    } catch (_) {
      return null;
    }
  }

  function cloneVal(v) {
    if (v === undefined) return undefined;
    try {
      return typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v));
    } catch (_) {
      return v;
    }
  }

  function createEvent() {
    const listeners = [];
    return {
      addListener(fn) {
        if (typeof fn === "function" && !listeners.includes(fn)) listeners.push(fn);
      },
      removeListener(fn) {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      },
      hasListener(fn) {
        return listeners.includes(fn);
      },
      _emit(...args) {
        for (const fn of [...listeners]) {
          try {
            fn(...args);
          } catch (err) {
            console.warn("[TissueBOX polyfill listener error]", err);
          }
        }
      }
    };
  }

  const onStorageChanged = createEvent();
  const onRuntimeMessage = createEvent();
  const onInstalled = createEvent();
  const onStartup = createEvent();
  const onAlarm = createEvent();
  const onTabActivated = createEvent();
  const onTabUpdated = createEvent();
  const onWindowFocusChanged = createEvent();

  const lastErrorState = { value: null };

  function readAll(areaName) {
    const prefix = areaName === "session" ? STORAGE_PREFIX_SESSION : STORAGE_PREFIX_LOCAL;
    const store = safeStorage(areaName);
    const out = {};
    if (store) {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && k.startsWith(prefix)) {
          const rawKey = k.slice(prefix.length);
          try {
            out[rawKey] = JSON.parse(store.getItem(k));
          } catch (_) {
            out[rawKey] = store.getItem(k);
          }
        }
      }
    } else {
      for (const [k, v] of memoryFallback[areaName].entries()) {
        out[k] = cloneVal(v);
      }
    }
    return out;
  }

  function readKey(areaName, key) {
    const prefix = areaName === "session" ? STORAGE_PREFIX_SESSION : STORAGE_PREFIX_LOCAL;
    const store = safeStorage(areaName);
    if (store) {
      const raw = store.getItem(prefix + key);
      if (raw === null) return undefined;
      try {
        return JSON.parse(raw);
      } catch (_) {
        return raw;
      }
    }
    return cloneVal(memoryFallback[areaName].get(key));
  }

  function writeKey(areaName, key, val) {
    const prefix = areaName === "session" ? STORAGE_PREFIX_SESSION : STORAGE_PREFIX_LOCAL;
    const store = safeStorage(areaName);
    const cloned = cloneVal(val);
    if (store) {
      store.setItem(prefix + key, JSON.stringify(cloned));
    } else {
      memoryFallback[areaName].set(key, cloned);
    }
  }

  function deleteKey(areaName, key) {
    const prefix = areaName === "session" ? STORAGE_PREFIX_SESSION : STORAGE_PREFIX_LOCAL;
    const store = safeStorage(areaName);
    if (store) {
      store.removeItem(prefix + key);
    } else {
      memoryFallback[areaName].delete(key);
    }
  }

  function makeStorageArea(areaName) {
    return {
      QUOTA_BYTES: 52428800,
      get(keys, cb) {
        const finish = (res) => {
          if (typeof cb === "function") {
            lastErrorState.value = null;
            cb(res);
          }
          return Promise.resolve(res);
        };
        try {
          if (keys === null || keys === undefined) {
            return finish(readAll(areaName));
          }
          if (typeof keys === "string") {
            const v = readKey(areaName, keys);
            return finish(v === undefined ? {} : { [keys]: v });
          }
          if (Array.isArray(keys)) {
            const res = {};
            for (const k of keys) {
              const v = readKey(areaName, k);
              if (v !== undefined) res[k] = v;
            }
            return finish(res);
          }
          if (typeof keys === "object") {
            const res = {};
            for (const [k, defVal] of Object.entries(keys)) {
              const v = readKey(areaName, k);
              res[k] = v === undefined ? cloneVal(defVal) : v;
            }
            return finish(res);
          }
          return finish({});
        } catch (err) {
          lastErrorState.value = { message: err?.message || "Storage read failed" };
          if (typeof cb === "function") cb({});
          return Promise.reject(err);
        }
      },
      set(items, cb) {
        const changes = {};
        try {
          for (const [k, v] of Object.entries(items || {})) {
            const oldValue = readKey(areaName, k);
            writeKey(areaName, k, v);
            changes[k] = { oldValue, newValue: cloneVal(v) };
          }
          lastErrorState.value = null;
          if (Object.keys(changes).length) {
            setTimeout(() => onStorageChanged._emit(changes, areaName), 0);
          }
          if (typeof cb === "function") cb();
          return Promise.resolve();
        } catch (err) {
          lastErrorState.value = { message: err?.message || "Storage write failed" };
          if (typeof cb === "function") cb();
          return Promise.reject(err);
        }
      },
      remove(keys, cb) {
        const list = Array.isArray(keys) ? keys : [keys];
        const changes = {};
        for (const k of list) {
          const oldValue = readKey(areaName, k);
          if (oldValue !== undefined) {
            deleteKey(areaName, k);
            changes[k] = { oldValue, newValue: undefined };
          }
        }
        lastErrorState.value = null;
        if (Object.keys(changes).length) {
          setTimeout(() => onStorageChanged._emit(changes, areaName), 0);
        }
        if (typeof cb === "function") cb();
        return Promise.resolve();
      },
      clear(cb) {
        const prev = readAll(areaName);
        const changes = {};
        for (const [k, v] of Object.entries(prev)) {
          deleteKey(areaName, k);
          changes[k] = { oldValue: v, newValue: undefined };
        }
        lastErrorState.value = null;
        if (Object.keys(changes).length) {
          setTimeout(() => onStorageChanged._emit(changes, areaName), 0);
        }
        if (typeof cb === "function") cb();
        return Promise.resolve();
      }
    };
  }

  let isIncognito = false;
  try {
    isIncognito = localStorage.getItem(MODE_KEY) === "private";
  } catch (_) {}

  const fakeTab = () => ({
    id: 1,
    windowId: 1,
    active: true,
    incognito: isIncognito,
    url: (typeof location !== "undefined" ? location.href : ORIGIN_BASE),
    title: "TissueBOX"
  });

  const alarmsMap = new Map();
  const messageListeners = [];
  const origAddListener = onRuntimeMessage.addListener.bind(onRuntimeMessage);
  onRuntimeMessage.addListener = function (fn) {
    if (typeof fn === "function" && !messageListeners.includes(fn)) {
      messageListeners.push(fn);
    }
    return origAddListener(fn);
  };

  const chromeObj = {
    extension: {
      get inIncognitoContext() {
        return isIncognito;
      }
    },
    storage: {
      local: makeStorageArea("local"),
      session: makeStorageArea("session"),
      onChanged: onStorageChanged
    },
    runtime: {
      id: "tissuebox-mobile-app",
      get lastError() {
        return lastErrorState.value;
      },
      getURL(path) {
        return ORIGIN_BASE + String(path || "").replace(/^\/+/, "");
      },
      onMessage: onRuntimeMessage,
      onInstalled,
      onStartup,
      sendMessage(message, cb) {
        const sender = {
          id: "tissuebox-mobile-app",
          url: ORIGIN_BASE + "index.html",
          tab: fakeTab()
        };
        let responded = false;
        const sendResponse = (res) => {
          if (responded) return;
          responded = true;
          lastErrorState.value = null;
          if (typeof cb === "function") cb(res);
        };
        let isAsync = false;
        for (const fn of [...messageListeners]) {
          try {
            const ret = fn(message, sender, sendResponse);
            if (ret === true) isAsync = true;
          } catch (err) {
            console.warn("[TissueBOX message error]", err);
          }
        }
        if (!isAsync && !responded) {
          setTimeout(() => sendResponse(undefined), 0);
        }
        return Promise.resolve();
      }
    },
    tabs: {
      onActivated: onTabActivated,
      onUpdated: onTabUpdated,
      get(tabId, cb) {
        const t = fakeTab();
        if (typeof cb === "function") cb(t);
        return Promise.resolve(t);
      },
      query(info, cb) {
        const res = [fakeTab()];
        if (typeof cb === "function") cb(res);
        return Promise.resolve(res);
      },
      create(opts, cb) {
        const url = opts?.url || "";
        if (url) {
          if (/popup\.html|index\.html/i.test(url) && !/^https?:\/\/(?!localhost)/i.test(url)) {
            // Do not open a broken blank WebView window for internal Library page on mobile
            if (typeof cb === "function") cb({ ...fakeTab(), url });
            return Promise.resolve({ ...fakeTab(), url });
          }
          window.open(url, "_blank", "noopener,noreferrer");
        }
        const t = { ...fakeTab(), url };
        if (typeof cb === "function") cb(t);
        return Promise.resolve(t);
      },
      update(tabId, opts, cb) {
        if (opts?.url) window.open(opts.url, "_blank", "noopener,noreferrer");
        const t = { ...fakeTab(), url: opts?.url || "" };
        if (typeof cb === "function") cb(t);
        return Promise.resolve(t);
      },
      remove(tabId, cb) {
        if (typeof cb === "function") cb();
        return Promise.resolve();
      },
      sendMessage(tabId, msg, cb) {
        if (typeof cb === "function") cb(undefined);
        return Promise.resolve(undefined);
      }
    },
    windows: {
      WINDOW_ID_NONE: -1,
      onFocusChanged: onWindowFocusChanged
    },
    action: {
      setIcon(opts, cb) { if (typeof cb === "function") cb(); },
      setBadgeText(opts, cb) { if (typeof cb === "function") cb(); },
      setBadgeBackgroundColor(opts, cb) { if (typeof cb === "function") cb(); },
      setTitle(opts, cb) { if (typeof cb === "function") cb(); },
      openPopup() { return Promise.resolve(); }
    },
    alarms: {
      onAlarm,
      get(name, cb) {
        const a = alarmsMap.get(name) || null;
        if (typeof cb === "function") cb(a);
        return Promise.resolve(a);
      },
      create(name, info) {
        alarmsMap.set(name, { name, ...info });
      }
    },
    scripting: {
      executeScript(opts, cb) {
        if (typeof cb === "function") cb([]);
        return Promise.resolve([]);
      }
    }
  };

  globalThis.chrome = chromeObj;
  globalThis.TissueBOXMobile = {
    isPrivateMode: () => isIncognito,
    toggleLibraryMode() {
      const next = isIncognito ? "regular" : "private";
      try { localStorage.setItem(MODE_KEY, next); } catch (_) {}
      location.reload();
    }
  };
})();
