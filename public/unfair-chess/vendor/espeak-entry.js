// Bundled into public/unfair-chess/vendor/espeak.js (see README). meSpeak = eSpeak (GPL) compiled to JS.
import meSpeak from 'mespeak';
import config from 'mespeak/src/mespeak_config.json';
import voice from 'mespeak/voices/en/en-us.json';
meSpeak.loadConfig(config);
meSpeak.loadVoice(voice);
/** Render `text` to a WAV file (ArrayBuffer). opts: { pitch 0-99, speed wpm, amplitude 0-200, wordgap } */
export function renderSpeech(text, opts = {}) {
  return meSpeak.speak(text, { ...opts, rawdata: 'arraybuffer' });
}
