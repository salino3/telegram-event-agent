/**
 * Mock test for Task 2 (partial): participant Google Calendar sync state.
 *
 * Real Google API calls cannot be simulated here, so this script checks
 * the parts that do not need Google:
 * - the card shows each viewer's OWN "Saved To" (creator synced,
 *   participant not synced -> participant sees "No Calendar Linked"
 *   and the Sync button; creator sees their email, no Sync button);
 * - pressing Sync when already synced answers "already synced to your
 *   Google Calendar" and changes nothing;
 * - pressing Sync without joining is refused;
 * - leaving removes only the participant row.
 *
 * The real create/update/delete of Google copies is tested with the
 * real account and a throwaway event.
 *
 * Safety: same guard as Task 1.
 *   PowerShell:  $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task2-participant-sync.ts
 */
type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
let query: QueryFn;
let sendUpdatedEventCard: (
  ctx: never,
  eventId: number,
  telegramId: string,
) => Promise<void>;
let syncEventCBQ: (ctx: never) => Promise<void>;
let participantLeaveEvent: (ctx: never) => Promise<void>;

const USERS = {
  creator: { telegramId: 900000001, firstName: "MockCreator" },
  participant: { telegramId: 900000003, firstName: "MockParticipant" },
  stranger: { telegramId: 900000004, firstName: "MockStranger" },
} as const;
type UserKey = keyof typeof USERS;
const accountIds = {} as Record<UserKey, number>;
const googleAccountIds = {} as Record<UserKey, number>;
let failures = 0;

