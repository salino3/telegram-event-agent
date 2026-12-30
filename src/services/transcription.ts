import { GROQ_API_KEY } from "../constants.js";
import { safeError } from "../utils/safe-error.js";

/**
 * Transcribe a Telegram voice message (OGG/Opus) to text with Groq Whisper.
 * Language is detected automatically. Returns null on failure.
 */
export async function transcribeVoice(
  audio: ArrayBuffer,
): Promise<string | null> {
  if (!GROQ_API_KEY) {
    console.error("Transcription failed: GROQ_API_KEY is not configured");
    return null;
  }
  try {
    const form = new FormData();
    form.append(
      "file",
      new Blob([audio], { type: "audio/ogg" }),
      "voice.ogg",
    );
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");

    const response = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
        body: form,
      },
    );
    if (!response.ok) {
      console.error(`Transcription failed: Groq answered ${response.status}`);
      return null;
    }
    const data = (await response.json()) as { text?: string };
    const text = data.text?.trim();
    return text ? text : null;
  } catch (error) {
    console.error("Transcription failed:", safeError(error));
    return null;
  }
}
