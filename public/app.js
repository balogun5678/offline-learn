// LASU OfflineLearn  |  offline-first learning platform
const BUILD = 'v1.0';

let hadController = false;
if ('serviceWorker' in navigator) {
  hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // When an updated service worker takes over, reload once so the newest files are used
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !window.__reloaded) { window.__reloaded = true; location.reload(); }
  });
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now() + '-' + Math.random().toString(16).slice(2));
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
};

// Student name
$('name').value = store.get('student') || '';
$('name').addEventListener('input', () => store.set('student', $('name').value));
const student = () => $('name').value.trim() || 'anonymous';

// Status bar and on-screen diagnostics
async function updateStatus() {
  try {
    const n = (await DB.all('outbox')).length;
    const nm = (await DB.all('materials')).length;
    const nq = (await DB.all('questions')).length;
    const t = store.get('lastSync');
    const last = t ? new Date(Number(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'never';
    $('statusText').textContent = (navigator.onLine ? '🟢 Online' : '🔴 Offline') +
      ' | Waiting to sync: ' + n + ' | Last synced: ' + last;
    const sw = !('serviceWorker' in navigator) ? 'not supported'
      : (navigator.serviceWorker.controller ? 'active' : 'starting');
    $('storeInfo').textContent = 'App ' + BUILD + ' · saved on this device: ' + nm + ' notes, ' +
      nq + ' quiz questions · offline engine: ' + sw;
  } catch (e) {
    $('statusText').textContent = '⚠ Device storage is unavailable (private browsing?)';
  }
}

// Outbox: save every action locally first, sync later
async function record(type, payload) {
  await DB.put('outbox', { id: uid(), type, student: student(), payload, created_at: new Date().toISOString() });
  await updateStatus();
  sync();
}

// Send the outbox to the server. Gives up after 20 s and is retried automatically.
let syncing = false;
async function sync() {
  if (syncing) return false;
  syncing = true;
  let ok = false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const pending = await DB.all('outbox');
    if (!pending.length) {
      ok = true;
    } else {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pending),
        signal: ctl.signal,
      });
      if (res.ok) {
        for (const p of pending) await DB.del('outbox', p.id);
        store.set('lastSync', Date.now());
        ok = true;
      }
    }
  } catch (e) { ok = false; }
  clearTimeout(timer);
  syncing = false;
  await updateStatus();
  return ok;
}

