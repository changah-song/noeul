# natural-voices

Listen mode's own voices, made on the phone with no network: [NeuTTS Mini 1](https://github.com/neuphonic/neutts) for Korean and Chinese, [Phonon 31m](https://github.com/gradium-ai/xn-ptts) for English. Android only so far. The app side is `services/naturalVoices.js` (which voices, the download) and `services/listenPlayer.js` (when they read).

## What is in the app and what is downloaded

The two engines (`android/prebuilt/arm64-v8a`, about 20 MB) ship in the app, because Play does not allow downloading code. The voices are two zip files the reader downloads from the voice picker: `neutts-1.zip` (73 MB) and `phonon-1.zip` (56 MB).

Other processors than 64-bit ARM have no natural voices. Phonon also needs the dot-product and half-precision instructions, in phones since about 2019.

## Making the packs

    tools/build-packs.py <folder> <out>

It prints each pack's SHA-256 and size for `PACKS` in `services/naturalVoices.js`. A changed pack needs a new id there (`neutts-2`), so phones with the old one fetch it again. The app looks for `<id>.zip` under `EXPO_PUBLIC_VOICE_PACKS_URL`, by default the `voices-1` release of this repository.

Publish new packs in a release of their own, with `gh release create voices-2 <files> --latest=false`: the website's download button follows the release marked Latest. Never change or delete a published pack, since apps already out keep asking for it.

## Rebuilding the engines

- NeuTTS at commit dfd1c3c: `runtime/scripts/build_android.sh` with `NEUTTS_TELEMETRY_DEFAULT=-1` and an empty `NEUTTS_TELEMETRY_URL`. Left alone it reports anonymous usage to its maker.
- Phonon at commit 06b3876: `cargo build --release --locked -p ptts-ffi --target aarch64-linux-android` with `-C target-feature=+dotprod,+fp16` and `-C link-arg=-Wl,-z,max-page-size=16384`. Add `--remap-path-prefix` for the build folder, or its path ends up in the library.

Copy `neutts.h` and `ptts.h` along with the libraries.

## Licences

NeuTTS is under the NeuTTS Open License 1.1: free, commercial use included, under US$1 million of yearly revenue. Its licence and notices must go along with it, so they are in the pack and in `android/licenses`. Its stock voices come from FLEURS (CC BY 4.0), which the picker credits. Phonon's model and voices are Apache 2.0, its runtime MIT or Apache 2.0. Phonon's larger 40m models are non-commercial; don't use them.

## Good to know

- NeuTTS says when each word starts. Phonon doesn't, so the lit word in English is an estimate from the words' lengths (`weighWords` in `services/speechPieces.js`).
- NeuTTS makes at most 30 seconds a call, so very long sentences go in pieces.
- The loaded models take a few hundred MB and are let go after a minute of quiet.
