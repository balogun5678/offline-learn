const express = require('express');
const Database = require('better-sqlite3');
const db = new Database('app.db');
const app = express();
const ADMIN_KEY = 'lasu123'; // prototype only: change this

app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

db.exec(`
CREATE TABLE IF NOT EXISTS materials(id INTEGER PRIMARY KEY AUTOINCREMENT, course_code TEXT, title TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY AUTOINCREMENT, course_code TEXT, question TEXT, options TEXT, answer INTEGER);
CREATE TABLE IF NOT EXISTS submissions(id TEXT PRIMARY KEY, student TEXT, type TEXT, payload TEXT, created_at TEXT);
`);

// Load starter materials from materials.json. Edit that file to change what is pre-loaded.
// Notes already in the database (same course code and title) are not added twice.
let starter = [];
try { starter = JSON.parse(require('fs').readFileSync(__dirname + '/materials.json', 'utf8')); }
catch (e) { console.log('materials.json missing or invalid: no starter materials loaded'); }
const hasM = db.prepare('SELECT 1 FROM materials WHERE course_code = ? AND title = ?');
const addM = db.prepare('INSERT INTO materials(course_code,title,body) VALUES (?,?,?)');
starter.forEach(m => {
  if (m.title && m.body && !hasM.get(m.course_code || '', m.title)) addM.run(m.course_code || '', m.title, m.body);
});

// Make sure the quiz has the 8 starter questions (only resets if fewer than 8 exist)
if (db.prepare('SELECT COUNT(*) c FROM questions').get().c < 8) {
  db.exec('DELETE FROM questions');
  const q = db.prepare('INSERT INTO questions(course_code,question,options,answer) VALUES (?,?,?,?)');
  const J = ['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN'];
  q.run('CSC403', 'Which join returns only matching rows?', JSON.stringify(J), 0);
  q.run('CSC403', 'Which join keeps all rows from both tables?', JSON.stringify(J), 3);
  q.run('CSC403', 'In a LEFT JOIN, unmatched rows from the right table show:', JSON.stringify(['Zero', 'NULL', 'An empty string', 'They are deleted']), 1);
  q.run('CSC403', 'A foreign key is used to:', JSON.stringify(['Speed up sorting', 'Link a table to the primary key of another table', 'Encrypt data', 'Delete duplicates']), 1);
  q.run('CSC403', 'Which SQL clause filters rows?', JSON.stringify(['ORDER BY', 'GROUP BY', 'WHERE', 'JOIN']), 2);
  q.run('CSC401', 'The first phase of a compiler is?', JSON.stringify(['Code generation', 'Lexical analysis', 'Optimisation', 'Linking']), 1);
  q.run('CSC401', 'Which phase checks the grammar of the source code?', JSON.stringify(['Lexical analysis', 'Parsing', 'Code generation', 'Linking']), 1);
  q.run('CSC401', 'The output of code generation is?', JSON.stringify(['Tokens', 'Parse tree', 'Machine or target code', 'Source code']), 2);
}

const admin = (req, res, next) =>
  req.headers['x-admin-key'] === ADMIN_KEY ? next() : res.status(401).json({ error: 'unauthorised' });

app.get('/api/materials', (req, res) =>
  res.json(db.prepare('SELECT * FROM materials ORDER BY id DESC').all()));

app.post('/api/materials', admin, (req, res) => {
  const { course_code, title, body } = req.body;
  if (!title || !body) return res.status(400).json({ error: 'missing fields' });
  db.prepare('INSERT INTO materials(course_code,title,body) VALUES (?,?,?)').run(course_code || '', title, body);
  res.json({ ok: true });
});

app.post('/api/questions', admin, (req, res) => {
  const { course_code, question, options, answer } = req.body;
  if (!question || !Array.isArray(options) || options.length < 2 ||
      !Number.isInteger(answer) || answer < 0 || answer >= options.length)
    return res.status(400).json({ error: 'bad question' });
  db.prepare('INSERT INTO questions(course_code,question,options,answer) VALUES (?,?,?,?)')
    .run(course_code || '', question, JSON.stringify(options), answer);
  res.json({ ok: true });
});

app.get('/api/quiz', (req, res) =>
  res.json(db.prepare('SELECT * FROM questions').all()
    .map(q => ({ ...q, options: JSON.parse(q.options) }))));

// Idempotent: the same event id sent twice is ignored (no duplicates)
app.post('/api/sync', (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ error: 'bad data' });
  const ins = db.prepare('INSERT OR IGNORE INTO submissions VALUES (?,?,?,?,?)');
  db.transaction(list => list.forEach(e =>
    ins.run(e.id, e.student, e.type, JSON.stringify(e.payload), e.created_at)))(req.body);
  res.json({ ok: true, received: req.body.length });
});

app.get('/api/submissions', admin, (req, res) =>
  res.json(db.prepare('SELECT * FROM submissions ORDER BY created_at DESC').all()));

app.get('/api/health', (req, res) => res.json({
  ok: true,
  materials: db.prepare('SELECT COUNT(*) c FROM materials').get().c,
  questions: db.prepare('SELECT COUNT(*) c FROM questions').get().c,
}));

app.listen(process.env.PORT || 3000, () => console.log('Running on http://localhost:3000'));
