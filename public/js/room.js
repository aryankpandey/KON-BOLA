/**
 * room.js — Chat room logic
 * Handles Socket.IO connection, messaging, typing, members, and room management.
 */

const MAX_CHARS = 1000;
const TYPING_DEBOUNCE = 1500; // ms after last keystroke to fire typing-stop

let socket = null;
let roomCode = '';
let myAnonName = '';
let isOwner = false;
let roomName = '';
let allMembers = []; // [{ id, anonymous_name, member_user_id }]
let typingUsers = new Set();
let typingTimeout = null;
let isTyping = false;

// ── DOM refs ──────────────────────────────────────────────────
const $ = id => document.getElementById(id);

document.addEventListener('DOMContentLoaded', async () => {
  // Auth guard
  const token = await requireLogin();
  if (!token) return;

  // Parse room code from URL: /room/K8X4P2
  roomCode = window.location.pathname.split('/room/')[1]?.toUpperCase();
  if (!roomCode) {
    window.location.href = '/dashboard';
    return;
  }

  try {
    // Join via API first (validates membership)
    const joinData = await api('POST', `/api/rooms/${roomCode}/join`);
    myAnonName = joinData.anonymous_name;
    isOwner = false; // will be set after socket join-room response
    roomName = joinData.room.name || roomCode;

    // Update UI
    $('room-display-name').textContent = joinData.room.name || roomCode;

    // Load message history
    const histData = await api('GET', `/api/rooms/${roomCode}/messages`);
    renderHistory(histData.messages);

    // Connect socket
    connectSocket(token);

    // Show page
    $('room-loading').classList.add('hidden');
    $('room-page').classList.remove('hidden');

  } catch (err) {
    $('room-loading').innerHTML = `
      <span class="logo">KON-BOLA?</span>
      <p style="color:var(--red);margin-top:8px;">${err.message || 'Could not join room.'}</p>
      <a href="/dashboard" class="btn btn-secondary" style="margin-top:16px;">← Back to dashboard</a>
    `;
  }
});

// ── Socket connection ─────────────────────────────────────────
function connectSocket(token) {
  socket = io({ auth: { token } });

  socket.on('connect', () => {
    socket.emit('join-room', { roomCode });
  });

  socket.on('connect_error', err => {
    showToast('Connection error: ' + err.message, 'error');
  });

  socket.on('disconnect', () => {
    showToast('Disconnected. Reconnecting...', 'info');
  });

  socket.on('room-joined', ({ anonymous_name, is_owner, online }) => {
    myAnonName = anonymous_name;
    isOwner = is_owner;

    if (is_owner) {
      $('dd-close').classList.remove('hidden');
    }

    updateOnlineCount(online.length);
    updateOnlineSidebar(online);
  });

  socket.on('receive-message', msg => {
    appendMessage(msg, msg.sender_socket === socket.id);
  });

  socket.on('message-deleted', ({ message_id }) => {
    markDeleted(message_id);
  });

  socket.on('typing-start', ({ anonymous_name }) => {
    typingUsers.add(anonymous_name);
    renderTyping();
  });

  socket.on('typing-stop', ({ anonymous_name }) => {
    typingUsers.delete(anonymous_name);
    renderTyping();
  });

  socket.on('user-joined', ({ anonymous_name }) => {
    showSystemMsg(`${anonymous_name} joined the room.`);
  });

  socket.on('user-left', ({ anonymous_name }) => {
    typingUsers.delete(anonymous_name);
    renderTyping();
    showSystemMsg(`${anonymous_name} left the room.`);
  });

  socket.on('online-update', ({ count, members }) => {
    updateOnlineCount(count);
    updateOnlineSidebar(members);
  });

  socket.on('user-removed', ({ message }) => {
    alert(message);
    window.location.href = '/dashboard';
  });

  socket.on('room-closed', ({ message }) => {
    alert(message);
    window.location.href = '/dashboard';
  });

  socket.on('error-event', ({ message }) => {
    showToast(message, 'error');
  });
}

// ── Message rendering ─────────────────────────────────────────
function renderHistory(messages) {
  const container = $('messages-container');
  const empty = $('chat-empty');

  if (!messages.length) return;

  empty?.remove();

  messages.forEach(m => {
    const isMine = m.is_mine;
    appendMessage(
      {
        id: m.id,
        anonymous_name: m.anonymous_name,
        content: m.is_deleted ? null : m.content,
        created_at: m.created_at,
        is_deleted: m.is_deleted
      },
      isMine
    );
  });

  scrollToBottom();
}

