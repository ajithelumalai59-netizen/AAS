// All Area Shop - sign up / sign in server + Excel export
// Setup:  npm install express mongoose bcryptjs jsonwebtoken exceljs
// Run:    node server.js
// Open:   http://localhost:3000/pages/login.html

const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/aas';
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
const EXCEL_FILE = path.join(__dirname, 'users.xlsx');

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true, default: '' },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true }
}, { timestamps: true });
const User = mongoose.model('User', userSchema);

const publicUser = u => ({ id: u._id, name: u.name, phone: u.phone, email: u.email });
const makeToken = u => jwt.sign({ id: u._id.toString() }, JWT_SECRET, { expiresIn: '7d' });

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  try {
    req.userId = jwt.verify(token, JWT_SECRET).id;
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in.' });
  }
}

// ---------- Excel export ----------
const COLUMNS = [
  { header: 'Name', key: 'name', width: 20 },
  { header: 'Phone', key: 'phone', width: 15 },
  { header: 'Email', key: 'email', width: 28 },
  { header: 'Date', key: 'date', width: 22 }
];

async function appendToExcel({ name, phone, email }) {
  const workbook = new ExcelJS.Workbook();
  let sheet;

  if (fs.existsSync(EXCEL_FILE)) {
    await workbook.xlsx.readFile(EXCEL_FILE);
    sheet = workbook.getWorksheet('Users');
  }
  if (!sheet) {
    sheet = workbook.addWorksheet('Users');
    sheet.columns = COLUMNS;
    sheet.getRow(1).font = { bold: true };
  }

  sheet.addRow({ name, phone, email, date: new Date().toLocaleString('en-IN') });
  await workbook.xlsx.writeFile(EXCEL_FILE);
}

// Writes one at a time, so two sign-ups at the same moment don't clash
let excelQueue = Promise.resolve();
function saveToExcel(details) {
  excelQueue = excelQueue
    .then(() => appendToExcel(details))
    .catch(err => console.error('Excel save failed (is users.xlsx open in Excel?):', err.message));
}

// ---------- Routes ----------
app.post('/api/auth/register', async (req, res) => {
  const { name = '', phone = '', email = '', password = '' } = req.body || {};
  if (!name.trim() || !email.trim() || password.length < 6) {
    return res.status(400).json({ error: 'Name, a valid e-mail and a 6+ character password are required.' });
  }
  try {
    const normalized = email.trim().toLowerCase();
    if (await User.findOne({ email: normalized })) {
      return res.status(409).json({ error: 'An account with this e-mail already exists. Please sign in.' });
    }
    const user = await User.create({
      name: name.trim(),
      phone: phone.trim(),
      email: normalized,
      passwordHash: await bcrypt.hash(password, 10)
    });

    saveToExcel({ name: user.name, phone: user.phone, email: user.email });

    res.status(201).json({ token: makeToken(user), user: publicUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    const ok = user && await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Wrong e-mail or password.' });
    res.json({ token: makeToken(user), user: publicUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(404).json({ error: 'Account not found.' });
  res.json({ user: publicUser(user) });
});

mongoose.connect(MONGODB_URI)
  .then(() => app.listen(PORT, () => console.log(`Running on http://localhost:${PORT}`)))
  .catch(err => { console.error('MongoDB connection failed:', err.message); process.exit(1); });