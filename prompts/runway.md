# Runway shot plan (single source of truth for every video engine)

Every engine's prompt writer (happydirector-v1 for Happy Wan, magicut-v1 for MAGI-2,
shotcaller-v2 for Seedance) is given THIS plan plus the look facts. Switching engines must
never change what the user asked for.

- Total runtime: 20 seconds, 16:9, one contestant only, photoreal.
- Venue: the venue plate reference (default: a state-pageant performing-arts stage with a
  T-runway, truss lighting, a follow spot, a judges' table at the foot of the runway and a
  packed theater).
- Identity: the character sheet (headless front, full rear, tight face) is the single source
  of truth for the face, hair, makeup, jewelry and gown, front and back. Only the person carries
  over; panel layout, gray backdrop and studio light never appear in the scene.

## Shots

| # | Time | Shot | Action |
|---|------|------|--------|
| 1 | 0–4 s | WIDE from the back of the house, over the audience's heads | The contestant enters at the top of the stage under the follow spot and starts down the runway. |
| 2 | 4–9 s | LOW TRACKING, full body, camera retreating ahead of her | She walks toward camera with a confident pageant walk; the gown moves naturally. |
| 3 | 9–12 s | FACE CLOSE-UP | A natural, warm smile to the judges; makeup and hair clearly visible. |
| 4 | 12–16 s | KEY SHOT — end of runway, medium-wide | She stops, poses, then does a slow HALF turn (180°, never a full spin) showing the back of the gown and the full train, holds, and turns back. |
| 5 | 16–20 s | JUDGES'-TABLE VIEW, low and wide from behind the judges | She walks off upstage to applause. |

## Locks

- ONE CONTESTANT: no other contestant ever appears on stage.
- GOWN: matches the character sheet exactly, front and back; the train is the length on the sheet.
- FACE: identical to the face panel in every shot.
- CROWD DESYNC: the audience is real people reacting individually — staggered applause,
  different head turns, some filming on phones, nobody moving in unison.
- RUNWAY GEOMETRY: the T-runway, truss and judges' table never move or change shape.
- NO TEXT: no readable words on sashes, banners or screens.
- HALF TURN ONLY: never a full spin or twirl.

## Sound (user option, stored on the look)

- none: silent video (generate_audio off, audio stripped).
- crowd: applause and crowd only.
- crowd_emcee: crowd under, plus the emcee line "Contestant number N, from <hometown>"
  starting about 3–5 s in, clearly on top. The emcee line is always made with ElevenLabs
  text-to-speech and mixed afterwards, never asked of the video engine.
