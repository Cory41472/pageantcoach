import { fetchT } from "../http";
import { ELEVENLABS_API_BASE, ELEVENLABS_TTS_MODEL } from "../../config/models";
import type { AudioProvider } from "./types";

const headers = () => ({ "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", "Content-Type": "application/json", Accept: "audio/mpeg" });

export const elevenLabsProvider: AudioProvider = {
  name: "elevenlabs",
  async crowd(durationS, prompt) {
    const r = await fetchT(`${ELEVENLABS_API_BASE}/v1/sound-generation`, {
      method: "POST", headers: headers(),
      body: JSON.stringify({ text: prompt, duration_seconds: Math.min(durationS, 30), prompt_influence: 0.4 }),
    });
    if (!r.ok) throw new Error(`ElevenLabs SFX ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return Buffer.from(await r.arrayBuffer());
  },
  async speech(text, voiceId) {
    const r = await fetchT(`${ELEVENLABS_API_BASE}/v1/text-to-speech/${voiceId}`, {
      method: "POST", headers: headers(),
      body: JSON.stringify({ text, model_id: ELEVENLABS_TTS_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.35 } }),
    });
    if (!r.ok) throw new Error(`ElevenLabs TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return Buffer.from(await r.arrayBuffer());
  },
};
