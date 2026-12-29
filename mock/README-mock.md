## Mock tests — simulated second user

Flavio has one phone number, so we cannot test with two real Telegram
accounts. Instead, these scripts create fake users and fake events in the
develop database and call the real bot handlers with a fake Telegram
context. The script prints exactly what the bot would send to each user and
checks the database after every scenario.
Flavio is still the real user for visual checks in the Telegram app
(screenshots); these scripts check the logic and the per-role replies.

## Run Task 1 (delete / leave a private event)

From the repository root, with your normal .env (develop database):
$env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task-01-delete-leave.ts
The script refuses to run without MOCK_CONFIRM=develop, and refuses if
the role column is missing. It seeds fake users
(MockCreator, MockAdmin2, MockParticipant, MockStranger) and fake
private events, runs 6 scenarios, prints PASS/FAIL, and deletes the fake
data at the end. Add --keep to keep the fake data and inspect it in Neon:
$env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task-01-delete-leave.ts --keep
Scenarios: participant leaves; participant presses Delete (must only
leave); creator deletes as only admin (global delete); creator leaves
while another admin remains (event stays, admins stay admins); last admin
deletes (global delete); stranger presses Delete (nothing changes).
Fake events have no google_event_id, so no Google Calendar call happens.
Google Calendar removal on global delete is tested separately with the
real account.

## Run Task 2 (participant Google Calendar sync state)

From the repository root, with your normal .env (develop database):

```powershell
$env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task2-participant-sync.ts
```

Checks the card "Saved To" per viewer (participant sees
"No Calendar Linked" plus the Sync button, never the creator's email;
creator sees their own email, no Sync button), the Sync guards
(already synced; stranger must join first) and participant leave.
No Google or Telegram calls happen; real Google copy creation,
update and deletion are tested separately with the real account.

## Run all mock tests

From the repository root in PowerShell, this runs every mock test
file in the mock folder, one after another:

```powershell
$env:MOCK_CONFIRM="develop"; Get-ChildItem mock\*.ts | ForEach-Object { pnpm exec tsx $_.FullName }
```

Each script still refuses to run without MOCK_CONFIRM=develop,
seeds its own fake data and cleans it up at the end.

## Results

- 2026-12-25 — Task 1 mock test run locally against Neon develop:
  all 6 scenarios passed (all green).
- 2026-12-26 — Task 2 mock test run locally against Neon develop:
  all checks passed (all green).
