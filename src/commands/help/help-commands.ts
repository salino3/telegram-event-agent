import { CommandContext, Context } from "grammy";

/**
 * Command: /help
 * Explains what the bot does: personal, private and public events,
 * Google Calendar sync, and the AI search service with its limits.
 */
export async function helpCQB(ctx: CommandContext<Context>) {
  await ctx.reply(
    `ℹ️ <b>What this chatbot does</b>\n\n` +
      `📌 <b>Your events</b>\n` +
      `Create personal events and appointments with /new_event. See them with /upcoming_events and /all_events. Edit or delete them from the event card.\n\n` +
      `👥 <b>Private events with friends</b>\n` +
      `Share an event with the invite link on its card. Friends join as participants, admins can edit, and the card shows how many participants there are.\n\n` +
      `🌍 <b>Public events</b>\n` +
      `Public events can be discovered and joined by anyone with the link.\n\n` +
      `📅 <b>Google Calendar</b>\n` +
      `Connect your account with /connect_google, then press Sync on an event card to copy it to your Google Calendar. If an admin edits the event, your copy updates too. If you leave, your copy is deleted. Manage connected accounts with /accounts.\n\n` +
      `🤖 <b>AI search (/ai)</b>\n` +
      `Ask about your events in natural language, in your own words and language: "give me my events in January", "how many participants does my next event have?", "when is my dentist appointment?"\n` +
      `The AI service is not for conversation. It searches only your events and event data, the ones you created or participate in, and shows them as event cards or numbers. It cannot see other people's private events, and it cannot create, edit or delete anything.\n` +
      `Send /cancel to exit AI mode.\n\n` +
      `❌ <b>/cancel</b> stops the current process at any time.`,
    { parse_mode: "HTML" },
  );
}