function appendMessage(msg, isMine) {
  const container = $('messages-container');
  $('chat-empty')?.remove();

  const group = document.createElement('div');
  group.className = `msg-group ${isMine ? 'mine' : 'theirs'}`;
  group.dataset.msgId = msg.id;

  const header = document.createElement('div');
  header.className = 'msg-header';
  header.innerHTML = `
    <span class="msg-anon">${escapeHtml(msg.anonymous_name)}</span>
    <span class="msg-time">${formatTime(msg.created_at)}</span>
  `;

  const bubble = document.createElement('div');
  bubble.className = `msg-bubble${msg.is_deleted ? ' deleted' : ''}`;
  bubble.dataset.msgId = msg.id;

  if (msg.is_deleted) {
    bubble.textContent = 'Message deleted';
  } else {
    bubble.textContent = msg.content;
    // Delete button (shown on hover)
    if (isMine || isOwner) {
      const delBtn = document.createElement('button');
      delBtn.className = 'msg-delete-btn';
      delBtn.title = 'Delete message';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteMessage(msg.id);
      });
      bubble.appendChild(delBtn);
    }
  }

  group.appendChild(header);
  group.appendChild(bubble);
  container.appendChild(group);

  scrollToBottom();
}

function showSystemMsg(text) {
  const container = $('messages-container');
  const el = document.createElement('div');
  el.style.cssText = 'text-align:center;color:var(--text3);font-size:0.78rem;padding:6px 0;';
  el.textContent = text;
  container.appendChild(el);
  scrollToBottom();
}

function markDeleted(messageId) {
  const bubbles = document.querySelectorAll(`[data-msg-id="${messageId}"]`);
  bubbles.forEach(el => {
    if (el.classList.contains('msg-bubble')) {
      el.classList.add('deleted');
      el.innerHTML = 'Message deleted';
    }
  });
}

// ── Typing indicator ──────────────────────────────────────────
function renderTyping() {
  const bar = $('typing-bar');
  const text = $('typing-text');

  const others = [...typingUsers].filter(n => n !== myAnonName);

  if (others.length === 0) {
    bar.style.visibility = 'hidden';
    return;
  }

  bar.style.visibility = 'visible';

  if (others.length === 1) {
    text.textContent = `${others[0]} is typing...`;
  } else {
    text.textContent = `${others.length} people are typing...`;
  }
}

// ── Online members ────────────────────────────────────────────
function updateOnlineCount(count) {
  $('online-count-text').textContent = `${count} online`;
}

function updateOnlineSidebar(members) {
  const sidebar = $('sidebar-members');
  sidebar.innerHTML = members.map(m => {
    const isMe = m.anonymous_name === myAnonName;
    return `
      <div class="member-item" data-name="${escapeHtml(m.anonymous_name)}">
        <div class="member-dot"></div>
        <span class="member-name">${escapeHtml(m.anonymous_name)}</span>
        ${isMe ? '<span class="member-you-tag">you</span>' : ''}
      </div>
    `;
  }).join('');

  // If owner, add remove buttons (uses allMembers for member_user_id)
  if (isOwner && allMembers.length) {
    sidebar.querySelectorAll('.member-item').forEach(item => {
      const name = item.dataset.name;
      const member = allMembers.find(m => m.anonymous_name === name);
      if (member && name !== myAnonName) {
        const btn = document.createElement('button');
        btn.className = 'member-remove-btn';
        btn.title = 'Remove from room';
        btn.textContent = '✕';
        btn.addEventListener('click', () => removeMember(member.id));
        item.appendChild(btn);
      }
    });
  }
}

// ── Fetch members (for owner panel) ──────────────────────────
async function loadMembers() {
  try {
    const data = await api('GET', `/api/rooms/${roomCode}/members`);
    allMembers = data.members;
    return data.members;
  } catch {
    return [];
  }
}

// ── Message input ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const input = $('message-input');
  const sendBtn = $('send-btn');
  const charCount = $('char-count');

  if (!input) return;

  input.addEventListener('input', () => {
    const len = input.value.length;
    sendBtn.disabled = len === 0 || len > MAX_CHARS;

    // Auto-resize
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';

    // Char count
    if (len > MAX_CHARS * 0.8) {
      charCount.textContent = `${len} / ${MAX_CHARS}`;
      charCount.className = 'char-count' + (len > MAX_CHARS ? ' over' : ' warn');
    } else {
      charCount.textContent = '';
    }

    // Typing indicator
    if (socket && len > 0) {
      if (!isTyping) {
        isTyping = true;
        socket.emit('typing-start', { roomCode });
      }
      clearTimeout(typingTimeout);
      typingTimeout = setTimeout(() => {
        isTyping = false;
        socket.emit('typing-stop', { roomCode });
      }, TYPING_DEBOUNCE);
    }
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  sendBtn.addEventListener('click', sendMessage);
});

