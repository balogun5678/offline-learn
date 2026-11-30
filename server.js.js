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

if (!db.prepare('SELECT COUNT(*) c FROM materials').get().c) {
  const m = db.prepare('INSERT INTO materials(course_code,title,body) VALUES (?,?,?)');
  m.run('CSC403', 'Introduction to SQL Joins',
    'A join combines rows from two tables using a related column.\n\nINNER JOIN: matching rows only.\nLEFT JOIN: all rows from the left table plus matches.\nRIGHT JOIN: all rows from the right table plus matches.\nFULL OUTER JOIN: all rows from both tables.');
  m.run('CSC401', 'What is a Compiler?',
    'A compiler translates source code into machine code in phases: lexical analysis, parsing, semantic analysis and code generation.');
  const q = db.prepare('INSERT INTO questions(course_code,question,options,answer) VALUES (?,?,?,?)');
  q.run('CSC403', 'Which join returns only matching rows?', JSON.stringify(['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN']), 0);
  q.run('CSC403', 'Which join keeps all rows from both tables?', JSON.stringify(['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN']), 3);
  q.run('CSC401', 'The first phase of a compiler is?', JSON.stringify(['Code generation', 'Lexical analysis', 'Optimisation', 'Linking']), 1);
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

app.listen(process.env.PORT || 3000, () => console.log('Running on http://localhost:3000'));
