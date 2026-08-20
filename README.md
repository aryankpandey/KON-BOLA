# KON-BOLA? 🔮

---
<img width="1917" height="908" alt="Screenshot 2026-08-20 210833" src="https://github.com/user-attachments/assets/6ff9fa50-b835-4574-abe8-cd5c49d43853" />

---

**Talk freely. Stay anonymous.**

KON-BOLA? is a pseudonymous realtime chat application. Users log in with real accounts, but inside chat rooms everyone appears as a randomly-assigned alias like `Anonymous #A7F2`. Your real identity is hidden from other participants — the server knows who you are, but the room doesn't.

---

## Features

- **Auth** — Sign up, log in, log out, session persistence across page refreshes
- **Rooms** — Create rooms with a unique 6-char code, shareable invite links, join by code or link
- **Anonymous identities** — Unique alias per room, different aliases across rooms
- **Realtime chat** — Instant messaging via Socket.IO, no page refresh needed
- **Typing indicator** — See when others are typing
- **Online count** — Live member count in the header
- **Member list** — Sidebar showing everyone currently online (by alias only)
- **Message deletion** — Delete your own messages; room owner can delete any message
- **Room ownership** — Owner can remove participants and close the room
- **Responsive UI** — Dark-first design, works on mobile, tablet, and desktop

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, Express.js |
| Realtime | Socket.IO |
| Auth | Supabase Auth |
| Database | Supabase PostgreSQL |

No React, no Next.js, no Redux. Small, readable, modifiable.

---

## Project Structure

```
KON-BOLA/
├── public/
│   ├── index.html        Landing page
│   ├── login.html
│   ├── signup.html
│   ├── dashboard.html
│   ├── room.html         Chat room
│   ├── join.html         Invite link handler
│   ├── css/
│   │   ├── global.css
│   │   ├── auth.css
│   │   ├── dashboard.css
│   │   └── room.css
│   └── js/
│       ├── auth.js       Supabase auth helpers + toast
│       ├── api.js        Fetch wrapper
│       ├── dashboard.js  Dashboard logic
│       └── room.js       Chat room logic
├── server/
│   ├── server.js         Express + Socket.IO entry point
│   ├── socket.js         All Socket.IO event handlers
│   ├── middleware/
│   │   └── auth.js       JWT verification middleware
│   └── routes/
│       ├── rooms.js      Room API routes
│       └── messages.js   Message API routes
├── supabase/
│   └── schema.sql        Database schema + RLS policies
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## Supabase Setup

1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Wait for the project to finish provisioning.
3. Go to **Settings → API** and copy:
   - `Project URL` → `SUPABASE_URL`
   - `anon public` key → `SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

---

## Database Setup

1. In your Supabase project, go to **SQL Editor**.
2. Open `supabase/schema.sql` from this project.
3. Paste the entire contents into the editor and click **Run**.

This creates:
- `profiles` table (linked to auth users)
- `rooms` table
- `room_members` table
- `messages` table
- All indexes and Row Level Security policies
- A trigger that auto-creates a profile on signup

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
PORT=3000
CLIENT_URL=http://localhost:3000
```

**Never commit `.env`.** The service role key must stay server-side only and is never sent to the browser.

---

## Installation

```bash
git clone https://github.com/yourname/kon-bola.git
cd kon-bola
npm install
```

---

## Running Locally

```bash
# Development (auto-restarts on file changes)
npm run dev

# Production
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

---

## How It Works — End to End

1. **User A** signs up and logs in
2. Clicks **Create Room** → gets code `K8X4P2`
3. Copies invite link: `http://localhost:3000/join/K8X4P2`
4. Sends link to **User B**
5. User B opens the link, logs in, clicks **Join Room**
6. Both land in the same chat room
7. User A sees themselves as `Anonymous #A7F2`, User B as `Anonymous #K91B`
8. Messages appear in realtime, typing indicators fire, online count updates

---

## API Reference

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/rooms` | Create a room |
| `GET` | `/api/rooms/:code` | Get room info |
| `POST` | `/api/rooms/:code/join` | Join a room |
| `POST` | `/api/rooms/:code/leave` | Leave a room |
| `DELETE` | `/api/rooms/:code` | Close a room (owner only) |
| `GET` | `/api/rooms/:code/members` | List room members |
| `DELETE` | `/api/rooms/:code/members/:id` | Remove a member (owner only) |
| `GET` | `/api/rooms/:code/messages` | Fetch last 50 messages |
| `DELETE` | `/api/messages/:id` | Soft-delete a message |

## Socket.IO Events

| Event | Direction | Description |
|---|---|---|
| `join-room` | Client → Server | Join a room channel |
| `room-joined` | Server → Client | Confirms join, sends anon name |
| `send-message` | Client → Server | Send a chat message |
| `receive-message` | Server → All | Broadcast a new message |
| `delete-message` | Client → Server | Request message deletion |
| `message-deleted` | Server → All | Notify of deletion |
| `typing-start` | Client → Server | User started typing |
| `typing-stop` | Client → Server | User stopped typing |
| `user-joined` | Server → Room | Announce new member |
| `user-left` | Server → Room | Announce member left |
| `online-update` | Server → Room | Updated online member list |
| `close-room` | Client → Server | Owner closes the room |
| `room-closed` | Server → All | Notify room was closed |
| `remove-member` | Client → Server | Owner removes a participant |
| `user-removed` | Server → Target | Notify the removed user |

---

## Deployment

The app is a standard Node.js server — deploy anywhere that supports persistent processes and WebSockets:

- **Railway** — `railway up`
- **Render** — Connect repo, set build command `npm install`, start command `npm start`
- **Fly.io** — `fly launch`
- **DigitalOcean App Platform** — Node.js app, auto-detected

Set your environment variables in the hosting dashboard. Update `CLIENT_URL` to your production domain.

> **Note:** Serverless platforms (Vercel, Netlify Functions) do **not** support persistent WebSocket connections. Use a server-based platform.

---

## Security Notes

- The `SUPABASE_SERVICE_ROLE_KEY` is **never sent to the browser** — only the public anon key is injected into pages
- All API routes verify the JWT before doing anything
- Room ownership, membership, and message ownership are verified server-side — the client cannot spoof these
- Row Level Security is enabled on all tables as a second layer of defense
- Messages are capped at 1,000 characters; empty messages are rejected
- Rate limiting is applied to all `/api` routes (100 req/min per IP)
- Anonymous names are generated server-side — clients cannot choose their own

---

## Future Improvements

- Message reactions (emoji)
- Read receipts
- Paginated message history (load older messages on scroll)
- Room expiry (auto-close after N hours of inactivity)
- Optional room passwords
- Image sharing
- Email verification on signup
- Admin dashboard for moderation
