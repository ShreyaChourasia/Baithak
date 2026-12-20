# Video credits and sources

## Music
- **Track:** "warm santoor and strings instrumental, soft, ~76 BPM, classy wedding mood"
- **Source:** HeyGen music catalog, fetched through HyperFrames `media-use` (provider `heygen.audio.sounds`), track id `b361435404374dd6bd35648eaaf7a4c7`, on 20 Dec 2026.
- **Licence:** HeyGen's terms for its music catalog. **TO CONFIRM before publishing:** check HeyGen's current terms of service for using catalog music in a video posted outside HeyGen (YouTube) and copy the exact licence name here.
- **How it's used:** the 30 s track's own intro, then its 2–22.5 s body looped with 2.5 s equal-power crossfades, a 4 s fade-out, normalised to −16 LUFS. Two beds: `assets/bgm/warm-santoor-77s.wav` (the motion reel) and `assets/bgm/warm-santoor-3min.wav` (the final edit; duck it about 10 dB under the voiceover).
- The audio files are kept out of git. To fetch the track again: `npx hyperframes media-use resolve --type bgm --intent "warm indian santoor instrumental" --project .`, then rebuild the beds with `python3 make-music-bed.py .media/audio/bgm/bgm_001.wav 77 assets/bgm/warm-santoor-77s.wav` (and `180 … warm-santoor-3min.wav`).

## Fonts
- Mukta and Tiro Devanagari Hindi, SIL Open Font License 1.1 (copied from the app's `@fontsource` packages).

## Tools
- HyperFrames (Apache 2.0) for the motion scenes.
- Claude Code and Codex for the app and the video code.

## Data
- Every guest name and row on screen comes from the synthetic seed wedding (`data/seed_wedding.csv`). No real people.
