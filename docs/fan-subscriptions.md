# Fan Subscriptions

For server owners who want members to pick which creator and platform alerts can mention them.

1. In Fan Subscriptions, choose the Discord channel and one dedicated ordinary role per topic. Use buttons for independent follows, or a menu if members should select multiple topics at once.
2. Save the draft and verify its Discord preview. Post when ready. Posting the panel never creates a role, changes a member, or sends an alert.
3. In Social Alerts, explicitly choose the same role under **Roles to ping** for each alert that should notify subscribers. Only allow the mentions you intend to send. Without a configured mention, the subscription role is only a preference marker.
4. Members opt in or out using the live Discord controls. The handler checks the signed interaction, exact bot message, current membership, role hierarchy and permissions. An opt-out removes only a grant this panel can verify; pre-existing, moderator-granted and older unverified roles are kept. Ask a server moderator to remove an existing role if the panel cannot prove it may do so.

Fan subscriptions do not require a new database table, timer, or background sweep. They use signed role-panel interactions and are independent from creator content refresh, scheduled sends and global announcements. Disable the panel to stop changes without removing anyone's existing roles.
