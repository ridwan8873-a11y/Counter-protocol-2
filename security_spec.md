# Security Specification — COUNTER PROTOCOL 2 Multiplayer

## Data Invariants
1. No PII (email, phone, address) is ever stored in `/players`, `/rooms`, `/roomCodes`, `/members`, or `/signals`.
2. Every write requires an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`).
3. `/rooms` creation enforces host identity (`hostId == request.auth.uid`), valid mode/map/maxPlayers (`2..10`), and a 10-second per-user cooldown via `/rateLimits/{uid}` (`existsAfter`).
4. Private rooms are never enumerable via `list` on `/rooms` (`visibility == 'public'`) or `/roomCodes` (`allow list: if false`).
5. Only the room host (`existing().hostId == request.auth.uid`) can change room settings, start/finish a match, or kick another member from `/rooms/{roomId}/members`.
6. Once a room reaches terminal status `'finished'`, no further updates are permitted on that room.
7. `/rooms/{roomId}/signals` is gated by active membership (`exists(/databases/.../members/$(request.auth.uid))`), binds `fromUid == request.auth.uid`, and restricts `list`/`get` strictly to the recipient (`toUid == request.auth.uid`) or sender (`fromUid == request.auth.uid`).

## Dirty Dozen Adversarial Payloads
1. Unauthenticated user attempts to create a room in `/rooms/evil_room`. -> DENIED
2. Authenticated user creates a room pretending `hostId` belongs to another player. -> DENIED
3. Authenticated user includes an unapproved shadow field (`isAdmin: true`) in `/rooms` or `/players`. -> DENIED
4. Authenticated user creates `/rooms/bad_room` with `maxPlayers: 99` or invalid `mode: 'hacked'`. -> DENIED
5. User spoofs `createdAt` or `updatedAt` with a client timestamp instead of `request.time`. -> DENIED
6. Non-host member attempts to change room `status` to `'playing'` or `'finished'`, or modify `hostId`. -> DENIED
7. User attempts to update a room whose `status` is already `'finished'` (terminal state lock bypass). -> DENIED
8. Non-member attempts to read or inject WebRTC signals into `/rooms/{roomId}/signals`. -> DENIED
9. Room member sends a signal spoofing `fromUid` as the host's UID. -> DENIED
10. Attacker sends `list` query on `/roomCodes` to enumerate all private room codes. -> DENIED
11. User attempts to add a friend or write into another user's `/players/{otherUid}/friends`. -> DENIED
12. Spam bot attempts to create a second room within 10 seconds without waiting for `/rateLimits/{uid}` cooldown. -> DENIED
