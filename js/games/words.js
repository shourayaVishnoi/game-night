// Word list for Sketch Showdown. Lines are grouped by theme; multi-word entries
// use a comma-separated line so phrases stay together.
const SINGLE = `
apple banana pizza burger donut cookie cake icecream sandwich carrot taco sushi popcorn pancake waffle hotdog pretzel cupcake noodles watermelon pineapple avocado broccoli lemon cheese egg bacon toast milkshake lollipop
cat dog fish bird horse rabbit turtle snake elephant giraffe lion tiger monkey penguin octopus shark whale spider butterfly bee frog owl duck cow pig sheep chicken dinosaur dragon unicorn sloth flamingo kangaroo koala panda llama hedgehog squid crab jellyfish snail worm bat parrot peacock zebra camel hippo crocodile seal walrus raccoon skunk platypus
house castle bridge tower tent igloo lighthouse windmill school hospital pyramid treehouse museum stadium circus prison
car bus train plane rocket boat bicycle helicopter tractor submarine skateboard scooter ufo canoe sled ambulance firetruck limousine
sun moon star cloud rain rainbow snowman volcano mountain island beach tree flower cactus mushroom leaf fire lightning tornado waterfall desert glacier comet planet galaxy
phone laptop camera clock lamp chair table bed door window key lock umbrella glasses hat shoe sock shirt crown ring toilet bathtub fridge toaster vacuum mirror pillow blanket wallet
guitar piano drum trumpet microphone headphones television robot ghost alien zombie pirate wizard ninja astronaut mermaid vampire superhero werewolf cowboy knight princess clown mummy cyborg genie troll fairy
ball kite balloon gift candle book pencil scissors hammer ladder bucket shovel anchor sword shield bow arrow magnet battery lightbulb trampoline yoyo boomerang slingshot frisbee pinata
football basketball tennis bowling trophy medal dice puzzle chess karate surfing skiing boxing golf
eye nose ear mouth hand foot tooth heart brain skeleton mustache beard eyebrow fingerprint
swimming dancing sleeping running jumping fishing cooking painting reading singing sneezing yawning juggling crying laughing tickling snoring
toothbrush hourglass telescope parachute snowflake fireworks treasure map compass backpack
selfie emoji wifi meme hashtag password podcast vlog
`;
const PHRASES = `
flying pig, dancing banana, angry bird, sleepy cat, hungry shark, lazy sloth, ninja turtle, cowboy hat, pirate ship
haunted house, roller coaster, ferris wheel, bouncy castle, water slide, hot air balloon, traffic jam, car wash
pizza party, birthday cake, ice cream truck, popcorn machine, chocolate fountain, spaghetti monster, burnt toast
brain freeze, bad hair day, monday morning, homework, alarm clock, group chat, video call, low battery
alien invasion, time machine, magic carpet, crystal ball, treasure chest, message in a bottle, shooting star
snowball fight, pillow fight, food fight, water balloon, sand castle, campfire, marshmallow, sleeping bag
superhero cape, invisible man, robot dog, zombie dance, vampire teeth, mummy wrap, witch hat, ghost town
spicy food, sour lemon, stinky socks, smelly cheese, sneaky cat, nervous chicken, dramatic llama, confused penguin
dance battle, air guitar, karaoke, rock star, disco ball, moonwalk, breakdance, mosh pit
selfie stick, game controller, keyboard warrior, couch potato, night owl, early bird, drama queen, party animal
`;
export const WORDS = [
  ...SINGLE.split(/\s+/).filter(Boolean),
  ...PHRASES.split(/[,\n]/).map((w) => w.trim()).filter(Boolean),
];

/** Clean a user-typed list ("dog, cat\nflying pig") into unique words. */
export function parseCustom(text) {
  const seen = new Set();
  return String(text || '').split(/[,\n]/).map((w) => w.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 '\-]/g, ''))
    .filter((w) => w.length >= 2 && w.length <= 30 && !seen.has(w) && seen.add(w)).slice(0, 300);
}

/** Pick n distinct words. With a custom list, about half the picks come from it;
 *  with customOnly, all of them do (if the list is big enough). */
export function pickWords(n, avoid = new Set(), custom = [], customOnly = false) {
  const fresh = (list) => list.filter((w) => !avoid.has(w));
  let mine = fresh(custom);
  if (customOnly && custom.length >= n && mine.length < n) mine = [...custom]; // recycle once the list runs out
  let base = customOnly && custom.length >= n ? [] : fresh(WORDS);
  if (!base.length && !mine.length) base = [...WORDS];
  const out = [];
  while (out.length < n && (mine.length || base.length)) {
    const fromMine = mine.length && (!base.length || Math.random() < 0.5);
    const list = fromMine ? mine : base;
    const w = list.splice(Math.floor(Math.random() * list.length), 1)[0];
    if (!out.includes(w)) out.push(w);
  }
  return out;
}
