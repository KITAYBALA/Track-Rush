# Track Rush

Track Rush is a browser racing game. The public site serves the game and its Ranked 1v1 API from the same origin. Open **Play → Ranked → Find Opponent** to queue. Each browser profile has its own ranked session.

Run `npm run build` with Node.js to build the game assets and Worker module. The Worker reads the `DB` D1 binding. The schema migrations in `drizzle/` travel with the deployment. The browser and Worker share the track layouts, driving simulation and placement rules in `client/js/`.

The Track Editor uses the same player session as Ranked. For the first owner claim, configure the Worker secret `STUDIO_OWNER_KEY_HASH` with the lowercase SHA-256 hex digest of a private 32-byte random key encoded as unpadded base64url (hash the encoded key). Entering the key again from another driver (for example after a site move or a cleared browser) moves the owner role to that driver. On the game site the owner signs in at `/#owner`; there is no owner button in the menus. The owner can issue single-use tester invites from **Track Editor → Builder Access**. Community tracks and author replays are public. Garage coins and purchases are saved in the player’s browser on each game site.
