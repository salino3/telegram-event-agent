import { CallbackQueryContext, CommandContext, Context } from "grammy";
import { query } from "../../../db.js";
import { safeError } from "../../../utils/safe-error.js";
import { userSessions } from "../../../session/store.js";
import { WizardStep } from "../../../types/session.js";
import { createGoogleCalendarEvent } from "../../../services/google-calendar.js";
import { utilitiesApp } from "../../../utils/utilities-app.js";
import { sendUpdatedEventCard } from "../events-utils.js";

const { escapeHtml } = utilitiesApp();

/**
 * Command: /new_event
 */
export async function newEventCQB(ctx: CommandContext<Context>) {
  const telegramId = ctx.from?.id;
  if (!telegramId) return;

  userSessions.delete(telegramId);
  userSessions.set(telegramId, { step: WizardStep.AWAITING_TITLE });

  await ctx.reply(
    "📝 <b>Event Creation</b>\n" +
      "💡 <i>You can send /cancel at any time to abort the process.</i>\n\n" +
      "📌 Please send the title for your new event:",
    { parse_mode: "HTML" },
  );
}

/**
 * Command: /sync_event_$
 * Callback Query: Sync Event to Google Calendar
 */
export async function syncEventCBQ(ctx: CallbackQueryContext<Context>) {
  try {
    const match = ctx.match as RegExpMatchArray;
    const eventId = parseInt(match[1], 10);
    const telegramId = ctx.from?.id;

    if (!telegramId) {
      await ctx.answerCallbackQuery({
        text: "❌ User not found.",
        show_alert: true,
      });
      return;
    }

    // 1. One big query does three jobs atomically:
    //    - reads the event and its link,
    //    - reads the viewer's participant row and default Google account,
    //    - claims the sync by writing a temporary "syncing:..." value
    //      into google_event_id, only where it is still NULL.
    //    The claim is the double-tap guard: two Sync presses at the same
    //    moment, only one UPDATE wins, so only one Google copy is made.
    //    The claim value is unique per attempt (account + timestamp), so
    //    later we replace only our own claim, never another request's.
    const claim = `syncing:${telegramId}:${Date.now()}`;
    const eventRes = await query(
      `WITH viewer AS (
         SELECT id FROM accounts WHERE telegram_id = $2
       ),
       google_acc AS (
         SELECT id FROM google_accounts
         WHERE account_id = (SELECT id FROM viewer)
         ORDER BY is_default DESC, created_at DESC LIMIT 1
       ),
       claim AS (
         UPDATE event_participants ep
         SET google_event_id = $3,
             google_account_id = (SELECT id FROM google_acc)
         WHERE ep.event_id = $1
           AND ep.account_id = (SELECT id FROM viewer)
           AND ep.google_event_id IS NULL
           AND EXISTS (SELECT 1 FROM google_acc)
         RETURNING ep.account_id
       )
       SELECT e.title, e.description, e.location, e.priority,
              e.start_time, e.end_time,
              ep.google_event_id AS participant_google_event_id,
              ep.account_id AS participant_account_id,
              (SELECT id FROM google_acc) AS google_account_id,
              (SELECT account_id FROM claim) AS claimed_account_id,
              (SELECT content FROM event_attachments
               WHERE event_id = e.id AND file_type = 'link' LIMIT 1) AS link
       FROM events e
       LEFT JOIN event_participants ep
         ON ep.event_id = e.id
        AND ep.account_id = (SELECT id FROM viewer)
       WHERE e.id = $1`,
      [eventId, String(telegramId), claim],
    );

    if (eventRes.rows.length === 0) {
      await ctx.answerCallbackQuery({
        text: "❌ Event not found.",
        show_alert: true,
      });
      return;
    }

    const event = eventRes.rows[0];

    if (!event.participant_account_id) {
      await ctx.answerCallbackQuery({
        text: "⚠️ Join the event first, then sync it to your calendar.",
        show_alert: true,
      });
      return;
    }

    if (!event.google_account_id) {
      await ctx.answerCallbackQuery({
        text: "⚠️ No Google account linked! Please run /connect_google first.",
        show_alert: true,
      });
      return;
    }

    if (!event.claimed_account_id) {
      // Claim lost: already synced, or another Sync press won the race.
      await ctx.answerCallbackQuery({
        text: "✅ This event is already synced to your Google Calendar!",
        show_alert: true,
      });
      return;
    }

    const startTime = new Date(event.start_time);
    const endTime = event.end_time
      ? new Date(event.end_time)
      : new Date(startTime.getTime() + 60 * 60 * 1000);

    // 3. Create the copy in the viewer's Google Calendar.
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

    // 4. Replace the claim with the real ID, or clear it on failure so
    // the user can retry. Only our claim row is touched.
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
        event.participant_account_id,
        claim,
      ],
    );

    if (!syncResult.id) {
      await ctx.answerCallbackQuery({
        text: "❌ Google Calendar sync failed. Check server console for token errors.",
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: "✅ Synced to your Google Calendar!",
      show_alert: true,
    });

    // 6. Refresh the UI card in place to display the synced status and user email
    await sendUpdatedEventCard(
      ctx,
      eventId,
      String(telegramId),
      "🔄 <b>Event Synchronized!</b>\n\n",
    );
  } catch (error: unknown) {
    console.error("❌ Error creating Google Calendar event:", safeError(error));

    const err = error as {
      response?: { data?: { error?: string } };
      message?: string;
    };
    if (
      err?.response?.data?.error === "invalid_grant" ||
      err?.message?.includes("invalid_grant")
    ) {
      console.warn(
        "⚠️ Google refresh token is invalid or expired. User needs to reconnect.",
      );
    }
  }
}
