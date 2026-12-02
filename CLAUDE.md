# NoSnooze

Local Windows alarm: a Node server on 127.0.0.1:4748 plus Chrome pages. No npm runtime dependencies for the server.

## Code rules

- Minimal code. No dead code, no unused exports, no speculative options.
- Comments only where needed, and they explain why. No dev or process references in comments.
- Names say what things do.
- `npm run check` (node --test + knip) must be green before every commit.

## Security

- Bind 127.0.0.1 only. Every response sends the strict CSP; no CDN.
- Mutating API calls need a matching Host and Origin and a JSON content type.

## UI

Calm, readable at night from across the room, dark theme, little text. No glow or gradient effects.
