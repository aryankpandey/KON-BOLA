const { createClient } = require('@supabase/supabase-js');

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const MAX_MESSAGE_LENGTH = 1000;

// Track who is online per room: roomCode → Set of { socketId, userId, anonName }
const roomOnline = new Map();

function initSocket(io) {
  // Middleware: authenticate every socket connection via JWT
  io.use(async (socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Authentication required'));

    try {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (error || !data.user) return next(new Error('Invalid token'));
      socket.userId = data.user.id;
      next();
    } catch {
      next(new Error('Auth failed'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id} (user: ${socket.userId})`);

    // ── join-room ────────────────────────────────────────────────────────────
    socket.on('join-room', async ({ roomCode }) => {
      if (!roomCode) return;

      try {
        // Verify room exists and is active
        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, code, name, owner_id, is_active')
          .eq('code', roomCode.toUpperCase())
          .single();

        if (!room || !room.is_active) {
          socket.emit('error-event', { message: 'Room not found or inactive.' });
          return;
        }

        // Verify membership
        const { data: member } = await supabaseAdmin
          .from('room_members')
          .select('anonymous_name')
          .eq('room_id', room.id)
          .eq('user_id', socket.userId)
          .single();

        if (!member) {
          socket.emit('error-event', { message: 'You are not a member of this room.' });
          return;
        }

        // Leave any previous room
        const prevRoom = socket.currentRoom;
        if (prevRoom && prevRoom !== roomCode) {
          leaveRoom(socket, prevRoom, io);
        }

        socket.join(roomCode);
        socket.currentRoom = roomCode;
        socket.anonName = member.anonymous_name;
        socket.roomOwnerId = room.owner_id;

        // Track online users
        if (!roomOnline.has(roomCode)) roomOnline.set(roomCode, new Map());
        roomOnline.get(roomCode).set(socket.userId, {
          socketId: socket.id,
          anonName: member.anonymous_name
        });

        const onlineList = getOnlineList(roomCode);

        // Notify all room members
        io.to(roomCode).emit('online-update', { count: onlineList.length, members: onlineList });
        socket.to(roomCode).emit('user-joined', { anonymous_name: member.anonymous_name });

        socket.emit('room-joined', {
          roomCode,
          roomName: room.name,
          anonymous_name: member.anonymous_name,
          is_owner: room.owner_id === socket.userId,
          online: onlineList
        });

      } catch (err) {
        console.error('join-room error:', err.message);
        socket.emit('error-event', { message: 'Failed to join room.' });
      }
    });

    // ── send-message ─────────────────────────────────────────────────────────
    socket.on('send-message', async ({ roomCode, content }) => {
      if (!roomCode || !content) return;
      if (typeof content !== 'string') return;

      const trimmed = content.trim();
      if (!trimmed) return;
      if (trimmed.length > MAX_MESSAGE_LENGTH) {
        socket.emit('error-event', { message: `Message too long (max ${MAX_MESSAGE_LENGTH} chars).` });
        return;
      }

      try {
        // Verify room and membership
        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, is_active, owner_id')
          .eq('code', roomCode.toUpperCase())
          .single();

        if (!room || !room.is_active) {
          socket.emit('error-event', { message: 'Room not found or inactive.' });
          return;
        }

        const { data: member } = await supabaseAdmin
          .from('room_members')
          .select('anonymous_name')
          .eq('room_id', room.id)
          .eq('user_id', socket.userId)
          .single();

        if (!member) {
          socket.emit('error-event', { message: 'Not a member of this room.' });
          return;
        }

        // Persist the message
        const { data: message, error } = await supabaseAdmin
          .from('messages')
          .insert({
            room_id: room.id,
            user_id: socket.userId,
            anonymous_name: member.anonymous_name,
            content: trimmed
          })
          .select('id, anonymous_name, content, created_at')
          .single();

        if (error) throw error;

        // Broadcast to all room members
        io.to(roomCode).emit('receive-message', {
          id: message.id,
          anonymous_name: message.anonymous_name,
          content: message.content,
          created_at: message.created_at,
          is_deleted: false,
          sender_socket: socket.id // lets the sender know which messages are theirs
        });

      } catch (err) {
        console.error('send-message error:', err.message);
        socket.emit('error-event', { message: 'Failed to send message.' });
      }
    });

    // ── message-deleted ───────────────────────────────────────────────────────
    socket.on('delete-message', async ({ roomCode, messageId }) => {
      if (!roomCode || !messageId) return;

      try {
        const { data: message } = await supabaseAdmin
          .from('messages')
          .select('id, user_id, room_id, deleted_at')
          .eq('id', messageId)
          .single();

        if (!message || message.deleted_at) return;

        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, owner_id')
          .eq('code', roomCode.toUpperCase())
          .single();

        const isOwner = room && room.owner_id === socket.userId;
        const isAuthor = message.user_id === socket.userId;

        if (!isOwner && !isAuthor) {
          socket.emit('error-event', { message: 'Cannot delete this message.' });
          return;
        }

        await supabaseAdmin
          .from('messages')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', messageId);

        io.to(roomCode).emit('message-deleted', { message_id: messageId });

      } catch (err) {
        console.error('delete-message error:', err.message);
      }
    });

    // ── typing indicators ─────────────────────────────────────────────────────
    socket.on('typing-start', ({ roomCode }) => {
      if (!roomCode || !socket.anonName) return;
      socket.to(roomCode).emit('typing-start', { anonymous_name: socket.anonName });
    });

    socket.on('typing-stop', ({ roomCode }) => {
      if (!roomCode || !socket.anonName) return;
      socket.to(roomCode).emit('typing-stop', { anonymous_name: socket.anonName });
    });

    // ── leave-room ────────────────────────────────────────────────────────────
    socket.on('leave-room', ({ roomCode }) => {
      leaveRoom(socket, roomCode, io);
    });

    // ── close-room ────────────────────────────────────────────────────────────
    socket.on('close-room', async ({ roomCode }) => {
      if (!roomCode) return;

      try {
        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, owner_id')
          .eq('code', roomCode.toUpperCase())
          .single();

        if (!room || room.owner_id !== socket.userId) {
          socket.emit('error-event', { message: 'Only the room owner can close this room.' });
          return;
        }

        await supabaseAdmin
          .from('rooms')
          .update({ is_active: false })
          .eq('id', room.id);

        io.to(roomCode).emit('room-closed', { message: 'This room has been closed by the owner.' });

        // Clear online tracking for this room
        roomOnline.delete(roomCode);

      } catch (err) {
        console.error('close-room error:', err.message);
      }
    });

    // ── remove-member (owner action) ──────────────────────────────────────────
    socket.on('remove-member', async ({ roomCode, memberId }) => {
      if (!roomCode || !memberId) return;

      try {
        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, owner_id')
          .eq('code', roomCode.toUpperCase())
          .single();

        if (!room || room.owner_id !== socket.userId) {
          socket.emit('error-event', { message: 'Only the room owner can remove members.' });
          return;
        }

        const { data: member } = await supabaseAdmin
          .from('room_members')
          .select('id, user_id, anonymous_name')
          .eq('id', memberId)
          .eq('room_id', room.id)
          .single();

        if (!member) {
          socket.emit('error-event', { message: 'Member not found.' });
          return;
        }

        if (member.user_id === socket.userId) {
          socket.emit('error-event', { message: 'Cannot remove yourself.' });
          return;
        }

        await supabaseAdmin.from('room_members').delete().eq('id', memberId);

        // Disconnect the removed user's socket
        const onlineMap = roomOnline.get(roomCode);
        if (onlineMap && onlineMap.has(member.user_id)) {
          const { socketId } = onlineMap.get(member.user_id);
          const targetSocket = io.sockets.sockets.get(socketId);
          if (targetSocket) {
            targetSocket.emit('user-removed', { message: 'You have been removed from this room.' });
            targetSocket.leave(roomCode);
          }
          onlineMap.delete(member.user_id);
        }

        const onlineList = getOnlineList(roomCode);
        io.to(roomCode).emit('online-update', { count: onlineList.length, members: onlineList });
        io.to(roomCode).emit('user-left', { anonymous_name: member.anonymous_name });

      } catch (err) {
        console.error('remove-member error:', err.message);
      }
    });

    // ── disconnect ────────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      if (socket.currentRoom) {
        leaveRoom(socket, socket.currentRoom, io);
      }
      console.log(`Socket disconnected: ${socket.id}`);
    });
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function leaveRoom(socket, roomCode, io) {
  socket.leave(roomCode);

  const onlineMap = roomOnline.get(roomCode);
  if (onlineMap) {
    onlineMap.delete(socket.userId);
    if (onlineMap.size === 0) roomOnline.delete(roomCode);
  }

  if (socket.anonName) {
    socket.to(roomCode).emit('user-left', { anonymous_name: socket.anonName });
  }

  const onlineList = getOnlineList(roomCode);
  io.to(roomCode).emit('online-update', { count: onlineList.length, members: onlineList });
}

function getOnlineList(roomCode) {
  const onlineMap = roomOnline.get(roomCode);
  if (!onlineMap) return [];
  return Array.from(onlineMap.values()).map(u => ({ anonymous_name: u.anonName }));
}

module.exports = { initSocket };
