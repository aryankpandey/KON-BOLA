const express = require('express');
const router = express.Router();
const { requireAuth, supabaseAdmin } = require('../middleware/auth');

// DELETE /api/messages/:id — soft-delete a message
router.delete('/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  try {
    // Fetch the message
    const { data: message, error: msgError } = await supabaseAdmin
      .from('messages')
      .select('id, user_id, room_id, deleted_at')
      .eq('id', id)
      .single();

    if (msgError || !message) {
      return res.status(404).json({ error: 'Message not found.' });
    }

    if (message.deleted_at) {
      return res.status(400).json({ error: 'Message already deleted.' });
    }

    // Check if user is the message author or the room owner
    const { data: room } = await supabaseAdmin
      .from('rooms')
      .select('owner_id')
      .eq('id', message.room_id)
      .single();

    const isOwner = room && room.owner_id === userId;
    const isAuthor = message.user_id === userId;

    if (!isOwner && !isAuthor) {
      return res.status(403).json({ error: 'You cannot delete this message.' });
    }

    await supabaseAdmin
      .from('messages')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);

    res.json({ success: true, message_id: id });
  } catch (err) {
    console.error('Delete message error:', err.message);
    res.status(500).json({ error: 'Failed to delete message.' });
  }
});

module.exports = router;