// Fetch JSON and refuse error pages (for example while the free server is still waking up)
async function getJSON(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

const idKey = list => list.map(x => x.id).sort((a, b) => a - b).join(',');

// Download content, store locally, always show the local copy first
let loadingContent = false;
async function loadContent() {
  if (loadingContent) return;
  loadingContent = true;
  try {
    // 1. Show what is already saved on the device straight away
    const savedM = await DB.all('materials');
    const savedQ = await DB.all('questions');
    const hadSaved = savedM.length > 0 || savedQ.length > 0;
    if (hadSaved) { renderMaterials(savedM); renderQuiz(savedQ); }
    else { $('list').innerHTML = '<p>Loading... the first load can take up to a minute while the server wakes up.</p>'; }

    // 2. Refresh from the server in the background (give up after 15 seconds)
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    let changed = !hadSaved, failed = false;
    try {
      const [m, q] = await Promise.all([
        getJSON('/api/materials', ctl.signal),
        getJSON('/api/quiz', ctl.signal),
      ]);
      if (idKey(m) !== idKey(savedM) || idKey(q) !== idKey(savedQ)) changed = true;
      for (const x of savedM) if (!m.some(y => y.id === x.id)) await DB.del('materials', x.id);
      for (const x of savedQ) if (!q.some(y => y.id === x.id)) await DB.del('questions', x.id);
      for (const x of m) await DB.put('materials', x);
      for (const x of q) await DB.put('questions', x);
      store.set('lastSync', Date.now());
    } catch (e) { failed = true; }
    clearTimeout(timer);

    // 3. Only redraw if something changed, so a half-answered quiz is not wiped
    if (changed) {
      renderMaterials(await DB.all('materials'));
      renderQuiz(await DB.all('questions'));
    }
    if (failed && !hadSaved) {
      const msg = '<p>Could not reach the server. Connect to the internet once, then tap <b>Sync now</b>, to download your materials and quiz.</p>';
      $('list').innerHTML = msg;
      $('quiz').innerHTML = msg;
    }
  } catch (e) {
    $('list').innerHTML = '<p>Device storage problem: ' + esc(e.message || e) + '</p>';
  }
  loadingContent = false;
  await updateStatus();
}

function renderMaterials(list) {
  if (!list.length) {
    $('list').innerHTML = '<p>No materials yet. Connect to the internet once to download them.</p>';
    return;
  }
  const groups = {};
  list.forEach(m => { const k = m.course_code || 'OTHER'; (groups[k] = groups[k] || []).push(m); });
  $('list').innerHTML =
    `<p class="ok">✔ ${list.length} material(s) saved on this device. They open without internet. Tap a title to read.</p>` +
    Object.keys(groups).sort().map(code =>
      `<h3 class="course">${esc(code)}</h3>` +
      groups[code].map(m =>
        `<details class="card"><summary><b>${esc(m.title)}</b> <span class="badge">✔ Saved offline</span></summary>` +
        `<div class="mat">${esc(m.body)}</div>` +
        `<div class="actions"><button class="small" data-dl="${m.id}">Download .txt</button></div></details>`
      ).join('')
    ).join('');
}

// Save a material as a .txt file on the phone (works offline)
$('list').addEventListener('click', async e => {
  const b = e.target.closest('button[data-dl]');
  if (!b) return;
  const m = await DB.get('materials', Number(b.dataset.dl));
  if (!m) return;
  const blob = new Blob([`${m.course_code}: ${m.title}\n\n${m.body}`], { type: 'text/plain' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${m.course_code}-${m.title}`.replace(/[^\w-]+/g, '_') + '.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

function renderQuiz(qs) {
  try {
    $('quiz').innerHTML = qs.length
      ? `<p class="ok">${qs.length} questions. Answers are checked on your device, even offline.</p>` +
        qs.map((q, i) => {
          const opts = Array.isArray(q.options) ? q.options : JSON.parse(q.options);
          return `<div class="card"><b>${i + 1}. ${esc(q.question)}</b><br>` +
            opts.map((o, j) =>
              `<label><input type="radio" name="q${q.id}" value="${j}" style="width:auto"> ${esc(o)}</label><br>`).join('') +
            '</div>';
        }).join('')
      : '<p>No quiz yet. Connect to the internet once, then tap <b>Sync now</b>, to download it.</p>';
  } catch (e) {
    $('quiz').innerHTML = '<p>Could not display the quiz (' + esc(e.message || e) + '). Tap <b>Sync now</b>.</p>';
  }
}

const quizBtn = $('submitQuiz'), draftBtn = $('submitDraft');
const lock = btn => { btn.disabled = true; btn.textContent = 'Submitted ✔'; };
const unlock = (btn, label) => { btn.disabled = false; btn.textContent = label; };

quizBtn.onclick = async () => {
  if (quizBtn.disabled) return;
  lock(quizBtn);
  const qs = await DB.all('questions');
  let score = 0;
  const answers = {};
  qs.forEach(q => {
    const c = document.querySelector(`input[name="q${q.id}"]:checked`);
    const a = c ? Number(c.value) : null;
    answers[q.id] = a;
    if (a === q.answer) score++;
  });
  $('result').textContent = `Score: ${score}/${qs.length} (saved on your phone)`;
  await record('quiz', { answers, score, total: qs.length });
};
// Changing an answer unlocks the button again
$('quiz').addEventListener('change', () => unlock(quizBtn, 'Submit quiz'));

// Autosave draft on every pause in typing
let t;
$('draft').addEventListener('input', () => {
  clearTimeout(t);
  t = setTimeout(async () => {
    await DB.put('drafts', { id: 'draft1', text: $('draft').value, saved: Date.now() });
    $('saved').textContent = 'Saved on device at ' + new Date().toLocaleTimeString();
  }, 500);
});
(async () => {
  try { const d = await DB.get('drafts', 'draft1'); if (d) $('draft').value = d.text; } catch (e) {}
})();
draftBtn.onclick = async () => {
  if (draftBtn.disabled) return;
  if (!$('draft').value.trim()) { $('saved').textContent = 'Write something first.'; return; }
  lock(draftBtn);
  await record('draft', { text: $('draft').value });
};
// Typing again unlocks the button
$('draft').addEventListener('input', () => unlock(draftBtn, 'Submit draft'));

// Sync triggers: connection returns, app comes back to the screen, "Sync now", and a retry timer
window.addEventListener('online', () => { sync(); loadContent(); });
window.addEventListener('offline', updateStatus);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(async () => {
  try { if (!syncing && (await DB.all('outbox')).length) sync(); } catch (e) {}
}, 10000);

$('syncBtn').onclick = async () => {
  const btn = $('syncBtn');
  btn.disabled = true; btn.textContent = 'Syncing...';
  const ok = await sync();
  await loadContent();
  btn.disabled = false; btn.textContent = 'Sync now';
  if (!ok) {
    $('statusText').textContent = '⚠ Could not reach the server. Your work is safe on this device.';
    setTimeout(updateStatus, 3500);
  }
};

loadContent();
updateStatus();
sync();
