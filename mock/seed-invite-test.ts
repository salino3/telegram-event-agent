/**
 * Seed a fake creator + event so Flavio can test joining as a real
 * participant with his own Telegram account (one phone, one number).
 *
 * What it touches: Neon develop only (your .env DATABASE_URL).
 * No Telegram message is sent and no Google call is made. It prints an
 * invite link; open it on your phone, the bot registers YOU as a
 * participant of the fake creator's event, and auto-syncs to your
 * Google Calendar if connected. Then open the event card from
 * /upcoming_events to see the participant view, and press Leave to
 * test that your Google copy is deleted.
 *
 * Run:     $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/seed-invite-test.ts
 * Optional: also add YOUR account as participant directly, found by the
 * Google email you connected to the bot (never hardcode it in this file,
 * the repository is public):
 *   $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/seed-invite-test.ts --add-participant=you@example.com
 * Then open /upcoming_events, open the event card and press Sync:
 * the copy is created in that Google Calendar by the real Sync handler.
 * Cleanup: $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/seed-invite-test.ts --cleanup
 *          (deletes the fake creator, which cascades to the event and
 *          participant rows; your Google copy is NOT deleted by cleanup,
 *          press Leave in Telegram first if you want that tested)
 */
type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;

const FAKE_CREATOR_TELEGRAM_ID = 900000001;
const BOT_USERNAME = "tele_events_agent_bot";

async function main(): Promise<void> {
  if (process.env.MOCK_CONFIRM !== "develop") {
    console.error(
      "⛔ Refusing to run. Confirm the develop database first:\n" +
        '   PowerShell:  $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/seed-invite-test.ts',
    );
    process.exit(1);
  }

  const dbModule = await import("../src/db.js");
  const query = dbModule.query as QueryFn;

  try {
    if (process.argv.includes("--cleanup")) {
      const res = await query(
        `DELETE FROM accounts WHERE telegram_id = $1 RETURNING id`,
        [FAKE_CREATOR_TELEGRAM_ID],
      );
      console.log(
        res.rows.length > 0
          ? "🧹 Fake creator, event and participant rows deleted."
          : "Nothing to clean: fake creator not found.",
      );
      return;
    }

    // One query: upsert fake creator, create event, add creator as admin.
    const res = await query(
      `WITH creator AS (
         INSERT INTO accounts (telegram_id, first_name, is_active)
         VALUES ($1, 'MockCreator', TRUE)
         ON CONFLICT (telegram_id)
         DO UPDATE SET first_name = 'MockCreator', is_active = TRUE
         RETURNING id
       ),
       new_event AS (
         INSERT INTO events (creator_id, title, description, location,
                             priority, visibility, start_time, end_time)
         SELECT id,
                'Mock invite test event',
                'Created by mock/seed-invite-test.ts. Join it, check your Google Calendar, then press Leave.',
                'Pistoia',
                'medium',
                'private',
                NOW() + INTERVAL '7 days',
                NOW() + INTERVAL '7 days 1 hour'
         FROM creator
         RETURNING id, creator_id
       )
       INSERT INTO event_participants (event_id, account_id, role, status)
       SELECT id, creator_id, 'admin', 'accepted' FROM new_event
       RETURNING event_id`,
      [FAKE_CREATOR_TELEGRAM_ID],
    );

    const eventId = res.rows[0].event_id as number;

    const addArg = process.argv.find((arg) =>
      arg.startsWith("--add-participant="),
    );
    if (addArg) {
      const email = addArg.replace("--add-participant=", "").trim();
      const added = await query(
        `INSERT INTO event_participants
           (event_id, account_id, google_account_id, role, status)
         SELECT $1, ga.account_id, ga.id, 'participant', 'accepted'
         FROM google_accounts ga
         WHERE ga.email = $2
         ON CONFLICT (event_id, account_id)
         DO UPDATE SET status = 'accepted'
         RETURNING account_id`,
        [eventId, email],
      );
      console.log(
        added.rows.length > 0
          ? `✅ Added the account connected to ${email} as participant (not synced yet).`
          : `⚠️ No bot account has Google email ${email} connected. Connect it with /connect_google first, or use the invite link below.`,
      );
    }
    console.log(`✅ Fake event created in develop DB. Event ID: ${eventId}`);
    console.log("\nOpen this invite link on your phone:\n");
    console.log(`https://t.me/${BOT_USERNAME}?start=reg_${eventId}`);
    console.log(
      "\nThe bot must be running locally (pnpm run dev) to answer." +
        "\nAfter joining, check: success message, your Google Calendar," +
        "\nthe event card in /upcoming_events (participant view, Leave button)," +
        "\nthen press Leave and check the Google copy disappears.",
    );
  } finally {
    await dbModule.db.end().catch(() => {});
    await dbModule.dbReadOnly.end().catch(() => {});
    process.exit(process.exitCode ?? 0);
  }
}

main().catch((err) => {
  console.error("❌ Seed crashed:", err);
  process.exit(1);
});
