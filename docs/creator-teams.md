# Creator Teams

Open **Creators → Creator Teams** as the Discord server owner. Create a named team, add its verified Discord members, then share its contributor link. Prefer sharing the link privately. It is not a sign-in token and grants no access by itself.

Contributors sign in with Discord, submit a title, message, and optional HTTPS link, and see only their own drafts and feedback. They do not get access to server settings, role management, other drafts, or publishing. A member who leaves the Discord server or is removed from the team loses portal access.

The owner can approve a draft or return it with feedback. An approved draft can be copied into Embed Studio for the existing reviewed send flow. Team approval itself never posts a Discord message.

Limits: 16 teams per server, 20 contributors per team, and 40 pending drafts per team. The owner view lists pending drafts first, then recent review history. The portal lists the contributor’s latest 30 drafts. No background schedule or Durable Object is involved. Requires additive D1 migration 0032.
