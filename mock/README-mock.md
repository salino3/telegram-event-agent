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

## Results

2026-12-25 — Task 1 mock test run locally against Neon develop:
all 6 scenarios passed (all green).
