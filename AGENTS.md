<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Data access uses the browser Cloud client under `_authenticated` routes with RLS allowing any signed-in user (all users are lab staff); why: simple staff-only app, no per-user ownership.
- Loan availability is enforced by a DB trigger (`check_loan_availability`) and mirrored in `src/lib/workshop.ts`; why: prevents over-lending even with concurrent staff.
- Tool Excel imports validate all rows before one atomic upsert, backed by a non-partial unique code index; why: prevents partial imports and allows existing codes to update through the Cloud client.
