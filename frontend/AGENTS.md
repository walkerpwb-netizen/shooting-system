<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

# Project workflow

Do not start or offer local preview servers for routine changes. This project is worked on directly on the server.

After every completed change, create a git commit and push it to the configured remote branch.

After every push, monitor the full server/deployment process until the application is running correctly, then tell the user they can start testing.

The full deployment process includes the GitHub Actions workflow for the exact pushed commit, not only local checks or a manual server deploy. After pushing, check the latest `CI and Production Deploy` run for the pushed branch/SHA and wait until all required jobs are complete. Do not tell the user they can test while any job is pending, failed, cancelled, skipped because of a failed dependency, or unknown. If `gh` is unavailable, use the GitHub Actions web UI or the public GitHub API, for example the repository actions runs and jobs endpoints.

Do not run the production deploy script manually in parallel with the GitHub Actions deploy job. Let the workflow deploy first; use a manual server deploy only when the workflow deploy cannot run or has failed, and report that intervention clearly.

For frontend changes, run the same checks that CI runs before committing: `npm run lint` and `npm run build` from `frontend/`. A local production deploy may also build the frontend, but it does not replace verifying the GitHub Actions result after the push.

When checking backend Python files on this server, use `python3`; the `python` command is not available.

If GitHub Actions fails, inspect the failed job, fix the cause, push a follow-up commit, and monitor the new run. If logs are not accessible, report the inaccessible logs and at least identify the failing job and step from the available Actions summary.
<!-- END:nextjs-agent-rules -->

# Production maintenance mode

The server provides `maintenance on --minutes MINUTES --allow IP`,
`maintenance on --minutes MINUTES --ssh`, `maintenance on --minutes MINUTES --no-allow`,
`maintenance status`, `maintenance allow-add IP`, `maintenance allow-remove IP`,
and `maintenance off`. See `../deploy/docs/maintenance.md` for operations.
Runtime state and its deadline live outside git and survive deploys. Every new
activation requires a duration in minutes. Maintenance ends automatically at that
deadline, or earlier on the user's explicit `maintenance off` instruction. Never
end, shorten, or reset maintenance as a side effect of a change or deployment.
When enabling it from this chat, use the user's confirmed public browser IP;
do not infer it from the server's outbound IP or an agent's SSH connection.
If the user explicitly requests no allowed IP, use `--no-allow`.

For every task that requires changes on the production server:

- Enable maintenance at the start of the work, before operations that change the
  running application, and always before pushing changes that trigger deployment.
  If maintenance is already enabled, verify its status and keep it enabled.
- Use the user's confirmed public browser IP, reusing an address already confirmed
  in the conversation. Ask for an IP only when no confirmed address is available.
- After completing the work and deployment checks, preserve the active maintenance
  deadline; let it expire normally or let the user end it earlier.
- In the final response, report whether maintenance remains enabled and, if so,
  give its automatic deadline and remind the user about earlier manual shutdown
  (`maintenance off`). Do not silently extend the deadline to keep it enabled.
