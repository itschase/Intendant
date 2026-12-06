# Embed Studio: opening an older revision

An Embed Studio draft is separate from the saved draft and published revisions. In **Revisions**, **Load into editor** copies that revision’s message, format, and sample variables into the editor without saving or posting. Template metadata such as the edited name is not replaced.

When the editor contains unsaved message edits that would be lost, choose **Keep editing** to leave them intact or **Replace with revision** to load the selected revision. The safer option receives keyboard focus first. After loading, a status message identifies the revision and confirms that nothing was saved or published.

Reproduce in a fixture or mock with a template that has a published revision: edit the message, open Revisions, try loading a revision and cancel, then verify that the local draft is intact. Load again and confirm replacement. Verify no save or Discord publishing call. Also test loading with only an edited template name; it should not prompt if the message is unchanged.
