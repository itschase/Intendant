# Feature wave: Studio revisions, Social Alert links, and announcement wakes

Base: `6e60fbd`. These changes require no migration, new dependencies, polling, or production configuration changes.

| Feature | How to check it | Boundaries |
| --- | --- | --- |
| Embed Studio revision preview | Open a template, then **Revisions > Preview** for an older revision. Switch the preview width and close it. The editor should retain its unsaved content. | Uses the saved revision content and samples, not the current editor or a live Discord post. |
| Social Alert message link | From **Social Alerts > Alert delivery history**, open an editable sent message and choose **Open in Discord**. | Uses the original receipt and the destination verified by the existing edit flow. The link does not post, edit, or ping. |
| Guild-scoped announcement wake | Run `npm test -- tests/member-announcement-delivery.test.ts` with the signed intake fixtures. | A newly due event can wake only its own managed guild. No cross-guild dispatch, new cron, live event test, or change to activation. |

The announcement change does not restore Welcome or Goodbye in a deployment with delivery turned off. Goodbye still uses the existing ban-correlation delay and needs a reconciliation path; do not enable live delivery until the receiver, recovery, and a controlled real event are verified.
