/**
 * Mock test for Task 1: delete / leave a private event.
 *
 * What it does:
 * - Creates fake users (creator, second admin, participant, stranger) and
 *   fake private events in the database your .env points to.
 * - Calls the real handlers deleteEventCQB and participantLeaveEvent with a
 *   fake Telegram context, capturing every reply the bot would send.
 * - Checks the database after each scenario and prints PASS / FAIL.
 * - Deletes all fake data at the end (use --keep to keep it for inspection).
 *
 * Safety:
 * - Refuses to run unless you confirm the develop database:
 *     PowerShell:  $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task1-delete-leave.ts
 * - Refuses to run if event_participants has no `role` column yet
 *   (run the migration on Neon develop first).
 * - Fake events have google_event_id = NULL, so no Google Calendar call happens.
 */
// Imports of src/db.js happen dynamically inside main(), after the
// MOCK_CONFIRM safety check, so the script fails with a clear message
// instead of a database error when run by mistake.
type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
let query: QueryFn;
let deleteEventCQB: (ctx: never) => Promise<void>;
let participantLeaveEvent: (ctx: never) => Promise<void>;

// Fake Telegram IDs, far away from real ones.
const USERS = {
  creator: { telegramId: 900000001, firstName: "MockCreator" },
  admin2: { telegramId: 900000002, firstName: "MockAdmin2" },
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

/** Fake grammY context: captures what the bot would send to this user. */
function fakeCtx(telegramId: number, eventId: number) {
  const sent: string[] = [];
  const ctx = {
    from: { id: telegramId },
    match: [`delete_${eventId}`, String(eventId)],
    answerCallbackQuery: async (opts?: { text?: string }) => {
      if (opts?.text) sent.push(`[popup] ${opts.text}`);
    },
    reply: async (text: string) => {
      sent.push(text);
      return {};
    },
    deleteMessage: async () => true,
  };
  return { ctx: ctx as never, sent };
}

async function eventExists(eventId: number): Promise<boolean> {
  const res = await query(`SELECT 1 FROM events WHERE id = $1`, [eventId]);
  return res.rows.length > 0;
}

async function participantRole(
  eventId: number,
  user: UserKey,
): Promise<string | null> {
  const res = await query(
    `SELECT role FROM event_participants WHERE event_id = $1 AND account_id = $2`,
    [eventId, accountIds[user]],
  );
  return res.rows[0]?.role ?? null;
}

async function createEvent(
  title: string,
  members: Array<{ user: UserKey; role: "admin" | "participant" }>,
): Promise<number> {
  const res = await query(
    `INSERT INTO events (creator_id, title, visibility, start_time, google_account_id)
     VALUES ($1, $2, 'private', NOW() + INTERVAL '7 days', $3)
     RETURNING id`,
    [accountIds.creator, title, googleAccountIds.creator],
  );
  const eventId = res.rows[0].id as number;
  for (const member of members) {
    await query(
      `INSERT INTO event_participants (event_id, account_id, google_account_id, role, status)
       VALUES ($1, $2, $3, $4, 'accepted')`,
      [
        eventId,
        accountIds[member.user],
        googleAccountIds[member.user],
        member.role,
      ],
    );
  }
  return eventId;
}

async function cleanup() {
  // Deleting fake accounts cascades to their events, participants and
  // google_accounts. Safe: only the four fake telegram_ids are touched.
  await query(`DELETE FROM accounts WHERE telegram_id = ANY($1::bigint[])`, [
    Object.values(USERS).map((u) => u.telegramId),
  ]);
}

async function main() {
  if (process.env.MOCK_CONFIRM !== "develop") {
    console.error(
      "⛔ Refusing to run. Confirm the develop database first:\n" +
        '   PowerShell:  $env:MOCK_CONFIRM="develop"; pnpm exec tsx mock/task1-delete-leave.ts',
    );
    process.exit(1);
  }

  const dbModule = await import("../src/db.js");
  query = dbModule.query as QueryFn;
  const deleteModule =
    await import("../src/commands/events/functions/delete.js");
  deleteEventCQB = deleteModule.deleteEventCQB as typeof deleteEventCQB;
  participantLeaveEvent =
    deleteModule.participantLeaveEvent as typeof participantLeaveEvent;

  const roleCol = await query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'event_participants'
       AND column_name = 'role'`,
  );
  if (roleCol.rows.length === 0) {
    console.error(
      "⛔ event_participants has no `role` column in this database.\n" +
        "   Run the migration on Neon develop first (see mock/README.md).",
    );
    process.exit(1);
  }

  console.log("🧪 Task 1 mock test: delete / leave a private event\n");
  await cleanup(); // remove leftovers from a previous --keep run

  // Seed fake users + one fake Google account each (google_account_id is
  // NOT NULL today; tokens are fake and never used).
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

  // A: participant presses Leave -> only their row goes, event stays.
  {
    const eventId = await createEvent("Mock A: participant leaves", [
      { user: "creator", role: "admin" },
      { user: "participant", role: "participant" },
    ]);
    const { ctx, sent } = fakeCtx(USERS.participant.telegramId, eventId);
    await participantLeaveEvent(ctx);
    console.log(`\nA) participant Leave -> bot says: ${sent.join(" | ")}`);
    check("A event still exists", await eventExists(eventId));
    check(
      "A participant row removed",
      (await participantRole(eventId, "participant")) === null,
    );
    check(
      "A creator still admin",
      (await participantRole(eventId, "creator")) === "admin",
    );
  }

  // B: participant presses Delete -> must only leave, never global delete.
  {
    const eventId = await createEvent("Mock B: participant presses Delete", [
      { user: "creator", role: "admin" },
      { user: "participant", role: "participant" },
    ]);
    const { ctx, sent } = fakeCtx(USERS.participant.telegramId, eventId);
    await deleteEventCQB(ctx);
    console.log(`\nB) participant Delete -> bot says: ${sent.join(" | ")}`);
    check("B event still exists", await eventExists(eventId));
    check(
      "B participant row removed",
      (await participantRole(eventId, "participant")) === null,
    );
  }

  // C: creator/admin deletes, no other admins -> global delete.
  {
    const eventId = await createEvent("Mock C: creator deletes, alone admin", [
      { user: "creator", role: "admin" },
      { user: "participant", role: "participant" },
    ]);
    const { ctx, sent } = fakeCtx(USERS.creator.telegramId, eventId);
    await deleteEventCQB(ctx);
    console.log(
      `\nC) creator Delete (only admin) -> bot says: ${sent.join(" | ")}`,
    );
    check("C event globally deleted", !(await eventExists(eventId)));
  }

  // D: creator leaves but another admin remains -> event stays, admins stay admins.
  let eventD = 0;
  {
    eventD = await createEvent("Mock D: creator leaves, admin2 remains", [
      { user: "creator", role: "admin" },
      { user: "admin2", role: "admin" },
      { user: "participant", role: "participant" },
    ]);
    const { ctx, sent } = fakeCtx(USERS.creator.telegramId, eventD);
    await deleteEventCQB(ctx);
    console.log(
      `\nD) creator Delete (admin2 remains) -> bot says: ${sent.join(" | ")}`,
    );
    check("D event still exists", await eventExists(eventD));
    check(
      "D creator row removed",
      (await participantRole(eventD, "creator")) === null,
    );
    check(
      "D admin2 still admin",
      (await participantRole(eventD, "admin2")) === "admin",
    );
    check(
      "D participant untouched",
      (await participantRole(eventD, "participant")) === "participant",
    );
  }

  // E: now admin2 is the last admin and deletes -> global delete.
  {
    const { ctx, sent } = fakeCtx(USERS.admin2.telegramId, eventD);
    await deleteEventCQB(ctx);
    console.log(
      `\nE) admin2 Delete (last admin) -> bot says: ${sent.join(" | ")}`,
    );
    check("E event globally deleted", !(await eventExists(eventD)));
  }

  // F: stranger presses Delete -> nothing changes.
  {
    const eventId = await createEvent("Mock F: stranger presses Delete", [
      { user: "creator", role: "admin" },
      { user: "participant", role: "participant" },
    ]);
    const { ctx, sent } = fakeCtx(USERS.stranger.telegramId, eventId);
    await deleteEventCQB(ctx);
    console.log(`\nF) stranger Delete -> bot says: ${sent.join(" | ")}`);
    check("F event still exists", await eventExists(eventId));
    check(
      "F creator still admin",
      (await participantRole(eventId, "creator")) === "admin",
    );
    check(
      "F participant untouched",
      (await participantRole(eventId, "participant")) === "participant",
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
      ? "\n🎉 All Task 1 scenarios passed."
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
    // Close pools if they were opened; otherwise let the process exit.
    const dbModule = await import("../src/db.js").catch(() => null);
    await dbModule?.db.end().catch(() => {});
    await dbModule?.dbReadOnly.end().catch(() => {});
    // Redis is opened by imported handlers and would keep the process
    // alive, blocking the run-all-mocks loop. Exit explicitly.
    process.exit(process.exitCode ?? 0);
  });
