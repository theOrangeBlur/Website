// Saves Final Wordle's daily words to Supabase (table daily_words) ahead of time, so a late
// GitHub Actions run never leaves a day without one.
//   node publish-daily.js [days ahead, default 7] [--dry]
// Needs SUPABASE_SERVICE_ROLE_KEY. Days that already have a word are never changed.

const fs = require('fs');
const path = require('path');
const { getDayKey, addDays, generateDailyPuzzle } = require('./puzzle-gen.js');

const REPEAT_AVOID_DAYS = 90; // don't reuse an answer that appeared in the last N days

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const ahead = Number(args.find(a => /^\d+$/.test(a)) ?? 7);
const URL = process.env.SUPABASE_URL || 'https://nsocmpzeccpoatrfddjf.supabase.co';
const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/^\uFEFF/, ''));
}

// Generating a puzzle can take long enough for the server to drop the idle connection, so
// network errors and 5xx responses get retried. Repeating a save is harmless (see saveWord).
async function request(url, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
      if (res.status < 500 || attempt === 3) return res;
    } catch (e) {
      if (attempt === 3) throw e;
    }
    await new Promise(r => setTimeout(r, attempt * 1000));
  }
}

async function fetchWords(from, to) {
  const res = await request(`${URL}/rest/v1/daily_words?select=date,word&date=gte.${from}&date=lte.${to}`, { headers });
  if (!res.ok) throw new Error(`reading saved words: HTTP ${res.status} ${await res.text()}`);
  return new Map((await res.json()).map(r => [Number(r.date), r.word.toLowerCase()]));
}

async function saveWord(row) {
  const res = await request(`${URL}/rest/v1/daily_words`, {
    method: 'POST',
    // ignore-duplicates: a word that's already saved is never replaced.
    headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`saving ${row.date}: HTTP ${res.status} ${await res.text()}`);
}

async function main() {
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set');

  const words = readJson('words.json');
  const allWords = [...new Set([...words, ...readJson('valid-guesses.json')])];
  const today = getDayKey();
  const days = Array.from({ length: ahead + 1 }, (_, i) => addDays(today, i));
  const last = days[days.length - 1];

  const saved = await fetchWords(addDays(today, -REPEAT_AVOID_DAYS), last);
  const missing = days.filter(d => !saved.has(d));
  console.log(`${today} to ${last}: ${missing.length ? 'missing ' + missing.join(', ') : 'every day already has a word'}`);

  for (const date of missing) {
    let puzzle = generateDailyPuzzle(date, { words, allWords });
    // Today's page is already showing this exact puzzle, so it's saved as is, repeat or not.
    // Later days can still swap a repeat for a fresh word.
    if (date > getDayKey()) {
      const cutoff = addDays(date, -REPEAT_AVOID_DAYS);
      const used = new Set([...saved].filter(([d]) => d >= cutoff).map(([, w]) => w));
      if (used.has(puzzle.answer)) {
        console.log(`${date}: first pick was used recently, redrawing`);
        const fresh = words.filter(w => !used.has(w));
        puzzle = generateDailyPuzzle(date, { words, allWords, answerPool: fresh.length ? fresh : words });
      }
    }
    const { answer, guesses, results } = puzzle;
    saved.set(date, answer);
    if (dry) {
      console.log(`${date}: ${answer} (${guesses.join(', ')})`);
      continue;
    }
    await saveWord({ date, word: answer, guesses, results });
    console.log(`${date}: saved`); // no word here: the Actions log is public
  }

  if (dry) return;
  const after = await fetchWords(today, last);
  const gaps = days.filter(d => !after.has(d));
  if (gaps.length) throw new Error(`still missing after saving: ${gaps.join(', ')}`);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
