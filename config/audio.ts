/**
 * Sound for the runway video. The announcer voice was picked from the ElevenLabs voice
 * list on 2026-12-14: "Ben - Voice Actor, Announcer, Narrator" (warm, clear American
 * male, 30s). It is a library voice; if your account cannot use it, replace the ID
 * with one from your own voice list.
 */
export const ANNOUNCER_VOICE = {
  id: process.env.ELEVENLABS_ANNOUNCER_VOICE_ID || "5iBcBM564PNASldhiO5u",
  name: "Ben - Voice Actor, Announcer, Narrator",
};

export const CROWD_SFX_PROMPT =
  "Packed theater audience at a state pageant: warm polite applause swelling and fading, " +
  "scattered individual cheers and whoops at different moments, murmurs, no music, indoor hall reverb";

export const EMCEE_LINE = (n: number | null | undefined, hometown: string | null | undefined) =>
  `Contestant number ${n ?? "one"}, from ${hometown?.trim() || "our hometown"}!`;

/** Where the emcee line starts in the 20 s video (seconds). */
export const EMCEE_START_S = 3.5;
/** Crowd bed level under the emcee (ffmpeg volume). */
export const CROWD_VOLUME = 0.45;
export const EMCEE_VOLUME = 1.4;

/** Approximate ElevenLabs credit costs, used in the quote. */
export const ELEVEN_COST = {
  sfxCreditsPerSecond: 40, // sound effects with an explicit duration
  ttsCreditsPerChar: 1,
  usdPerCredit: Number(process.env.ELEVENLABS_USD_PER_CREDIT || 0.0003),
};

export type SoundChoice = "none" | "crowd" | "crowd_emcee";
