async function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, resolve);
  });
}

async function init() {
  const status = await sendMessage({ type: 'GET_STATUS' });
  if (!status) return;

  document.getElementById('activeCount').textContent = status.activeCount;
  document.getElementById('interruptedCount').textContent = status.interruptedCount;
  document.getElementById('totalResumed').textContent = status.stats.totalResumed;
  document.getElementById('totalBadge').textContent = `累計 ${status.stats.totalResumed} 回`;

  if (status.stats.lastResumed) {
    const d = new Date(status.stats.lastResumed);
    const fmt = `${d.getMonth()+1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`;
    document.getElementById('lastResume').textContent = `最終再開: ${fmt}`;
  }

  const s = status.settings;
  document.getElementById('masterToggle').checked = s.enabled;
  document.getElementById('stallThreshold').value = s.stallThreshold;
  document.getElementById('checkInterval').value = s.checkInterval;
  document.getElementById('maxRetries').value = s.maxRetries;
  document.getElementById('notifyOnResume').checked = s.notifyOnResume;

  if (!s.enabled) document.body.classList.add('disabled');
}

document.getElementById('masterToggle').addEventListener('change', async (e) => {
  await sendMessage({ type: 'TOGGLE_ENABLED' });
  document.body.classList.toggle('disabled', !e.target.checked);
});

document.getElementById('saveBtn').addEventListener('click', async () => {
  const settings = {
    stallThreshold: parseInt(document.getElementById('stallThreshold').value) || 30,
    checkInterval: parseInt(document.getElementById('checkInterval').value) || 10,
    maxRetries: parseInt(document.getElementById('maxRetries').value) || 10,
    notifyOnResume: document.getElementById('notifyOnResume').checked
  };

  await sendMessage({ type: 'UPDATE_SETTINGS', settings });

  const btn = document.getElementById('saveBtn');
  btn.textContent = '保存しました';
  btn.classList.add('saved');
  setTimeout(() => {
    btn.textContent = '設定を保存';
    btn.classList.remove('saved');
  }, 1500);
});

init();
