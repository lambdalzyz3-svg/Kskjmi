const cardColors = ['#E8E4FF', '#FFF0E8', '#E8F5FF', '#F0E8FF', '#FFF8E8'];
const darkCard = '#2A2438';
const MAX_UNDO = 100;
const WORDS_PER_CHUNK = 500;

let notes = [];
let currentNote = null;
let chunks = [];
let fontSize = 16;
let undoStack = [];
let redoStack = [];
let isUndoing = false;
let saveTimeout = null;

// ========== التخزين ==========
function loadNotes() {
  const data = localStorage.getItem(STORAGE_KEY);
  notes = data ? JSON.parse(data) : [];
  notes.sort((a, b) => b.lastModified - a.lastModified);
}

function saveNotes() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

// ========== تقسيم النص ==========
function splitIntoChunks(text) {
  if (!text || !text.trim()) return [''];
  const words = text.trim().split(/\s+/);
  const result = [];
  let current = [];
  for (const word of words) {
    current.push(word);
    if (current.length >= WORDS_PER_CHUNK) {
      result.push(current.join(' '));
      current = [];
    }
  }
  if (current.length) result.push(current.join(' '));
  return result.length ? result : [''];
}

function getFullContent() {
  return chunks.join(' ').trim();
}

// ========== الشاشة الرئيسية ==========
function renderHome() {
  const list = document.getElementById('notesList');
  const empty = document.getElementById('emptyMessage');
  const query = document.getElementById('searchInput').value.trim().toLowerCase();

  const filtered = query
    ? notes.filter(n => (n.title || '').toLowerCase().includes(query))
    : notes;

  list.innerHTML = '';
  if (filtered.length === 0) {
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
    filtered.forEach((note, i) => {
      const card = document.createElement('div');
      card.className = 'note-card';
      const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      card.style.background = isDark ? darkCard : cardColors[i % cardColors.length];
      card.innerHTML = `
        <h3>${note.title || 'بدون عنوان'}</h3>
        <div class="date">آخر تعديل: ${formatDate(note.lastModified)}</div>
      `;
      card.onclick = () => openEditor(note.id);
      card.oncontextmenu = (e) => {
        e.preventDefault();
        if (confirm('هل أنت متأكد من حذف هذه الملاحظة؟')) {
          deleteNote(note.id);
        }
      };
      list.appendChild(card);
    });
  }
}

function formatDate(ts) {
  return new Date(ts).toLocaleString('ar');
}

function deleteNote(id) {
  notes = notes.filter(n => n.id !== id);
  saveNotes();
  renderHome();
}

// ========== المحرر ==========
function openEditor(id) {
  currentNote = notes.find(n => n.id === id);
  if (!currentNote) return;

  document.getElementById('homeScreen').style.display = 'none';
  document.getElementById('editorScreen').style.display = 'block';

  document.getElementById('titleInput').value = currentNote.title || '';
  fontSize = currentNote.fontSize || 16;

  chunks = splitIntoChunks(currentNote.content || '');
  renderChunks();

  undoStack = [{ title: currentNote.title || '', content: currentNote.content || '' }];
  redoStack = [];
  updateUndoButtons();
}

function renderChunks() {
  const container = document.getElementById('chunksContainer');
  container.innerHTML = '';
  chunks.forEach((text, index) => {
    const div = document.createElement('div');
    div.className = 'chunk';
    div.contentEditable = true;
    div.textContent = text;
    div.style.fontSize = fontSize + 'px';
    div.dataset.index = index;

    div.addEventListener('input', () => onChunkInput(index, div));
    div.addEventListener('keydown', (e) => onChunkKey(e, index, div));
    container.appendChild(div);
  });
}

function onChunkInput(index, el) {
  if (isUndoing) return;
  chunks[index] = el.textContent;

  // إذا كان التغيير كبير (لصق) أعد التقسيم
  const full = getFullContent();
  const newChunks = splitIntoChunks(full);
  if (newChunks.length !== chunks.length || Math.abs(el.textContent.length - (chunks[index] || '').length) > 300) {
    chunks = newChunks;
    renderChunks();
  }

  scheduleSave();
  pushUndoState();
}

