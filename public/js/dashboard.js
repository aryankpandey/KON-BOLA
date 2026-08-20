/**
 * dashboard.js — Dashboard logic: create room, join room, list rooms.
 */

document.addEventListener('DOMContentLoaded', async () => {
  // Auth guard
  const token = await requireLogin();
  if (!token) return;

  const session = getStoredSession();
  const email = session?.user?.email || '';

  // Show user info
  document.getElementById('user-email').textContent = email;
  document.getElementById('user-avatar').textContent = email.charAt(0).toUpperCase();

  // Logout
  document.getElementById('logout-btn').addEventListener('click', signOut);

  // Load rooms from localStorage (recently visited)
  renderRooms();

  // ── Create Room ─────────────────────────────────────────────
  let createdRoomCode = '';

  document.getElementById('create-room-btn').addEventListener('click', () => {
    document.getElementById('create-modal').classList.remove('hidden');
    document.getElementById('create-step-1').classList.remove('hidden');
    document.getElementById('create-step-2').classList.add('hidden');
    document.getElementById('room-name-input').value = '';
    document.getElementById('room-name-input').focus();
  });

  document.getElementById('create-cancel-btn').addEventListener('click', () => {
    document.getElementById('create-modal').classList.add('hidden');
  });

  document.getElementById('create-submit-btn').addEventListener('click', async () => {
    const btn = document.getElementById('create-submit-btn');
    const name = document.getElementById('room-name-input').value.trim();

    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Creating...';

    try {
      const data = await api('POST', '/api/rooms', { name });
      createdRoomCode = data.room.code;

      // Store in local recent rooms
      saveRoom({ code: data.room.code, name: data.room.name || 'Untitled room' });

      // Show step 2
      document.getElementById('create-step-1').classList.add('hidden');
      document.getElementById('create-step-2').classList.remove('hidden');
      document.getElementById('created-room-code').textContent = data.room.code;
      document.getElementById('created-room-name').textContent = data.room.name || 'Untitled room';

      renderRooms();
    } catch (err) {
      showToast(err.message || 'Failed to create room.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create room';
    }
  });

  document.getElementById('copy-code-btn').addEventListener('click', () => {
    copyToClipboard(createdRoomCode, '✓ Room code copied!');
  });

  document.getElementById('copy-link-btn').addEventListener('click', () => {
    const link = `${window.location.origin}/join/${createdRoomCode}`;
    copyToClipboard(link, '✓ Invite link copied!');
  });

  document.getElementById('enter-room-btn').addEventListener('click', () => {
    window.location.href = `/room/${createdRoomCode}`;
  });

  // Enter on room name input
  document.getElementById('room-name-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('create-submit-btn').click();
  });

  // Close create modal on overlay click
  document.getElementById('create-modal').addEventListener('click', e => {
    if (e.target === document.getElementById('create-modal')) {
      document.getElementById('create-modal').classList.add('hidden');
    }
  });

  // ── Join Room ────────────────────────────────────────────────
  document.getElementById('join-room-btn').addEventListener('click', () => {
    document.getElementById('join-modal').classList.remove('hidden');
    document.getElementById('join-code-input').value = '';
    document.getElementById('join-error').classList.add('hidden');
    document.getElementById('join-code-input').focus();
  });

  document.getElementById('join-cancel-btn').addEventListener('click', () => {
    document.getElementById('join-modal').classList.add('hidden');
  });

  document.getElementById('join-submit-btn').addEventListener('click', async () => {
    const btn = document.getElementById('join-submit-btn');
    const code = document.getElementById('join-code-input').value.trim().toUpperCase();
    const errBox = document.getElementById('join-error');

    if (!code || code.length < 6) {
      errBox.textContent = 'Please enter a valid 6-character room code.';
      errBox.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Joining...';
    errBox.classList.add('hidden');

    try {
      const data = await api('POST', `/api/rooms/${code}/join`);
      saveRoom({ code: data.room.code, name: data.room.name || 'Untitled room' });
      window.location.href = `/room/${code}`;
    } catch (err) {
      errBox.textContent = err.message || 'Failed to join room.';
      errBox.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = 'Join room';
    }
  });

  document.getElementById('join-code-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('join-submit-btn').click();
  });

  document.getElementById('join-modal').addEventListener('click', e => {
    if (e.target === document.getElementById('join-modal')) {
      document.getElementById('join-modal').classList.add('hidden');
    }
  });
});

// ── Local room history ─────────────────────────────────────────
function getSavedRooms() {
  try {
    return JSON.parse(localStorage.getItem('konbola-rooms') || '[]');
  } catch {
    return [];
  }
}

function saveRoom(room) {
  let rooms = getSavedRooms();
  // Remove duplicate
  rooms = rooms.filter(r => r.code !== room.code);
  rooms.unshift(room);
  // Keep last 10
  rooms = rooms.slice(0, 10);
  localStorage.setItem('konbola-rooms', JSON.stringify(rooms));
}

function renderRooms() {
  const list = document.getElementById('rooms-list');
  const rooms = getSavedRooms();

  if (rooms.length === 0) {
    list.innerHTML = `
      <div class="rooms-empty">
        <div class="empty-icon">💬</div>
        <p>No rooms yet. Create one to get started.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = rooms.map(r => `
    <div class="room-item">
      <div class="room-item-info">
        <div class="room-item-name">${escapeHtml(r.name || 'Untitled room')}</div>
        <div class="room-item-code">Code: ${r.code}</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="window.location.href='/room/${r.code}'">Open →</button>
    </div>
  `).join('');
}

// ── Utilities ─────────────────────────────────────────────────
function copyToClipboard(text, successMsg) {
  navigator.clipboard.writeText(text)
    .then(() => showToast(successMsg, 'success'))
    .catch(() => showToast('Copy failed — please copy manually.', 'error'));
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
