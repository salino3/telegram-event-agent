import { CallbackQueryContext, CommandContext, Context } from "grammy";
import { skipColorCBQ, skipFieldCBQ, skipPhotoCBQ } from "./functions/skips.js";
import {
  cancelEventProcessCBQ,
  deleteEventCQB,
  participantLeaveEvent,
} from "./functions/delete.js";
import { newEventCQB, syncEventCBQ } from "./functions/post.js";
import { allEventCQB, upcomingEventsCQB } from "./functions/get.js";
import {
  colorEventPriorityCQB,
  downloadDocEventCQB,
  editEventCQB,
  editFieldEvent,
  priorityEventTypeCQB,
  selectEventCQB,
  updatePriorityEventCQB,
  watchVideoEventCQB,
} from "./functions/put.js";
import { aiCQB } from "./chatbot-functions/chatbot-get.js";
import { helpCQB } from "../help/help-commands.js";

export type CallbackHandler = (
  ctx: CallbackQueryContext<Context>,
) => Promise<void>;

export type AnyHandler = (ctx: any) => Promise<void>;

export interface CallbackRoute {
  type: "command" | "callback";
  trigger: string | RegExp;
  handler: AnyHandler;
}

export const eventCallbackRoutes: CallbackRoute[] = [
  // Commands
  { type: "command", trigger: "cancel", handler: cancelEventProcessCBQ },
  { type: "command", trigger: "new_event", handler: newEventCQB },
  {
    type: "command",
    trigger: "upcoming_events",
    handler: upcomingEventsCQB,
  },
  {
    type: "command",
    trigger: "all_events",
    handler: allEventCQB,
  },
  {
    type: "command",
    trigger: "ai",
    handler: aiCQB,
  },
  { type: "command", trigger: "help", handler: helpCQB },
  // Callbacks
  {
    type: "callback",
    trigger: /^sync_event_(\d+)$/,
    handler: syncEventCBQ,
  },
  { type: "callback", trigger: "skip_photo", handler: skipPhotoCBQ },
  { type: "callback", trigger: "skip_color", handler: skipColorCBQ },
  { type: "callback", trigger: "skip_field", handler: skipFieldCBQ },
  {
    type: "callback",
    trigger: /^select_event_(\d+)$/,
    handler: selectEventCQB,
  },
  {
    type: "callback",
    trigger: /^edit_event_(\d+)$/,
    handler: editEventCQB,
  },
  {
    type: "callback",
    trigger:
      /^edit_field_(title|description|location|priority|start_time|photo|document|video|link)_(\d+)$/,
    handler: editFieldEvent,
  },
  {
    type: "callback",
    trigger: /^update_priority_(low|medium|high)$/,
    handler: updatePriorityEventCQB,
  },
  {
    type: "callback",
    trigger: /^watch_video_(\d+)$/,
    handler: watchVideoEventCQB,
  },
  {
    type: "callback",
    trigger: /^download_doc_(\d+)$/,
    handler: downloadDocEventCQB,
  },
  {
    type: "callback",
    trigger: /^priority_(low|medium|high)$/,
    handler: priorityEventTypeCQB,
  },
  {
    type: "callback",
    trigger: /^color_(\d+)$/,
    handler: colorEventPriorityCQB,
  },
  {
    type: "callback",
    trigger: /^delete_event_(\d+)$/,
    handler: deleteEventCQB,
  },
  {
    type: "callback",
    trigger: /^participant_leave_event_(\d+)$/,
    handler: participantLeaveEvent,
  },
];
