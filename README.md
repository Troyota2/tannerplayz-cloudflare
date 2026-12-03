# TannerPlayz.com — Website and Game Clients

The frontend for [TannerPlayz.com](https://tannerplayz.com), a free multiplayer card game site with no ads. I designed and built it myself.

## Games

- **[Twenty One](https://tannerplayz.com/twenty-one):** a 1v1 blackjack duel with trump cards, three different "killers" and several game modes.
- **[Tiến Lên](https://tannerplayz.com/tien-len):** the 4-player Vietnamese climbing card game.

Both games work on desktop and mobile, and each has a tutorial for new players.

## What's in this repo

```
public/
├── index.html, games.html, about.html   Main site pages
├── style.css, script.js                 Shared site styles and scripts
├── twenty-one/                          Twenty One game client
└── tien-len/                            Tiến Lên game client (plus sound effects)
```

The game clients are written in plain HTML, CSS and JavaScript with no framework. They connect to the game servers over Socket.IO, and the servers hold all of the game state, so the client only ever sees what its player is allowed to see.

## Tech stack

HTML5, CSS3, JavaScript and the Socket.IO client. Hosted on Cloudflare, which also handles DNS and SSL.

## Deployment

Every push to `main` runs a GitHub Actions workflow that deploys the site to Cloudflare with Wrangler.

## How it fits together

```
Browser ──► tannerplayz.com (this repo, on Cloudflare)
   │
   └─ Socket.IO ──► servers.tannerplayz.com (AWS EC2 + Nginx)
                      ├── /twenty-one  → tannerplayz-server-twenty-one
                      ├── /tien-len    → tannerplayz-server-tien-len
                      └── /            → tannerplayz-server-hub
```

## Related repositories

- [tannerplayz-server-twenty-one](https://github.com/Troyota2/tannerplayz-server-twenty-one)
- [tannerplayz-server-tien-len](https://github.com/Troyota2/tannerplayz-server-tien-len)
- [tannerplayz-server-hub](https://github.com/Troyota2/tannerplayz-server-hub)

## Credits

Sound effects are from [Mixkit](https://mixkit.co/free-sound-effects/game/) and are used under the Mixkit Sound Effects Free License. They are not covered by this repo's license. To use them yourself, download them from Mixkit.

## License

© 2026 Troy Boussarath. All rights reserved. The code is public so people can read it. Please don't copy or redistribute it.
