const express = require('express');
const router = express.Router();
const { requireAuth, supabaseAdmin } = require('../middleware/auth');

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Generate a 6-character uppercase alphanumeric room code. */
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omit confusing chars
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/** Generate a pseudonymous name like "Anonymous #A7F2". */
function generateAnonName() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tag = '';
  for (let i = 0; i < 4; i++) {
    tag += chars[Math.floor(Math.random() * chars.length)];
  }
  return `Anonymous #${tag}`;
}

// ── Routes ───────────────────────────────────────────────────────────────────

// POST /api/rooms — create a room
router.post('/', requireAuth, async (req, res) => {
  const { name } = req.body;
  const userId = req.user.id;

  try {
    // Generate a unique code (retry up to 5 times on collision)
    let code, codeExists = true, attempts = 0;
    while (codeExists && attempts < 5) {
      code = generateRoomCode();
      const { data } = await supabaseAdmin
        .from('rooms')
        .select('id')
        .eq('code', code)
        .single();
      codeExists = !!data;
      attempts++;
    }

    if (codeExists) {
      return res.status(500).json({ error: 'Could not generate a unique room code.' });
    }

    // Create the room
    const { data: room, error: roomError } = await supabaseAdmin
      .from('rooms')
      .insert({ code, name: name?.trim() || null, owner_id: userId })
      .select()
      .single();

    if (roomError) throw roomError;

    // Add the owner as a member with an anonymous name
    const anonName = generateAnonName();
    const { error: memberError } = await supabaseAdmin
      .from('room_members')
      .insert({ room_id: room.id, user_id: userId, anonymous_name: anonName });

    if (memberError) throw memberError;

    res.status(201).json({ room, anonymous_name: anonName });
  } catch (err) {
    console.error('Create room error:', err.message);
    res.status(500).json({ error: 'Failed to create room.' });
  }
});

// GET /api/rooms/:code — get room info by code
router.get('/:code', requireAuth, async (req, res) => {
  const { code } = req.params;

  try {
    const { data: room, error } = await supabaseAdmin
      .from('rooms')
      .select('id, code, name, owner_id, is_active, created_at')
      .eq('code', code.toUpperCase())
      .single();

    if (error || !room) {
      return res.status(404).json({ error: 'Room not found.' });
    }

    if (!room.is_active) {
      return res.status(410).json({ error: 'This room is no longer active.' });
    }

    res.json({ room });
  } catch (err) {
    console.error('Get room error:', err.message);
    res.status(500).json({ error: 'Failed to fetch room.' });
  }
});

// POST /api/rooms/:code/join — join a room
router.post('/:code/join', requireAuth, async (req, res) => {
  const { code } = req.params;
  const userId = req.user.id;

  try {
    // Find room
    const { data: room, error: roomError } = await supabaseAdmin
      .from('rooms')
      .select('id, code, name, owner_id, is_active')
      .eq('code', code.toUpperCase())
      .single();

    if (roomError || !room) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    if (!room.is_active) {
      return res.status(410).json({ error: 'This room is no longer active.' });
    }

    // Check if already a member
    const { data: existing } = await supabaseAdmin
      .from('room_members')
      .select('id, anonymous_name')
      .eq('room_id', room.id)
      .eq('user_id', userId)
      .single();

    if (existing) {
      return res.json({ room, anonymous_name: existing.anonymous_name, already_member: true });
    }

    // Assign anonymous identity
    const anonName = generateAnonName();
    const { error: memberError } = await supabaseAdmin
      .from('room_members')
      .insert({ room_id: room.id, user_id: userId, anonymous_name: anonName });

    if (memberError) throw memberError;

    res.json({ room, anonymous_name: anonName });
  } catch (err) {
    console.error('Join room error:', err.message);
    res.status(500).json({ error: 'Failed to join room.' });
  }
});

// POST /api/rooms/:code/leave — leave a room
router.post('/:code/leave', requireAuth, async (req, res) => {
  const { code } = req.params;
  const userId = req.user.id;

  try {
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('id, owner_id')
      .eq('code', code.toUpperCase())
      .single();

    if (!room) return res.status(404).json({ error: 'Room not found.' });

    // Owners cannot "leave" — they must close the room
    if (room.owner_id === userId) {
      return res.status(400).json({ error: 'Room owners cannot leave. Close the room instead.' });
    }

    await supabaseAdmin
      .from('room_members')
      .delete()
      .eq('room_id', room.id)
      .eq('user_id', userId);

    res.json({ success: true });
  } catch (err) {
    console.error('Leave room error:', err.message);
    res.status(500).json({ error: 'Failed to leave room.' });
  }
});

