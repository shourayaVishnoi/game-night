// Word list for Sketch Showdown: common, drawable nouns and verbs.
export const WORDS = `apple banana pizza burger donut cookie cake icecream sandwich carrot
cat dog fish bird horse rabbit turtle snake elephant giraffe lion tiger monkey penguin octopus shark whale spider butterfly bee frog owl duck cow pig sheep chicken dinosaur dragon unicorn
house castle bridge tower tent igloo lighthouse windmill school hospital
car bus train plane rocket boat bicycle helicopter tractor submarine skateboard scooter
sun moon star cloud rain rainbow snowman volcano mountain island beach tree flower cactus mushroom leaf fire lightning tornado
phone laptop camera clock lamp chair table bed door window key lock umbrella glasses hat shoe sock shirt crown ring
guitar piano drum trumpet microphone headphones television robot ghost alien zombie pirate wizard ninja astronaut mermaid vampire superhero
ball kite balloon gift candle book pencil scissors hammer ladder bucket shovel anchor sword shield bow arrow magnet battery lightbulb
football basketball tennis bowling trophy medal dice puzzle chess
eye nose ear mouth hand foot tooth heart brain skeleton
swimming dancing sleeping running jumping fishing cooking painting reading singing
toothbrush hourglass telescope parachute snowflake fireworks treasure map compass backpack`.split(/\s+/).filter(Boolean);

export function pickWords(n, avoid = new Set()) {
  const pool = WORDS.filter((w) => !avoid.has(w));
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}
