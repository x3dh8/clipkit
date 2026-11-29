# ClipKit Auto Clipper

Watches Twitch chat for the streamers you pick and makes a Twitch clip when chat suddenly explodes
(a big jump in chat speed, emote spam like KEKW or Pog, or people typing "clip it").

Runs as a Cloudflare Worker with one Durable Object, on the free Workers plan.

## How it decides

- Learns each streamer's normal chat speed during the first minute after they go live, then keeps updating it.
- Follows each chat spike from start to finish before deciding, counting different people (not messages),
  how many of them post hype emotes or words, and how many ask for a clip.
- Compares the spike with that streamer's own recent spikes and only clips the bigger ones
  (Chill: bigger than 80%, Normal: 60%, Hyped: 40%). It gets pickier as it nears the max per stream, so the last
  clips go to the best moments. For a new streamer, until it has seen a few spikes, it uses a fixed bar that rises
  as clips get used.
- Skips spikes where most of chat is typing numbers (polls, "type 1 in chat"), and ignores chat after raids,
  gifted subs and big cheers.
- The clip runs from about 15 seconds before chat took off (setup, plus a few seconds for stream delay and typing)
  to the end of the reaction, 15 to 60 seconds long.
- Also clips when several viewers clip the same moment, but only while it's still inside Twitch's 60-second window.
- Waits between clips of the same streamer, and stops after a set number per stream.

## Rising streamers

The **Rising** tab finds streamers who are growing fast, so you can clip them before other clippers pile on.
Every 30 minutes it looks at who's live in the categories you pick (Just Chatting by default), within a size range
and language, and keeps 14 days of viewer and follower history for up to 500 channels (`src/rising.js`).
It ranks them by viewers this week vs before, followers gained per day, and how many views their clips get.
For the first few days, before there's history, it ranks by early signs like lots of viewers for few followers.
Each check is split into small steps, because Cloudflare's free plan allows 50 outside requests per run.
With the morning digest on, the top 3 show up in Discord once there are 2 days of history.

## Twitch access

Uses Twitch's device sign-in, so no client secret is stored. Scopes: `user:read:chat`, `clips:edit`, `editor:manage:clips`.
Clips are made on the signed-in account. Twitch only lets apps download clips from channels the account is an editor for;
other clips can be downloaded from the Creator Dashboard (Content → Clips → Clips I've created).

## Deploy

Cloudflare dashboard → Workers & Pages → Create → Import a repository → pick this repo,
set the root directory to `autoclipper`, and deploy. Then open the workers.dev link it gives you.