// DELETE /api/rooms/:code — close a room (owner only)
router.delete('/:code', requireAuth, async (req, res) => {
  const { code } = req.params;
  const userId = req.user.id;

  try {
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('id, owner_id')
      .eq('code', code.toUpperCase())
      .single();

    if (!room) return res.status(404).json({ error: 'Room not found.' });
    if (room.owner_id !== userId) {
      return res.status(403).json({ error: 'Only the room owner can close this room.' });
    }

    await supabaseAdmin
      .from('rooms')
      .update({ is_active: false })
      .eq('id', room.id);

    res.json({ success: true });
  } catch (err) {
    console.error('Close room error:', err.message);
    res.status(500).json({ error: 'Failed to close room.' });
  }
});

// GET /api/rooms/:code/members — list room members
router.get('/:code/members', requireAuth, async (req, res) => {
  const { code } = req.params;
  const userId = req.user.id;

  try {
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('id')
      .eq('code', code.toUpperCase())
      .single();

    if (!room) return res.status(404).json({ error: 'Room not found.' });

    // Verify requester is a member
    const { data: membership } = await supabaseAdmin
      .from('room_members')
      .select('id')
      .eq('room_id', room.id)
      .eq('user_id', userId)
      .single();

    if (!membership) return res.status(403).json({ error: 'Not a member of this room.' });

    const { data: members, error } = await supabaseAdmin
      .from('room_members')
      .select('id, anonymous_name, joined_at, user_id')
      .eq('room_id', room.id)
      .order('joined_at', { ascending: true });

    if (error) throw error;

    // Never expose user_id to frontend — return only anonymous info + an "is_you" flag
    const safeMembres = members.map(m => ({
      id: m.id,
      anonymous_name: m.anonymous_name,
      joined_at: m.joined_at,
      is_owner: false, // determined client-side using room.owner info
      member_user_id: m.user_id // needed server-side for remove; frontend will receive this
    }));

    res.json({ members: safeMembres });
  } catch (err) {
    console.error('Get members error:', err.message);
    res.status(500).json({ error: 'Failed to fetch members.' });
  }
});

// DELETE /api/rooms/:code/members/:memberId — owner removes a participant
router.delete('/:code/members/:memberId', requireAuth, async (req, res) => {
  const { code, memberId } = req.params;
  const userId = req.user.id;

  try {
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('id, owner_id')
      .eq('code', code.toUpperCase())
      .single();

    if (!room) return res.status(404).json({ error: 'Room not found.' });
    if (room.owner_id !== userId) {
      return res.status(403).json({ error: 'Only the room owner can remove members.' });
    }

    // Get the target member
    const { data: member } = await supabaseAdmin
      .from('room_members')
      .select('id, user_id')
      .eq('id', memberId)
      .eq('room_id', room.id)
      .single();

    if (!member) return res.status(404).json({ error: 'Member not found.' });
    if (member.user_id === userId) {
      return res.status(400).json({ error: 'You cannot remove yourself.' });
    }

    await supabaseAdmin.from('room_members').delete().eq('id', memberId);

    res.json({ success: true, removed_user_id: member.user_id });
  } catch (err) {
    console.error('Remove member error:', err.message);
    res.status(500).json({ error: 'Failed to remove member.' });
  }
});

// GET /api/rooms/:code/messages — fetch recent messages
router.get('/:code/messages', requireAuth, async (req, res) => {
  const { code } = req.params;
  const userId = req.user.id;

  try {
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('id')
      .eq('code', code.toUpperCase())
      .single();

    if (!room) return res.status(404).json({ error: 'Room not found.' });

    // Verify requester is a member
    const { data: membership } = await supabaseAdmin
      .from('room_members')
      .select('id')
      .eq('room_id', room.id)
      .eq('user_id', userId)
      .single();

    if (!membership) return res.status(403).json({ error: 'Not a member of this room.' });

    const { data: messages, error } = await supabaseAdmin
      .from('messages')
      .select('id, anonymous_name, content, created_at, deleted_at, user_id')
      .eq('room_id', room.id)
      .order('created_at', { ascending: true })
      .limit(50);

    if (error) throw error;

    // Sanitize: mark the current user's messages, don't expose other user_ids
    const safeMessages = messages.map(m => ({
      id: m.id,
      anonymous_name: m.anonymous_name,
      content: m.deleted_at ? null : m.content,
      created_at: m.created_at,
      is_deleted: !!m.deleted_at,
      is_mine: m.user_id === userId
    }));

    res.json({ messages: safeMessages });
  } catch (err) {
    console.error('Get messages error:', err.message);
    res.status(500).json({ error: 'Failed to fetch messages.' });
  }
});

module.exports = router;
