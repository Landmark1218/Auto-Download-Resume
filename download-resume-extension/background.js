// Auto Download Resume - Background Service Worker

const DEFAULT_SETTINGS = {
  enabled: true,
  checkInterval: 10,
  stallThreshold: 30,
  maxRetries: 10,
  notifyOnResume: true
};

let settings = { ...DEFAULT_SETTINGS };
let downloadTracker = {};  // { downloadId: { lastBytes, lastTime, retries, intervalId } }
let checkIntervalId = null;

async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get('settings', (data) => {
      if (data.settings) {
        settings = { ...DEFAULT_SETTINGS, ...data.settings };
      }
      resolve(settings);
    });
  });
}

function startMonitoring() {
  if (checkIntervalId) clearInterval(checkIntervalId);

  checkIntervalId = setInterval(async () => {
    if (!settings.enabled) return;

    chrome.downloads.search({ state: 'interrupted' }, (items) => {
      items.forEach((item) => {
        handleInterruptedDownload(item);
      });
    });

    chrome.downloads.search({ state: 'in_progress' }, (items) => {
      items.forEach((item) => {
        const id = item.id;
        const now = Date.now();
        const bytes = item.bytesReceived;

        if (!downloadTracker[id]) {
          downloadTracker[id] = {
            lastBytes: bytes,
            lastTime: now,
            retries: 0,
            stalled: false
          };
          return;
        }

        const tracker = downloadTracker[id];
        const elapsed = (now - tracker.lastTime) / 1000;

        if (bytes > tracker.lastBytes) {
          tracker.lastBytes = bytes;
          tracker.lastTime = now;
          tracker.stalled = false;
        } else if (elapsed >= settings.stallThreshold && !tracker.stalled) {
          tracker.stalled = true;
          console.log(`[AutoResume] Download ${id} stalled. Attempting resume...`);
          resumeDownload(item);
        }
      });

      const activeIds = new Set(items.map(i => i.id));
      for (const id in downloadTracker) {
        if (!activeIds.has(parseInt(id))) {
          delete downloadTracker[id];
        }
      }
    });

  }, settings.checkInterval * 1000);
}

async function handleInterruptedDownload(item) {
  const id = item.id;

  if (!downloadTracker[id]) {
    downloadTracker[id] = { lastBytes: 0, lastTime: Date.now(), retries: 0 };
  }

  const tracker = downloadTracker[id];

  if (tracker.retries >= settings.maxRetries) {
    console.log(`[AutoResume] Download ${id} reached max retries (${settings.maxRetries}). Giving up.`);
    return;
  }

  if (item.canResume) {
    tracker.retries++;
    console.log(`[AutoResume] Resuming interrupted download ${id} (attempt ${tracker.retries})`);
    resumeDownload(item);
  }
}

function resumeDownload(item) {
  chrome.downloads.resume(item.id, () => {
    if (chrome.runtime.lastError) {
      console.warn(`[AutoResume] Failed to resume ${item.id}:`, chrome.runtime.lastError.message);
      return;
    }

    const tracker = downloadTracker[item.id];
    if (tracker) {
      tracker.lastBytes = item.bytesReceived;
      tracker.lastTime = Date.now();
      tracker.stalled = false;
    }

    if (settings.notifyOnResume) {
      const filename = item.filename
        ? item.filename.split(/[\\/]/).pop()
        : item.url.split('/').pop().split('?')[0] || 'ファイル';

      chrome.notifications.create(`resume-${item.id}-${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: 'ダウンロードを再開しました',
        message: filename.length > 50 ? filename.substring(0, 47) + '...' : filename
      });
    }

    chrome.storage.local.get('stats', (data) => {
      const stats = data.stats || { totalResumed: 0, lastResumed: null };
      stats.totalResumed++;
      stats.lastResumed = new Date().toISOString();
      chrome.storage.local.set({ stats });
    });
  });
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!settings.enabled) return;
  if (delta.state && delta.state.current === 'interrupted') {
    chrome.downloads.search({ id: delta.id }, (items) => {
      if (items && items[0]) {
        const item = items[0];
        if (!downloadTracker[item.id]) {
          downloadTracker[item.id] = { lastBytes: 0, lastTime: Date.now(), retries: 0 };
        }
        setTimeout(() => {
          handleInterruptedDownload(item);
        }, 2000);
      }
    });
  }
  if (delta.state && delta.state.current === 'complete') {
    delete downloadTracker[delta.id];
  }
});

async function init() {
  await loadSettings();
  startMonitoring();
  console.log('[AutoResume] Extension initialized. Settings:', settings);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_STATUS') {
    chrome.downloads.search({ state: 'in_progress' }, (active) => {
      chrome.downloads.search({ state: 'interrupted' }, (interrupted) => {
        chrome.storage.local.get('stats', (data) => {
          sendResponse({
            enabled: settings.enabled,
            activeCount: active.length,
            interruptedCount: interrupted.length,
            stats: data.stats || { totalResumed: 0, lastResumed: null },
            settings
          });
        });
      });
    });
    return true;
  }

  if (message.type === 'UPDATE_SETTINGS') {
    settings = { ...settings, ...message.settings };
    chrome.storage.local.set({ settings }, () => {
      startMonitoring();
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === 'TOGGLE_ENABLED') {
    settings.enabled = !settings.enabled;
    chrome.storage.local.set({ settings }, () => {
      sendResponse({ enabled: settings.enabled });
    });
    return true;
  }
});

init();
