if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now() + '-' + Math.random().toString(16).slice(2));

// Student name
$('name').value = localStorage.getItem('student') || '';
$('name').addEventListener('input', () => localStorage.setItem('student', $('name').value));
const student = () => $('name').value.trim() || 'anonymous';

// Status bar
async function updateStatus() {
  const n = (await DB.all('outbox')).length;
  $('status').textContent = (navigator.onLine ? '🟢 Online' : '🔴 Offline') + '  |  Waiting to sync: ' + n;
}

// Outbox: save every action locally first, sync later
async function record(type, payload) {
  await DB.put('outbox', { id: uid(), type, student: student(), payload, created_at: new Date().toISOString() });
  await updateStatus();
  if (navigator.onLine) sync();
}

let syncing = false;
async function sync() {
  if (syncing) return;
  syncing = true;
  try {
    const pending = await DB.all('outbox');
    if (pending.length) {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pending),
      });
      if (res.ok) for (const p of pending) await DB.del('outbox', p.id);
    }
  } catch (e) { /* still offline, try again later */ }
  syncing = false;
  updateStatus();
}

// Download content, store locally, always render from the local copy
async function loadContent() {
  try {
    const [m, q] = await Promise.all([
      fetch('/api/materials').then(r => r.json()),
      fetch('/api/quiz').then(r => r.json()),
    ]);
    for (const x of m) await DB.put('materials', x);
    for (const x of q) await DB.put('questions', x);
  } catch (e) { /* offline: use what is already stored */ }
  renderMaterials(await DB.all('materials'));
  renderQuiz(await DB.all('questions'));
}

function renderMaterials(list) {
  $('list').innerHTML = list.length
    ? list.map(m => `<div class="card"><b>${esc(m.course_code)}: ${esc(m.title)}</b>\n${esc(m.body)}</div>`).join('')
    : '<p>No materials yet. Connect to the internet once to download them.</p>';
}

function renderQuiz(qs) {
  $('quiz').innerHTML = qs.map(q =>
    `<div class="card"><b>${esc(q.question)}</b><br>` +
    q.options.map((o, i) =>
      `<label><input type="radio" name="q${q.id}" value="${i}" style="width:auto"> ${esc(o)}</label><br>`).join('') +
    '</div>').join('');
}

const quizBtn = $('submitQuiz'), draftBtn = $('submitDraft');
const lock = btn => { btn.disabled = true; btn.textContent = 'Submitted ✔'; };
const unlock = (btn, label) => { btn.disabled = false; btn.textContent = label; };

$('submitQuiz').onclick = async () => {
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
  const d = await DB.get('drafts', 'draft1');
  if (d) $('draft').value = d.text;
})();
$('submitDraft').onclick = async () => {
  if (draftBtn.disabled) return;
  if (!$('draft').value.trim()) { $('saved').textContent = 'Write something first.'; return; }
  lock(draftBtn);
  await record('draft', { text: $('draft').value });
};
// Typing again unlocks the button
$('draft').addEventListener('input', () => unlock(draftBtn, 'Submit draft'));

window.addEventListener('online', () => { updateStatus(); sync(); });
window.addEventListener('offline', updateStatus);

loadContent();
updateStatus();
sync();
