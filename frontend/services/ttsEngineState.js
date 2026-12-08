// The phone has one text-to-speech engine, shared by Listen (services/
// listenPlayer.js) and the dictionary's pronunciation buttons (services/
// pronunciationAudio.js). Each remembers the language, voice, rate and pitch
// it last set, to skip setting them again before every utterance. When one of
// them changes the engine, the other's memory is stale: this counter says so.
let generation = 0;

// Call after changing the engine's settings; returns the new generation, which
// the caller keeps as the one its settings belong to.
export const markTtsEngineChanged = () => {
  generation += 1;
  return generation;
};

export const ttsEngineGeneration = () => generation;
