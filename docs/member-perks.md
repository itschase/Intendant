# Member Perks

Server owners can create a perk with a title, optional description, private HTTPS reward link, one optional Discord role requirement, and a fixed claim limit. Copy the **claim link** and share it where appropriate. Intendant does not automatically post it, message members, change roles, or process payments.

Members sign in to claim. Intendant verifies current Discord server membership, completed screening, and the required role before revealing the reward. Each member claims at most once. Reopening a confirmed claim does not consume another slot, as long as the perk is still open and the member is eligible. Closing prevents any further reveals but cannot revoke an external URL someone already received. Use a trusted destination; a member could forward it.

Apply additive D1 migration `0030_member_perks.sql` before deploying. Eligibility is checked through Discord REST only when a valid claim page or claim action is opened. The cap and receipt are committed in one D1 transaction. No recurring checks, Gateway sessions, Durable Objects, or additional Cloudflare bindings. The owner dashboard shows up to 30 items, with open perks first. Each guild can have up to 30 open perks at any one time.
