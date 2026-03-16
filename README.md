# Agilysys Internal Forum

A modern internal team forum and innovation platform for Agilysys. Built to encourage collaboration, idea sharing, and product innovation for all team members.

## Features

- **Agilysys-branded authentication** - Secure login/signup
- **Role-based access** - Admin and Member roles
- **Post ideas** - Product improvements, AI learning, internal discussions
- **Anonymous posting** - Safe space for introverts and candid feedback
- **Upvoting** - Surface the best ideas through community votes
- **Threaded comments** - Rich discussions with nested replies
- **Channels** - Organized topic-based collaboration spaces
- **Admin panel** - Member management with audit logging
- **Dashboard** - Trending ideas, latest posts, top upvoted, AI highlights

## Channels

- 💡 Product Ideas
- 🤖 AI Best Practices
- 🔧 Internal Improvements
- ⭐ Customer Experience
- 🚀 Innovation Lab
- 📋 Process Improvement
- 🧠 AI Learning Hub

## Tech Stack

- **Frontend**: React 18 + React Router
- **Backend**: Node.js + Express
- **Database**: SQLite

## Quick Start

```bash
# Install dependencies
npm install
cd client && npm install && cd ..

# Seed database with sample data
npm run seed

# Start the server (serves both API and frontend)
npm start
```

Visit http://localhost:3000

### Default Accounts

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@agilysys.com | admin123 |
| Member | sarah@agilysys.com | member123 |
| Member | james@agilysys.com | member123 |

## Project Structure

```
├── server/
│   ├── index.js          # Express server entry point
│   ├── db.js             # SQLite database setup
│   ├── seed.js           # Seed data script
│   ├── middleware/
│   │   └── auth.js       # Authentication middleware
│   └── routes/
│       ├── auth.js       # Login/signup/logout
│       ├── posts.js      # CRUD for posts
│       ├── comments.js   # Threaded comments
│       ├── upvotes.js    # Upvote toggle
│       ├── channels.js   # Channel listing
│       ├── admin.js      # Member management
│       └── dashboard.js  # Dashboard aggregations
├── client/
│   ├── public/
│   └── src/
│       ├── components/   # React components
│       ├── contexts/     # Auth context
│       ├── styles/       # CSS
│       └── utils/        # API helpers
└── package.json
```

## API Endpoints

### Auth
- `POST /api/auth/signup` - Register new member
- `POST /api/auth/login` - Login
- `POST /api/auth/logout` - Logout
- `GET /api/auth/me` - Current user

### Posts
- `GET /api/posts` - List posts (filter by channel, category, search, sort)
- `POST /api/posts` - Create post
- `GET /api/posts/:id` - Get post detail
- `PUT /api/posts/:id` - Update post (author only)
- `DELETE /api/posts/:id` - Delete post (author only)

### Comments
- `GET /api/posts/:postId/comments` - List comments
- `POST /api/posts/:postId/comments` - Add comment

### Upvotes
- `POST /api/posts/:postId/upvote` - Toggle upvote
- `GET /api/posts/:postId/upvote` - Check upvote status

### Channels
- `GET /api/channels` - List channels
- `GET /api/channels/:slug` - Channel detail

### Admin
- `GET /api/admin/members` - List members
- `DELETE /api/admin/members/:id` - Remove member
- `GET /api/admin/audit-logs` - Audit trail

### Dashboard
- `GET /api/dashboard` - Dashboard data (trending, latest, top, AI highlights)
