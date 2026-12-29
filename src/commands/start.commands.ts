import { CommandContext, Composer, Context } from "grammy";
import { query } from "../db.js";
import { utilitiesApp } from "../utils/utilities-app.js";
import { createGoogleCalendarEvent } from "../services/google-calendar.js";

export const startComposer = new Composer();

const { escapeHtml } = utilitiesApp();

startComposer.command("start", async (ctx: CommandContext<Context>) => {
  const telegramId = ctx.from?.id;
  const firstName = ctx.from?.first_name || "Anonymous";
  const lastName = ctx.from?.last_name || null;

  if (!telegramId) return;

  try {
    // 1. Upsert account and get its internal id in the same query.
    const accountRes = await query(
      `INSERT INTO accounts (telegram_id, first_name, last_name, is_active)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (telegram_id)
       DO UPDATE SET
         first_name = $2,
         last_name = $3,
         is_active = TRUE,
         deleted_at = NULL
       RETURNING id;`,
      [String(telegramId), firstName, lastName],
    );
    const accountId = accountRes.rows[0].id;

    const match = ctx.match;

    // 2. Handle Event Registration Deep Link
    if (typeof match === "string" && match.startsWith("reg_")) {
      const eventId = parseInt(match.replace("reg_", ""), 10);

      if (isNaN(eventId)) {
        await ctx.reply("❌ Invalid event registration link.");
        return;
      }

      // One query for everything registration needs: the event, its link,
      // the viewer's default Google account, and any existing participant
      // row (so re-joining never overwrites a synced copy).
      const eventRes = await query(
        `SELECT e.title, e.description, e.location, e.priority,
                e.start_time, e.end_time,
                (SELECT content FROM event_attachments
                 WHERE event_id = e.id AND file_type = 'link' LIMIT 1) AS link,
                ga.id AS google_account_id, ga.email AS google_email,
                ep.google_event_id AS existing_google_event_id,
                ep_ga.email AS existing_google_email
         FROM events e
         LEFT JOIN google_accounts ga
           ON ga.id = (SELECT id FROM google_accounts
                       WHERE account_id = $2
                       ORDER BY is_default DESC, created_at DESC LIMIT 1)
         LEFT JOIN event_participants ep
           ON ep.event_id = e.id AND ep.account_id = $2
         LEFT JOIN google_accounts ep_ga ON ep_ga.id = ep.google_account_id
         WHERE e.id = $1`,
        [eventId, accountId],
      );

      if (eventRes.rows.length === 0) {
        await ctx.reply("❌ Event not found or has been deleted.");
        return;
      }

      const event = eventRes.rows[0];
      const googleAccountId = event.google_account_id ?? null;
      const googleEmail = event.google_email ?? null;

      // Join first. Joining works with or without Google; an existing
      // synced copy is never overwritten on re-join.
      await query(
        `INSERT INTO event_participants (event_id, account_id, google_account_id, role, status)
         VALUES ($1, $2, $3, 'participant', 'accepted')
         ON CONFLICT (event_id, account_id)
         DO UPDATE SET status = 'accepted'`,
        [eventId, accountId, googleAccountId],
      );

      // Sync second, only if Google is connected and no copy exists.
      // The claim update is atomic: if the same person taps the invite
      // link twice at the same moment, only one request wins the claim
      // and creates the Google copy, so no duplicates.
      let syncedEmail: string | null = event.existing_google_event_id
        ? (event.existing_google_email ?? googleEmail)
        : null;

      if (googleAccountId && !event.existing_google_event_id) {
        const claim = `syncing:${accountId}:${Date.now()}`;
        const claimRes = await query(
          `UPDATE event_participants
           SET google_event_id = $1, google_account_id = $2
           WHERE event_id = $3 AND account_id = $4
             AND google_event_id IS NULL
           RETURNING google_event_id`,
          [claim, googleAccountId, eventId, accountId],
        );

        if (claimRes.rows.length > 0) {
          const startTime = new Date(event.start_time);
          const endTime = event.end_time
            ? new Date(event.end_time)
            : new Date(startTime.getTime() + 60 * 60 * 1000);
          const syncResult = await createGoogleCalendarEvent({
            telegramId,
            title: event.title,
            description: event.description,
            location: event.location,
            priority: event.priority,
            link: event.link ?? undefined,
            startTime,
            endTime,
          });

          // Replace the claim with the real Google ID, or clear it on
          // failure so the Sync button can retry. Only our claim row
          // is touched, never a copy another request created.
          await query(
            `UPDATE event_participants
             SET google_event_id = $1,
                 google_account_id = COALESCE($2, google_account_id)
             WHERE event_id = $3 AND account_id = $4
               AND google_event_id = $5`,
            [
              syncResult.id,
              syncResult.googleAccountId,
              eventId,
              accountId,
              claim,
            ],
          );
          if (syncResult.id) {
            syncedEmail = syncResult.googleEmail ?? googleEmail;
          }
        }
      }

      const calendarStatus = syncedEmail
        ? `📬 <b>Synced to your Google Calendar:</b> ${escapeHtml(syncedEmail)}`
        : googleEmail
          ? `⚠️ <i>Joined. Google sync did not complete; open the event and press Sync to retry.</i>`
          : `⚠️ <i>Saved in chatbot database only. Connect Google anytime with /connect_google, then press Sync on the event.</i>`;

      await ctx.reply(
        `✅ <b>Successfully Registered!</b>\n\n` +
          `📌 <b>Event:</b> ${escapeHtml(event.title)}\n` +
          `📅 <b>Date:</b> ${new Date(event.start_time).toLocaleString()}\n\n` +
          calendarStatus,
        { parse_mode: "HTML" },
      );
      return;
    }

    // 3. Standard Welcome Message (if no deep link payload)
    const welcomeMessage =
      `👋 <b>Welcome to Event Manager Bot, ${firstName}!</b>\n\n` +
      `Your account is active. I help you manage your appointments easily, your personal events, share private events with friends, and discover public events.\n\n` +
      `📌 <b>Available Commands:</b>\n` +
      `• /help - What this chatbot does and how to use it\n` +
      `• /new_event - Create a new event or appointment\n` +
      `• /my_accounts - Your listed accounts\n` +
      `• /ai - Active AI mode and ask about your events in your own words\n` +
      `• /upcoming_events - View all your scheduled upcoming events\n` +
      `• /connect_google - Connect your Google Calendar account\n` +
      `• /all_events - View all your events\n` +
      `• /cancel - Cancel the current active process\n\n` +
      `💡 <i>Tip: You can also tap the</i> <b>[/]</b> <i>button next to the chat bar to open the commands menu at any time.</i>`;

    await ctx.reply(welcomeMessage, { parse_mode: "HTML" });
  } catch (error) {
    console.error("Error during /start:", error);
    await ctx.reply("Failed to initialize user session. Please try again.");
  }
});
