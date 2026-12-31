# Contributing to ExpoOS

ExpoOS welcomes contributions from event organizers, event staff, and developers. You can contribute by describing a problem you’ve encountered at an event, improving the documentation, or submitting a code change.

## Report an issue or suggest a change

- For a bug, include the steps to reproduce it, the expected result, and what happened. Use sample data and remove credentials and attendee information from screenshots or logs.
- For a feature request, describe who needs it, what they’re trying to do, and where their current process slows down. Include the size of the event if it affects the workflow.
- For larger changes, open an issue to discuss the approach before investing in an implementation.

## Develop and open a pull request

1. Fork the repository and follow the [local setup guide](README.md#run-locally).
2. Keep the pull request focused on one problem. Update the relevant documentation when setup or user-facing behavior changes.
3. Run `bun run check` for code changes and `bun run build` for changes that could affect the production build. For changes to a user workflow, try it in the local app.
4. For changes to the workspace, invitations, or permissions, also run the database tests. They are skipped unless `TEST_DATABASE_URL` is set, and they **empty the tables** of that database, so its name must end in `_test`.

   ```sh
   createdb expoos_test
   DATABASE_URL=postgresql://localhost:5432/expoos_test bun run db:deploy
   TEST_DATABASE_URL=postgresql://localhost:5432/expoos_test bun run test
   ```

5. In the pull request, explain the problem, summarize what changed, and include how you verified it. Add screenshots for visible changes and note any migration or configuration steps.

ExpoOS is distributed under the [MIT License](LICENSE).