function sendMessage() {
  const input = $('message-input');
  const content = input.value.trim();
  if (!content || content.length > MAX_CHARS || !socket) return;

  socket.emit('send-message', { roomCode, content });

  input.value = '';
  input.style.height = 'auto';
  $('char-count').textContent = '';
  $('send-btn').disabled = true;

  // Stop typing
  if (isTyping) {
    isTyping = false;
    clearTimeout(typingTimeout);
    socket.emit('typing-stop', { roomCode });
  }
}

function deleteMessage(messageId) {
  if (!socket) return;
  socket.emit('delete-message', { roomCode, messageId });
}

async function removeMember(memberId) {
  if (!socket) return;
  if (!confirm('Remove this participant from the room?')) return;
  socket.emit('remove-member', { roomCode, memberId });
}

// ── Header menu ───────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const menuBtn = $('menu-btn');
  const dropdown = $('room-dropdown');

  menuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('hidden');
  });

  document.addEventListener('click', () => dropdown?.classList.add('hidden'));

  $('back-btn')?.addEventListener('click', () => {
    window.location.href = '/dashboard';
  });

  $('dd-room-info')?.addEventListener('click', () => {
    $('info-room-name').textContent = roomName || roomCode;
    $('info-room-code').textContent = roomCode;
    $('info-anon-name').textContent = myAnonName;
    $('info-modal').classList.remove('hidden');
  });

  $('dd-copy-code')?.addEventListener('click', () => {
    navigator.clipboard.writeText(roomCode)
      .then(() => showToast('✓ Room code copied!', 'success'))
      .catch(() => showToast('Copy failed.', 'error'));
  });

  $('dd-copy-link')?.addEventListener('click', () => {
    const link = `${window.location.origin}/join/${roomCode}`;
    navigator.clipboard.writeText(link)
      .then(() => showToast('✓ Invite link copied!', 'success'))
      .catch(() => showToast('Copy failed.', 'error'));
  });

  $('dd-members')?.addEventListener('click', async () => {
    await loadMembers();
    // The sidebar shows online members; if sidebar is hidden on mobile, toggle it
    const sidebar = $('room-sidebar');
    const overlay = $('sidebar-overlay');
    if (window.innerWidth <= 700) {
      sidebar.classList.toggle('open');
      overlay.classList.toggle('open');
    }
  });

  $('sidebar-overlay')?.addEventListener('click', () => {
    $('room-sidebar').classList.remove('open');
    $('sidebar-overlay').classList.remove('open');
  });

  // Leave room
  $('dd-leave')?.addEventListener('click', () => {
    $('leave-modal').classList.remove('hidden');
  });

  $('leave-cancel-btn')?.addEventListener('click', () => {
    $('leave-modal').classList.add('hidden');
  });

  $('leave-confirm-btn')?.addEventListener('click', async () => {
    try {
      await api('POST', `/api/rooms/${roomCode}/leave`);
      socket?.emit('leave-room', { roomCode });
      window.location.href = '/dashboard';
    } catch (err) {
      showToast(err.message, 'error');
      $('leave-modal').classList.add('hidden');
    }
  });

  // Close room
  $('dd-close')?.addEventListener('click', () => {
    $('close-modal').classList.remove('hidden');
  });

  $('close-cancel-btn')?.addEventListener('click', () => {
    $('close-modal').classList.add('hidden');
  });

  $('close-confirm-btn')?.addEventListener('click', () => {
    if (socket) socket.emit('close-room', { roomCode });
    $('close-modal').classList.add('hidden');
  });

  // Info modal
  $('info-close-btn')?.addEventListener('click', () => {
    $('info-modal').classList.add('hidden');
  });

  // Close modals on overlay click
  ['leave-modal', 'close-modal', 'info-modal'].forEach(id => {
    $(id)?.addEventListener('click', e => {
      if (e.target === $(id)) $(id).classList.add('hidden');
    });
  });
});

// ── Utilities ─────────────────────────────────────────────────
function scrollToBottom() {
  const c = $('messages-container');
  if (c) c.scrollTop = c.scrollHeight;
}

function formatTime(isoStr) {
  const d = new Date(isoStr);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