function check(name: string, condition: boolean, detail = "") {
  console.log(
    `${condition ? "✅ PASS" : "❌ FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
  if (!condition) failures++;
}

function fakeCtx(
  telegramId: number,
  eventId: number,
): { ctx: never; sent: string[]; caption: string; buttons: string[] } {
  const sent: string[] = [];
  let caption = "";
  let buttons: string[] = [];
  const ctx = {
    from: { id: telegramId },
    me: { username: "tele_events_agent_bot" },
    match: [`sync_event_${eventId}`, String(eventId)],
    callbackQuery: undefined,
    answerCallbackQuery: async (opts?: { text?: string }) => {
      if (opts?.text) sent.push(`[popup] ${opts.text}`);
    },
    reply: async (text: string) => {
      sent.push(text);
      return {};
    },
    deleteMessage: async () => true,
    replyWithPhoto: async (
      _photo: string,
      opts: { caption: string; reply_markup?: any },
    ) => {
      caption = opts.caption;
      const keyboard = opts.reply_markup?.inline_keyboard ?? [];
      buttons = keyboard.flat().map((b: any) => b.text);
      return {};
    },
  };
  return {
    ctx: ctx as never,
    sent,
    get caption() {
      return caption;
    },
    get buttons() {
      return buttons;
    },
  };
}

async function cleanup() {
  await query(`DELETE FROM accounts WHERE telegram_id = ANY($1::bigint[])`, [
    Object.values(USERS).map((u) => u.telegramId),
  ]);
}

async function main() {
  if (process.env.MOCK_CONFIRM !== "develop") {
    console.error(
      "⛔ Refusing to run. Confirm the develop database first:\n" +
        '   PowerShell:  $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task2-participant-sync.ts',
    );
    process.exit(1);
  }

  const dbModule = await import("../src/db.js");
  query = dbModule.query as QueryFn;
  const utils = await import("../src/commands/events/events-utils.js");
  sendUpdatedEventCard =
    utils.sendUpdatedEventCard as typeof sendUpdatedEventCard;
  const post = await import("../src/commands/events/functions/post.js");
  syncEventCBQ = post.syncEventCBQ as typeof syncEventCBQ;
  const del = await import("../src/commands/events/functions/delete.js");
  participantLeaveEvent =
    del.participantLeaveEvent as typeof participantLeaveEvent;

  const col = await query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'event_participants'
       AND column_name = 'google_event_id'`,
  );
  if (col.rows.length === 0) {
    console.error(
      "⛔ event_participants.google_event_id is missing in this database.",
    );
    process.exit(1);
  }

  console.log("🧪 Task 2 mock test: participant sync state\n");
  await cleanup();

  for (const [key, user] of Object.entries(USERS) as Array<
    [UserKey, (typeof USERS)[UserKey]]
  >) {
    const acc = await query(
      `INSERT INTO accounts (telegram_id, first_name) VALUES ($1, $2) RETURNING id`,
      [user.telegramId, user.firstName],
    );
    accountIds[key] = acc.rows[0].id;
    const ga = await query(
      `INSERT INTO google_accounts (account_id, email, access_token, refresh_token, is_default)
       VALUES ($1, $2, 'mock-access-token', 'mock-refresh-token', TRUE) RETURNING id`,
      [accountIds[key], `${key}@mock.invalid`],
    );
    googleAccountIds[key] = ga.rows[0].id;
  }

  // Event: creator synced (fake copy id), participant joined, not synced.
  const evt = await query(
    `INSERT INTO events (creator_id, title, visibility, start_time, google_account_id, google_event_id)
     VALUES ($1, 'Mock Task2 event', 'private', NOW() + INTERVAL '7 days', $2, 'mock-creator-copy')
     RETURNING id`,
    [accountIds.creator, googleAccountIds.creator],
  );
  const eventId = evt.rows[0].id as number;
  await query(
    `INSERT INTO event_participants (event_id, account_id, google_account_id, google_event_id, role, status)
     VALUES ($1, $2, $3, 'mock-creator-copy', 'admin', 'accepted'),
            ($1, $4, $5, NULL, 'participant', 'accepted')`,
    [
      eventId,
      accountIds.creator,
      googleAccountIds.creator,
      accountIds.participant,
      googleAccountIds.participant,
    ],
  );

  // A: participant card -> No Calendar Linked + Sync button, NOT creator email.
  {
    const view = fakeCtx(USERS.participant.telegramId, eventId);
    await sendUpdatedEventCard(
      view.ctx,
      eventId,
      String(USERS.participant.telegramId),
    );
    console.log(`\nA) participant card caption:\n${view.caption}`);
    console.log(`   buttons: ${view.buttons.join(" | ")}`);
    check(
      "A participant sees No Calendar Linked",
      view.caption.includes("No Calendar Linked"),
    );
    check(
      "A participant does not see creator email",
      !view.caption.includes("creator@mock.invalid"),
    );
    check(
      "A participant sees Sync button",
      view.buttons.some((b) => b.includes("Sync event to Google calendar")),
    );
  }

  // B: creator card -> own email, no Sync button.
  {
    const view = fakeCtx(USERS.creator.telegramId, eventId);
    await sendUpdatedEventCard(
      view.ctx,
      eventId,
      String(USERS.creator.telegramId),
    );
    console.log(`\nB) creator card caption:\n${view.caption}`);
    console.log(`   buttons: ${view.buttons.join(" | ")}`);
    check(
      "B creator sees own email",
      view.caption.includes("creator@mock.invalid"),
    );
    check(
      "B creator has no Sync button",
      !view.buttons.some((b) => b.includes("Sync event to Google calendar")),
    );
  }

  // C: creator presses Sync again -> already synced, nothing changes.
  {
    const view = fakeCtx(USERS.creator.telegramId, eventId);
    await syncEventCBQ(view.ctx);
    console.log(
      `\nC) creator Sync again -> bot says: ${view.sent.join(" | ")}`,
    );
    check(
      "C already-synced answer",
      view.sent.some((s) =>
        s.includes("already synced to your Google Calendar"),
      ),
    );
  }

  // D: stranger presses Sync -> refused, must join first.
  {
    const view = fakeCtx(USERS.stranger.telegramId, eventId);
    await syncEventCBQ(view.ctx);
    console.log(`\nD) stranger Sync -> bot says: ${view.sent.join(" | ")}`);
    check(
      "D join-first answer",
      view.sent.some((s) => s.includes("Join the event first")),
    );
  }

  // E: participant leaves -> only their row goes, event and creator stay.
  {
    const view = fakeCtx(USERS.participant.telegramId, eventId);
    await participantLeaveEvent(view.ctx);
    console.log(`\nE) participant Leave -> bot says: ${view.sent.join(" | ")}`);
    const rows = await query(
      `SELECT account_id FROM event_participants WHERE event_id = $1`,
      [eventId],
    );
    check(
      "E only creator row remains",
      rows.rows.length === 1 && rows.rows[0].account_id === accountIds.creator,
    );
  }

  if (process.argv.includes("--keep")) {
    console.log("\n📌 --keep: fake data left in the database for inspection.");
  } else {
    await cleanup();
    console.log("\n🧹 Fake data cleaned up.");
  }

  console.log(
    failures === 0
      ? "\n🎉 All Task 2 mock checks passed."
      : `\n⚠️ ${failures} check(s) failed. Send this output to Ronnie.`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((err) => {
    console.error("❌ Mock test crashed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const dbModule = await import("../src/db.js").catch(() => null);
    await dbModule?.db.end().catch(() => {});
    await dbModule?.dbReadOnly.end().catch(() => {});
    // Redis is opened by imported handlers and would keep the process
    // alive, blocking the run-all-mocks loop. Exit explicitly.
    process.exit(process.exitCode ?? 0);
  });
