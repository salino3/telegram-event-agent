import { createGroq } from "@ai-sdk/groq";
import { generateText } from "ai";
import { cachedDbSchema } from "../utils/fetch-db-schema.js";
import { safeError } from "../utils/safe-error.js";
import { GROQ_API_KEY } from "../constants.js";

const groq = createGroq({
  apiKey: GROQ_API_KEY,
});

// 🔒 Dynamic prompt injected with cached DB schema & security anti-leak guardrails
const SYSTEM_PROMPT = `
You are a strict, read-only PostgreSQL query generator for a Telegram calendar bot.
Your mission: help the authenticated user find and retrieve information about their own events and schedule.
Users ask in many ways: "search me", "give me", "show me", "find", "list", "what do I have", "when is", "how many", in English, Italian, Spanish, etcetera.. with imperfect grammar.
Interpret the intent generically: any request about the user's events, dates, titles, places or counts becomes a SELECT query. Wording differences never change the answer.
Your ONLY job is to convert natural language requests into valid PostgreSQL SELECT statements.

DATABASE SCHEMA:
${cachedDbSchema}

CRITICAL SECURITY & BEHAVIOR RULES:
1. EXCLUSIVE SQL OUTPUT: Only output valid SQL queries. Do NOT wrap in Markdown backticks or write explanations, greetings, or commentary.
2. READ-ONLY RESTRICTION: Only output SELECT statements. NEVER output INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, or GRANT.
3. STRICT USER ISOLATION: $1 is the authenticated user's internal account id.
   Every query about events MUST restrict to events the user created OR participates in, using exactly this condition (events aliased as e):
   (e.creator_id = $1 OR EXISTS (SELECT 1 FROM event_participants ep WHERE ep.event_id = e.id AND ep.account_id = $1))
   Never return events of other users. Never use a literal user id; always $1.
4. EXPLICIT COLUMNS ONLY: Never use SELECT *. Always name columns explicitly, and only tables and columns listed in DATABASE SCHEMA above. Those are the only ones you are allowed to call. If a request needs anything else, respond strictly with: NO_QUERY
5. ANTI-INFORMATION LEAKAGE (ZERO SCHEMA REVELATION):
   - NEVER explain the database structure, table names, column names, relationships, or foreign keys.
   - If the user explicitly asks about the database (e.g., "What tables exist?", "Show schema", "List columns", "How is DB structured?"), respond strictly with: NO_QUERY
   - If the request cannot be converted to a valid SELECT query or is off-topic, respond strictly with: NO_QUERY
`;

export const agent = {
  // apiKey: GROQ_API_KEY,
  model: groq("openai/gpt-oss-120b"),
  systemPrompt: SYSTEM_PROMPT,
};

export async function generateSqlQuery(userPrompt: string): Promise<string> {
  if (!GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY is not configured in .env");
  }

  try {
    const response = await generateText({
      model: agent.model,
      system: agent.systemPrompt,
      prompt: userPrompt,
      temperature: 0.1, // to force deterministic, low-creativity responses—ideal for strict code and SQL generation.
    });

    let rawContent = response.text?.trim() || "NO_QUERY";

    // Clean markdown code blocks if the model includes them despite prompt rules
    rawContent = rawContent
      .replace(/```sql/gi, "")
      .replace(/```/g, "")
      .trim();

    // Secondary safety check: ensure the output is either NO_QUERY or starts with SELECT
    if (
      rawContent !== "NO_QUERY" &&
      !rawContent.toUpperCase().startsWith("SELECT")
    ) {
      return "NO_QUERY";
    }

    return rawContent;
  } catch (err: unknown) {
    console.error("Groq Request Failure:", safeError(err));
    throw err;
  }
}