function onChunkKey(e, index, el) {
  // حذف في بداية الجزء → دمج مع السابق
  if (e.key === 'Backspace' && el.selectionStart === 0 && index > 0) {
    e.preventDefault();
    const prev = chunks[index - 1];
    chunks[index - 1] = prev + chunks[index];
    chunks.splice(index, 1);
    renderChunks();
    scheduleSave();
    pushUndoState();
  }
}

function pushUndoState() {
  if (isUndoing) return;
  const state = {
    title: document.getElementById('titleInput').value,
    content: getFullContent()
  };
  const last = undoStack[undoStack.length - 1];
  if (!last || last.title !== state.title || last.content !== state.content) {
    undoStack.push(state);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }
}

function undo() {
  if (undoStack.length <= 1) return;
  const current = undoStack.pop();
  redoStack.push(current);
  const prev = undoStack[undoStack.length - 1];
  applyState(prev);
  updateUndoButtons();
}

function redo() {
  if (!redoStack.length) return;
  const next = redoStack.pop();
  undoStack.push(next);
  applyState(next);
  updateUndoButtons();
}

function applyState(state) {
  isUndoing = true;
  document.getElementById('titleInput').value = state.title;
  chunks = splitIntoChunks(state.content);
  renderChunks();
  isUndoing = false;
  scheduleSave();
}

function updateUndoButtons() {
  document.getElementById('undoBtn').disabled = undoStack.length <= 1;
  document.getElementById('redoBtn').disabled = redoStack.length === 0;
}

function scheduleSave() {
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(saveCurrentNote, 400);
}

function saveCurrentNote() {
  if (!currentNote) return;
  currentNote.title = document.getElementById('titleInput').value;
  currentNote.content = getFullContent();
  currentNote.fontSize = fontSize;
  currentNote.lastModified = Date.now();
  saveNotes();
}

// ========== التكبير بالإصبعين / العجلة ==========
let lastDist = 0;
document.getElementById('chunksContainer').addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    lastDist = getDist(e.touches);
  }
}, { passive: true });

document.getElementById('chunksContainer').addEventListener('touchmove', (e) => {
  if (e.touches.length === 2) {
    e.preventDefault();
    const dist = getDist(e.touches);
    if (lastDist) {
      const scale = dist / lastDist;
      fontSize = Math.min(48, Math.max(10, fontSize * scale));
      document.querySelectorAll('.chunk').forEach(c => c.style.fontSize = fontSize + 'px');
      if (currentNote) currentNote.fontSize = fontSize;
    }
    lastDist = dist;
  }
}, { passive: false });

document.addEventListener('wheel', (e) => {
  if (e.ctrlKey && document.getElementById('editorScreen').style.display !== 'none') {
    e.preventDefault();
    fontSize = Math.min(48, Math.max(10, fontSize + (e.deltaY > 0 ? -1 : 1)));
    document.querySelectorAll('.chunk').forEach(c => c.style.fontSize = fontSize + 'px');
    if (currentNote) currentNote.fontSize = fontSize;
  }
}, { passive: false });

function getDist(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

// ========== الأحداث ==========
document.getElementById('addBtn').onclick = () => {
  const note = {
    id: generateId(),
    title: '',
    content: '',
    lastModified: Date.now(),
    fontSize: 16
  };
  notes.unshift(note);
  saveNotes();
  openEditor(note.id);
};

document.getElementById('backBtn').onclick = () => {
  saveCurrentNote();
  document.getElementById('editorScreen').style.display = 'none';
  document.getElementById('homeScreen').style.display = 'block';
  renderHome();
};

document.getElementById('undoBtn').onclick = undo;
document.getElementById('redoBtn').onclick = redo;

document.getElementById('titleInput').addEventListener('input', () => {
  if (!isUndoing) {
    pushUndoState();
    scheduleSave();
  }
});

document.getElementById('searchInput').addEventListener('input', renderHome);

window.addEventListener('beforeunload', saveCurrentNote);

// البداية
loadNotes();
renderHome();
