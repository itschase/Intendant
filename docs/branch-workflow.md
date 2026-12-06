# Intendant branch workflow

- main is the production deployment source; never use it for unfinished feature commits.
- New Codex work uses codex/<feature> in lowercase kebab-case. Name the feature instead of the date, tool or person's name.
- codex/community-automation-webp is the existing artwork/statistics branch. Its name and review links stay intact.
- codex/community-auto-roles is the related role feature branch, based on the community automation branch. Review its feature changes against codex/community-automation-webp, not as though it were an independent production change.
- Do not rename, delete, or force-push other published branches. Use fast-forward updates or ordinary pull requests. Merge production only after shared tests, migration compatibility and applicable production gates pass.
- codex/community-color-palettes adds a shared color library on top of codex/community-auto-roles. Review against that branch while the community release is still stacked.
- codex/auto-role-screening hardens delayed screening on top of codex/community-color-palettes. It does not change production activation.
- codex/community-multi-role-rules adds independent automatic join role rules on top of codex/auto-role-screening.
- codex/announcement-card-styling adds independent background texture, gradient direction, and text alignment on top of codex/community-multi-role-rules.
- codex/auto-role-rate-limit-recovery preserves eligible Auto Roles jobs on definite Discord throttles; review it against codex/announcement-card-styling.
- codex/persistent-role-enrollment adds owner-managed persistent role enrollments on top of codex/auto-role-rate-limit-recovery.
- codex/reaction-role-grants adds verified, add-only Reaction Roles on top of codex/persistent-role-enrollment.
- codex/scheduled-statistics-channels adds optional per-channel refresh schedules on top of codex/reaction-role-grants.
- codex/announcement-artwork-layers adds custom positioning, layering and per-layer styles on top of codex/scheduled-statistics-channels.
- codex/role-delivery-readback verifies current roles after uncertain join grants, without resending. codex/community-automation-release is the combined, non-deploying review branch.
- codex/announcement-banner-studio is the per-event editor and personalized banner upgrade. It preserves existing rules and needs no new production migration.

Announcements work reuses the single `announcements` branch. Once released from `main`, continue on that branch instead of creating a new branch per fix. Verify that older feature refs are fully merged and have no open pull requests before removing them.
