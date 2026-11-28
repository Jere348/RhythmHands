CREATE TABLE room (
  token TEXT PRIMARY KEY,
  game TEXT UNIQUE NOT NULL,
  camera TEXT UNIQUE,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX room_expiry ON room(expires);
--> statement-breakpoint
CREATE TABLE signal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_token TEXT NOT NULL REFERENCES room(token) ON DELETE CASCADE,
  recipient TEXT NOT NULL CHECK (recipient IN ('game', 'camera')),
  body TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX signal_mailbox ON signal(room_token, recipient, id);
