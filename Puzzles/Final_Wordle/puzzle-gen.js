// Final Wordle's puzzle generator, shared by the page (final-wordle.js) and the script that
// saves daily words ahead of time (publish-daily.js). Changing the rules here changes both;
// bump this file's ?v= in final-wordle.html when you do.

const SCORE_DARK         = 0.1;
const SCORE_DARK_VOWEL   = 3;
const SCORE_GREEN        = 15;
const SCORE_YELLOW       = 5;
const SCORE_YELLOW_VOWEL = 8;
const SCORE_YELLOW_EXTRA = 3; // each yellow occurrence of a letter beyond its first
const SCORE_ALL_REVEALED = 50; // flat bonus once every letter in the answer is confirmed present (green or yellow)
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
const MAX_PUZZLE_SCORE_DAILY = 35; // daily challenge: harder ceiling, one shot a day
const MAX_PUZZLE_SCORE_FREE = 60;  // free play: looser ceiling, higher throughput
const MAX_TRIES_PER_WORD = 1500; // guess-path attempts on one answer before giving up and moving to a new word

function seededRng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
}

function getDayKey() {
  const d = new Date(Date.now() - 5 * 60 * 60 * 1000); // UTC-5 (EST)
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

function dayKeyToDate(dayKey) {
  const y = Math.floor(dayKey / 10000);
  const m = Math.floor((dayKey % 10000) / 100);
  const d = dayKey % 100;
  return new Date(Date.UTC(y, m - 1, d));
}

function dateToDayKey(date) {
  return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
}

function addDays(dayKey, delta) {
  const date = dayKeyToDate(dayKey);
  date.setUTCDate(date.getUTCDate() + delta);
  return dateToDayKey(date);
}

function getDaySeed(dayKey = getDayKey()) {
  // Multiply by a large prime so consecutive days produce seeds ~48271 apart,
  // preventing the fallback loop from landing on an adjacent day's starting seed.
  let h = (dayKey * 48271) % 2147483647;
  return h <= 0 ? h + 2147483646 : h;
}

function scoreGuess(guess, answer) {
  const res = Array(5).fill('dark');
  const pool = [...answer];
  const used = Array(5).fill(false);
  for (let i = 0; i < 5; i++) if (guess[i] === answer[i]) { res[i] = 'green'; used[i] = true; }
  for (let i = 0; i < 5; i++) {
    if (res[i] === 'green') continue;
    for (let j = 0; j < 5; j++) {
      if (!used[j] && guess[i] === pool[j]) { res[i] = 'yellow'; used[j] = true; break; }
    }
  }
  return res;
}

function filterWords(words, guess, result) {
  return words.filter(w => scoreGuess(guess, w).every((c, i) => c === result[i]));
}

// candidates: the full remaining-answer set, used to score how well a guess splits them.
// guessPool: the words allowed to be picked AS the guess (excludes the true answer during
// generation, so a disambiguating clue guess can never spoil the board by being the answer).
function bestGuess(candidates, guessPool, rng) {
  if (guessPool.length === 0) guessPool = candidates;
  if (guessPool.length <= 2) return guessPool[0];
  const sample = guessPool.filter(() => rng() < 10 / guessPool.length);
  const pool = sample.length >= 2 ? sample : guessPool.slice(0, 2);
  let best = pool[0], bestScore = Infinity;
  for (const g of pool) {
    const buckets = {};
    for (const c of candidates) { const k = scoreGuess(g, c).join(''); buckets[k] = (buckets[k] || 0) + 1; }
    const s = Math.max(...Object.values(buckets));
    if (s < bestScore || (s === bestScore && guessPool.includes(g))) { bestScore = s; best = g; }
  }
  return best;
}

// lists: { words, allWords, answerPool }. Answers are drawn from answerPool (default: words);
// clues and the one-answer check always use allWords, the full set of valid guesses.
function generatePuzzle(seed, lists, forcedAnswer) {
  const answerPool = lists.answerPool || lists.words;
  const rng = seededRng(seed);
  // Always draw this, even when forcedAnswer overrides it: skipping it would shift
  // firstGuess into the position of a seed's near-frozen first draw (see seededRng),
  // collapsing sticky retries onto the same guess path instead of varying it.
  const drawnAnswer = answerPool[Math.floor(rng() * answerPool.length)];
  const answer = forcedAnswer || drawnAnswer;
  const starters = ['crane','slate','audio','raise','stare','stern','cloud','plant'];
  // Exclude the answer from the words that can be PICKED as a guess (starter or otherwise)
  // so a clue row can never literally spell out the answer before the player's typed a thing.
  const starterPool = starters.filter(w => w !== answer);
  const firstGuess = starterPool[Math.floor(rng() * starterPool.length)] || starters[0];
  // Solve against the full valid-guess pool, not just the answer list: narrowing only within that
  // can land on a candidate that's unique among answers but still matched by some other
  // valid guess, which isn't actually a solvable one-answer puzzle.
  let remaining = [...lists.allWords];
  // Free-mode guessing, not hard-mode: guesses can be ANY valid word, not just ones
  // consistent with clues revealed so far. Hoisted since it's the same set on every
  // iteration (only the answer is excluded, and that's fixed for this call).
  const freeGuessPool = lists.allWords.filter(w => w !== answer);
  const guesses = [], results = [];
  let attempts = 0;
  while (remaining.length > 1) {
    const g = attempts === 0 ? firstGuess : bestGuess(remaining, freeGuessPool, rng);
    const r = scoreGuess(g, answer);
    guesses.push(g); results.push(r);
    remaining = filterWords(remaining, g, r);
    attempts++;
  }
  const uniqueAcrossAll = remaining.length === 1 && remaining[0] === answer;
  return { answer, guesses, results, uniqueAcrossAll };
}

// Scored per DISTINCT LETTER (like the keyboard's aggregated state), not per tile: a letter
// guessed gray five times across five rows still only counts once. Green beats yellow beats
// dark, same priority the keyboard highlighting uses. Yellow escalates with repeat occurrences
// (each extra yellow reveal of the same letter tells the player it repeats in the answer);
// green escalates too, but board-wide across CONFIRMED POSITIONS rather than per letter: the
// 1st confirmed position costs 15, the 2nd costs 30, the 3rd costs 45, and so on (triangular),
// so a double letter fully revealed (e.g. both L's in LEVEL — 2 positions) or any second green
// elsewhere on the board gets sharply more expensive than the first.
function scorePuzzle(guesses, results, answer) {
  const letterStatus = {};
  const yellowCounts = {};
  const greenColumns = {};
  for (let r = 0; r < guesses.length; r++) {
    for (let c = 0; c < 5; c++) {
      const l = guesses[r][c], s = results[r][c];
      if (s === 'yellow') yellowCounts[l] = (yellowCounts[l] || 0) + 1;
      if (s === 'green') (greenColumns[l] || (greenColumns[l] = new Set())).add(c);
      if (!letterStatus[l] || letterStatus[l] === 'dark' || (letterStatus[l] === 'yellow' && s === 'green')) {
        letterStatus[l] = s;
      }
    }
  }
  let total = 0;
  let revealedLetterCount = 0;
  const allGreenColumns = new Set();
  for (const l in letterStatus) {
    const isVowel = VOWELS.has(l);
    const status = letterStatus[l];
    if (status === 'green') {
      for (const c of greenColumns[l]) allGreenColumns.add(c);
      revealedLetterCount++;
    } else if (status === 'dark') {
      total += isVowel ? SCORE_DARK_VOWEL : SCORE_DARK;
    } else {
      const extra = (yellowCounts[l] || 1) - 1;
      total += (isVowel ? SCORE_YELLOW_VOWEL : SCORE_YELLOW) + extra * SCORE_YELLOW_EXTRA;
      revealedLetterCount++;
    }
  }
  const n = allGreenColumns.size;
  total += SCORE_GREEN * n * (n + 1) / 2; // 1st green=15, 2nd=+30 (45 total), 3rd=+45 (90 total), ...
  // Every letter in the answer confirmed present (green OR yellow) means the whole word is
  // pinned down to an anagram search, even with zero greens on the board — just as much a
  // giveaway as seeing every position directly, so it gets the same flat penalty.
  if (revealedLetterCount >= new Set(answer).size) total += SCORE_ALL_REVEALED;
  return total;
}

function isPuzzleAccepted(puzzle, maxScore) {
  return puzzle.uniqueAcrossAll &&
    !(puzzle.guesses.length > 0 && puzzle.guesses[puzzle.guesses.length - 1] === puzzle.answer) &&
    scorePuzzle(puzzle.guesses, puzzle.results, puzzle.answer) <= maxScore;
}

// Keeps retrying the SAME answer word (new guess path each time, since seed+1 barely
// shifts the RNG's first draw but reshuffles everything after it) for up to
// MAX_TRIES_PER_WORD attempts before giving up and letting the next unforced draw
// pick a new word — by then the seed has advanced well past one answer-word's ~124-wide
// RNG bucket, so a new word is all but guaranteed.
function generateAcceptedPuzzle(seed, maxScore, lists) {
  let puzzle = generatePuzzle(seed, lists);
  let stickyAnswer = puzzle.answer;
  let triesOnWord = 1;
  while (!isPuzzleAccepted(puzzle, maxScore)) {
    seed = (seed % 2147483646) + 1;
    if (triesOnWord >= MAX_TRIES_PER_WORD) {
      puzzle = generatePuzzle(seed, lists);
      stickyAnswer = puzzle.answer;
      triesOnWord = 1;
    } else {
      puzzle = generatePuzzle(seed, lists, stickyAnswer);
      triesOnWord++;
    }
  }
  return puzzle;
}

// The puzzle the page shows for a day that has no saved word. publish-daily.js starts from
// this same puzzle, so the saved word and the page's backup agree.
function generateDailyPuzzle(dayKey, lists) {
  return generateAcceptedPuzzle(getDaySeed(dayKey), MAX_PUZZLE_SCORE_DAILY, lists);
}

if (typeof module !== 'undefined') {
  module.exports = { getDayKey, addDays, generateDailyPuzzle };
}
