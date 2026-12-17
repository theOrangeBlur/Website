let WORDS = [];
let VALID_GUESSES = new Set();
let ALL_WORDS = []; // WORDS ∪ VALID_GUESSES, deduped once words load


// Templates for the "copy score" share button — {score} is replaced with a mode-appropriate
// formatted string (a time like "1:23.4" for Daily, "N words" for Free Play). Add more freely.
const SHARE_PHRASES = [
  "I scored {score} today, eat my dust!",
  "{score}. Beat that, and I'll eat my shoe.",
  "{score}; which makes me Emmet's favorite.",
  "The legends are true. I got it in {score}.",
  "{score}, suckerrrrrrrrrr",
  "{score}; if ya ain't first, yer last.",
  "Look, ma, no hands! {score}",
  "{score}. Put that in your pipe and smoke it.",
  "{score}!! I'm so 3000 and 8, you're so 2000 and lateeeeee"
];

function buildShareText(scoreText) {
  const template = SHARE_PHRASES[Math.floor(Math.random() * SHARE_PHRASES.length)];
  return template.replace('{score}', scoreText) + '\n' + location.href;
}


function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const t = Math.floor((ms % 1000) / 100);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + t;
}

// getScoreText is a function, not a plain string, so the share text (and its randomly
// picked phrase) is generated fresh on every click rather than frozen at button-creation time.
function createShareButton(getScoreText) {
  const btn = document.createElement('button');
  btn.className = 'share-btn';
  btn.textContent = 'copy score';
  let resetTimer = null;
  let fallbackEl = null;
  btn.addEventListener('click', async () => {
    const text = buildShareText(getScoreText());
    clearTimeout(resetTimer);
    if (fallbackEl) { fallbackEl.remove(); fallbackEl = null; }
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'copied!';
      btn.classList.add('copied');
      resetTimer = setTimeout(() => { btn.textContent = 'copy score'; btn.classList.remove('copied'); }, 2000);
    } catch (e) {
      fallbackEl = document.createElement('textarea');
      fallbackEl.className = 'share-fallback';
      fallbackEl.value = text;
      fallbackEl.readOnly = true;
      btn.insertAdjacentElement('afterend', fallbackEl);
      fallbackEl.focus(); fallbackEl.select();
      btn.textContent = 'select & copy below';
      btn.classList.add('copied');
    }
  });
  return btn;
}

function getDeviceId() {
  let id = localStorage.getItem('wordle_device_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('wordle_device_id', id);
  }
  return id;
}

async function authHeader() {
  if (window.Auth) {
    try { return await window.Auth.getAuthHeader(); } catch {}
  }
  return `Bearer ${window.SUPABASE_ANON_KEY}`;
}

async function getUserId() {
  if (!window.Auth) return null;
  try {
    const session = await window.Auth.getSession();
    return session ? session.user.id : null;
  } catch { return null; }
}

// Start the arcade name box at the account's username, squeezed to arcade
// form (letters only, 6 max). It stays editable, and isn't touched once typed in.
async function prefillArcadeName(inp) {
  if (!window.Auth || !window.Auth.getUsername) return;
  try {
    const username = await window.Auth.getUsername();
    const arcade = (username || '').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 6);
    if (arcade && !inp.value) inp.value = arcade;
  } catch {}
}

// The names EMMET and BIGRED are reserved for Emmet. Resolves true, after
// telling them off under the name box, when someone else tries one.
async function rejectReservedName(name, inp) {
  if (!window.Auth || !window.Auth.isNameReserved) return false;
  let reserved = false;
  try { reserved = await window.Auth.isNameReserved(name); } catch {}
  if (!reserved) return false;
  let msg = inp.parentNode.querySelector('.arcade-error-text');
  if (!msg) {
    msg = document.createElement('div'); msg.className = 'arcade-error-text';
    inp.insertAdjacentElement('afterend', msg);
  }
  msg.textContent = 'nice try, bucko!';
  inp.value = '';
  inp.focus();
  return true;
}

async function fetchTodayScores(dayKey = getDayKey()) {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return [];
  try {
    const date = String(dayKey);
    const url = `${window.SUPABASE_URL}/rest/v1/wordle_scores?date=eq.${date}&order=time_ms.asc&limit=20`;
    const res = await fetch(url, {
      headers: {
        'apikey': window.SUPABASE_ANON_KEY,
        'Authorization': await authHeader()
      }
    });
    return res.ok ? await res.json() : [];
  } catch { return []; }
}

async function fetchDeviceScore() {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return null;
  try {
    const date = String(getDayKey());
    // Match by user_id too (not just device_id) so a puzzle solved on one signed-in
    // device shows as solved on any other device signed into the same account.
    const userId = await getUserId();
    const idFilter = userId
      ? `or=(device_id.eq.${getDeviceId()},user_id.eq.${userId})`
      : `device_id=eq.${getDeviceId()}`;
    const url = `${window.SUPABASE_URL}/rest/v1/wordle_scores?date=eq.${date}&${idFilter}&limit=1`;
    const res = await fetch(url, {
      headers: {
        'apikey': window.SUPABASE_ANON_KEY,
        'Authorization': await authHeader()
      }
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows.length ? rows[0] : null;
  } catch { return null; }
}

async function insertScore(name, timeMs, guesses) {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return false;
  try {
    const res = await fetch(`${window.SUPABASE_URL}/rest/v1/wordle_scores`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'apikey': window.SUPABASE_ANON_KEY,
        'Authorization': await authHeader(),
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({ date: String(getDayKey()), name: name.toUpperCase().slice(0, 6), time_ms: timeMs, guesses, device_id: getDeviceId(), user_id: await getUserId() })
    });
    if (!res.ok) { console.error('insertScore failed:', res.status, await res.text()); return false; }
    reportDailySolveCount();
    checkGiantSlayer();
    return true;
  } catch (e) { console.error('insertScore error:', e); return false; }
}

// Feeds "The Regular" award: how many daily puzzles this account has solved.
async function reportDailySolveCount() {
  const userId = await getUserId();
  if (!userId || !window.Awards) return;
  try {
    const url = `${window.SUPABASE_URL}/rest/v1/wordle_scores?select=date&user_id=eq.${userId}`;
    const res = await fetch(url, { headers: { 'apikey': window.SUPABASE_ANON_KEY, 'Authorization': await authHeader() } });
    if (!res.ok) return;
    const days = new Set((await res.json()).map(r => r.date));
    Awards.progress('wordle_regular', days.size, 10);
  } catch {}
}

// Checked after a solve and on return visits, since the other side of the
// comparison may not have posted their time until later in the day.
async function checkGiantSlayer() {
  if (!window.Auth || !window.Awards || !await getUserId()) return;
  try {
    const { data, error } = await window.Auth.rpc('my_giants_slain', { p_device_id: getDeviceId() });
    if (!error && data > 0) Awards.unlock('h_g6');
  } catch {}
}

async function fetchFreeScores() {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return [];
  try {
    const url = `${window.SUPABASE_URL}/rest/v1/wordle_freeplay_scores?order=score.desc&limit=10`;
    const res = await fetch(url, {
      headers: { 'apikey': window.SUPABASE_ANON_KEY, 'Authorization': await authHeader() }
    });
    return res.ok ? await res.json() : [];
  } catch { return []; }
}

async function fetchDeviceFreeScore() {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return null;
  try {
    // Match by user_id too (not just device_id) so a best score set on one signed-in
    // device is recognized on any other device signed into the same account.
    const userId = await getUserId();
    const idFilter = userId
      ? `or=(device_id.eq.${getDeviceId()},user_id.eq.${userId})`
      : `device_id=eq.${getDeviceId()}`;
    const url = `${window.SUPABASE_URL}/rest/v1/wordle_freeplay_scores?${idFilter}&limit=1`;
    const res = await fetch(url, {
      headers: { 'apikey': window.SUPABASE_ANON_KEY, 'Authorization': await authHeader() }
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows.length ? rows[0] : null;
  } catch { return null; }
}

async function submitFreeScore(name, score) {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return;
  try {
    const existing = await fetchDeviceFreeScore();
    if (existing && existing.score >= score) return;
    const cleanName = (name || '---').toUpperCase().slice(0, 6);
    const userId = await getUserId();
    if (existing) {
      // Update the row that was actually found — it may belong to a different
      // device_id than this one if it was matched via user_id.
      const res = await fetch(
        `${window.SUPABASE_URL}/rest/v1/wordle_freeplay_scores?device_id=eq.${existing.device_id}`,
        {
          method: 'PATCH',
          headers: {
            'apikey': window.SUPABASE_ANON_KEY,
            'Authorization': await authHeader(),
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal'
          },
          body: JSON.stringify({ name: cleanName, score, user_id: userId })
        }
      );
      if (!res.ok) console.error('updateFreeScore failed:', res.status, await res.text());
    } else {
      const res = await fetch(`${window.SUPABASE_URL}/rest/v1/wordle_freeplay_scores`, {
        method: 'POST',
        headers: {
          'apikey': window.SUPABASE_ANON_KEY,
          'Authorization': await authHeader(),
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({ device_id: getDeviceId(), name: cleanName, score, user_id: userId })
      });
      if (!res.ok) console.error('insertFreeScore failed:', res.status, await res.text());
    }
  } catch (e) { console.error('submitFreeScore error:', e); }
}

// Usernames for the signed-in players on a board, so their names can link
// to their profiles. Scores posted while signed out stay plain text.
async function fetchProfileNames(userIds) {
  if (!window.Auth || !window.Auth.usernamesFor) return new Map();
  try { return await window.Auth.usernamesFor(userIds); } catch { return new Map(); }
}

function nameCell(name, userId, usernames) {
  const td = document.createElement('td');
  const username = userId ? usernames.get(userId) : null;
  td.appendChild(window.AuthWidget ? window.AuthWidget.profileLink(username, name) : document.createTextNode(name));
  return td;
}

async function renderFreeLeaderboard() {
  const el = document.getElementById('leaderboard');
  if (!el) return;
  el.style.display = '';
  el.innerHTML = '<div class="lb-loading">loading scores...</div>';
  const scores = await fetchFreeScores();
  const usernames = await fetchProfileNames(scores.map(s => s.user_id));
  el.innerHTML = '';
  const title = document.createElement('div'); title.className = 'lb-title'; title.textContent = 'all-time best'; el.appendChild(title);
  if (!scores.length) {
    const empty = document.createElement('div'); empty.className = 'lb-empty'; empty.textContent = 'no scores yet'; el.appendChild(empty); return;
  }
  const table = document.createElement('table'); table.className = 'lb-table';
  const header = document.createElement('tr'); header.className = 'lb-header';
  ['#', 'NAME', 'WORDS'].forEach(h => { const th = document.createElement('th'); th.textContent = h; header.appendChild(th); });
  table.appendChild(header);
  scores.forEach((s, i) => {
    const tr = document.createElement('tr'); tr.className = 'lb-row';
    const rank = document.createElement('td'); rank.textContent = i + 1; tr.appendChild(rank);
    tr.appendChild(nameCell(s.name, s.user_id, usernames));
    const words = document.createElement('td'); words.textContent = s.score; tr.appendChild(words);
    table.appendChild(tr);
  });
  el.appendChild(table);
}

async function renderLeaderboard(solved = false) {
  const root = document.getElementById('leaderboard');
  if (!root) return;
  if (!window.MonthBoard) return drawDailyBoard(root, solved);
  // A past day's times are always shown: that puzzle can't be chased any more.
  return window.MonthBoard.mount(root, 'wordle', (el, dayKey, isToday) =>
    drawDailyBoard(el, solved || isToday === false, dayKey, isToday !== false));
}

async function drawDailyBoard(lb, solved, dayKey = getDayKey(), isToday = true) {
  lb.innerHTML = '<div class="lb-loading">loading scores...</div>';
  const [scores, marks] = await Promise.all([
    fetchTodayScores(dayKey),
    window.MonthBoard ? window.MonthBoard.marks('wordle') : null
  ]);
  const usernames = await fetchProfileNames(scores.map(s => s.user_id));
  if (!scores.length) {
    lb.innerHTML = `<div class="lb-empty">${isToday ? 'no scores yet today' : 'no scores that day'}</div>`;
    return;
  }
  const table = document.createElement('table'); table.className = 'lb-table';
  const header = document.createElement('tr'); header.className = 'lb-header';
  ['#', 'NAME', 'TIME'].forEach(h => {
    const th = document.createElement('th'); th.textContent = h; header.appendChild(th);
  });
  table.appendChild(header);
  scores.forEach((s, i) => {
    const tr = document.createElement('tr'); tr.className = 'lb-row';
    const rank = document.createElement('td'); rank.textContent = i + 1; tr.appendChild(rank);
    const nameTd = nameCell(s.name, s.user_id, usernames);
    if (marks) nameTd.appendChild(window.MonthBoard.badges(s.user_id, marks));
    tr.appendChild(nameTd);
    const time = document.createElement('td'); time.textContent = solved ? formatTime(s.time_ms) : '—'; tr.appendChild(time);
    table.appendChild(tr);
  });
  lb.innerHTML = '';
  const title = document.createElement('div'); title.className = 'lb-title'; title.textContent = isToday ? "today's scores" : 'scores';
  lb.appendChild(title);
  lb.appendChild(table);
}

let dailySolvedToday = false; // whether this device/account has solved today's daily puzzle

async function recheckDailySolved() {
  if (currentMode !== 'daily' || dailySolvedToday) return;
  const deviceScore = await fetchDeviceScore();
  if (deviceScore) {
    dailySolvedToday = true;
    buildGame('daily');
  }
}

// A daily solved signed out has no account on it, so it wouldn't count toward the
// month. Once signed in, claim today's/yesterday's solves from this browser.
async function claimDailyScores() {
  if (!window.Auth || !window.Auth.rpc || !await getUserId()) return;
  try {
    const { data, error } = await window.Auth.rpc('claim_wordle_scores', { p_device_id: getDeviceId() });
    if (!error && data > 0 && currentMode === 'daily') renderLeaderboard(dailySolvedToday);
  } catch {}
}

function showNameModal(timeMs, totalGuesses, dayKey, setNameTarget) {
  const overlay = document.createElement('div'); overlay.className = 'arcade-overlay';
  const card = document.createElement('div'); card.className = 'arcade-card';
  const heading = document.createElement('div'); heading.className = 'arcade-heading'; heading.textContent = 'enter your name';
  const timeDisplay = document.createElement('div'); timeDisplay.className = 'arcade-time';
  timeDisplay.textContent = formatTime(timeMs);
  const nameInp = document.createElement('input');
  nameInp.className = 'arcade-input'; nameInp.maxLength = 6; nameInp.placeholder = '______';
  nameInp.autocomplete = 'off'; nameInp.spellcheck = false;
  nameInp.addEventListener('input', () => { nameInp.value = nameInp.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 6); });
  prefillArcadeName(nameInp);
  const btnRow = document.createElement('div'); btnRow.className = 'arcade-btns';
  const submitBtn = document.createElement('button'); submitBtn.className = 'arcade-btn arcade-btn-primary'; submitBtn.textContent = 'submit';
  const skipBtn = document.createElement('button'); skipBtn.className = 'arcade-btn'; skipBtn.textContent = 'skip';
  let submitting = false;
  function showInscribingState() {
    card.innerHTML = '';
    const h = document.createElement('div'); h.className = 'arcade-heading'; h.textContent = 'submitting';
    const spinner = document.createElement('div'); spinner.className = 'arcade-spinner';
    const text = document.createElement('div'); text.className = 'arcade-inscribe-text';
    text.textContent = 'Your score is being inscribed into the annuls of fwordle history...';
    card.appendChild(h); card.appendChild(spinner); card.appendChild(text);
  }
  function showRetryState(name) {
    card.innerHTML = '';
    const h = document.createElement('div'); h.className = 'arcade-heading'; h.textContent = 'submission failed';
    const msg = document.createElement('div'); msg.className = 'arcade-error-text';
    msg.textContent = "couldn't save your score — check your connection";
    const row = document.createElement('div'); row.className = 'arcade-btns';
    const retryBtn = document.createElement('button'); retryBtn.className = 'arcade-btn arcade-btn-primary'; retryBtn.textContent = 'retry';
    const giveUpBtn = document.createElement('button'); giveUpBtn.className = 'arcade-btn'; giveUpBtn.textContent = 'skip';
    retryBtn.addEventListener('click', () => attemptSubmit(name));
    giveUpBtn.addEventListener('click', doSkip);
    row.appendChild(retryBtn); row.appendChild(giveUpBtn);
    card.appendChild(h); card.appendChild(msg); card.appendChild(row);
  }
  async function finish() {
    overlay.remove();
    dailySolvedToday = true;
    await renderLeaderboard(true);
    const lbEl = document.getElementById('leaderboard');
    const shareBtn = createShareButton(() => formatTime(timeMs));
    lbEl.insertAdjacentElement('afterend', shareBtn);
    shareBtn.insertAdjacentElement('afterend', createNextWordCountdown());
    lbEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  async function attemptSubmit(name) {
    showInscribingState();
    const ok = await insertScore(name, timeMs, totalGuesses);
    if (!ok) { showRetryState(name); return; }
    localStorage.setItem(dayKey, JSON.stringify({ timeMs, guesses: totalGuesses, name }));
    await finish();
  }
  async function doSubmit() {
    if (submitting) return;
    submitting = true;
    const name = nameInp.value || 'AAA';
    if (await rejectReservedName(name, nameInp)) { submitting = false; return; }
    if (setNameTarget) setNameTarget(null);
    await attemptSubmit(name);
  }
  async function doSkip() {
    if (setNameTarget) setNameTarget(null);
    localStorage.setItem(dayKey, JSON.stringify({ timeMs, guesses: totalGuesses }));
    await finish();
  }
  submitBtn.addEventListener('click', doSubmit);
  nameInp.addEventListener('keydown', e => { if (e.key === 'Enter') doSubmit(); });
  skipBtn.addEventListener('click', doSkip);
  btnRow.appendChild(submitBtn); btnRow.appendChild(skipBtn);
  card.appendChild(heading); card.appendChild(timeDisplay); card.appendChild(nameInp); card.appendChild(btnRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  if (setNameTarget) setNameTarget(nameInp);
  setTimeout(() => nameInp.focus(), 50);
}

function showFreeNameModal(score) {
  const overlay = document.createElement('div'); overlay.className = 'arcade-overlay';
  const card = document.createElement('div'); card.className = 'arcade-card';
  const heading = document.createElement('div'); heading.className = 'arcade-heading'; heading.textContent = 'new best!';
  const scoreDisplay = document.createElement('div'); scoreDisplay.className = 'arcade-time';
  scoreDisplay.textContent = score + ' word' + (score === 1 ? '' : 's') + ' in 5 minutes';
  const nameInp = document.createElement('input');
  nameInp.className = 'arcade-input'; nameInp.maxLength = 6; nameInp.placeholder = '______';
  nameInp.autocomplete = 'off'; nameInp.spellcheck = false;
  nameInp.addEventListener('input', () => { nameInp.value = nameInp.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 6); });
  prefillArcadeName(nameInp);
  const btnRow = document.createElement('div'); btnRow.className = 'arcade-btns';
  const submitBtn = document.createElement('button'); submitBtn.className = 'arcade-btn arcade-btn-primary'; submitBtn.textContent = 'submit';
  const skipBtn = document.createElement('button'); skipBtn.className = 'arcade-btn'; skipBtn.textContent = 'skip';
  let saving = false;
  async function doSave(name) {
    if (saving) return;
    saving = true;
    if (await rejectReservedName(name, nameInp)) { saving = false; return; }
    overlay.remove();
    await submitFreeScore(name, score);
    await renderFreeLeaderboard();
    const lb = document.getElementById('leaderboard');
    if (lb) {
      lb.insertAdjacentElement('afterend', createShareButton(() => score + ' word' + (score === 1 ? '' : 's')));
      lb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  submitBtn.addEventListener('click', () => doSave(nameInp.value));
  nameInp.addEventListener('keydown', e => { if (e.key === 'Enter') doSave(nameInp.value); });
  skipBtn.addEventListener('click', () => doSave(''));
  btnRow.appendChild(submitBtn); btnRow.appendChild(skipBtn);
  card.appendChild(heading); card.appendChild(scoreDisplay); card.appendChild(nameInp); card.appendChild(btnRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  setTimeout(() => nameInp.focus(), 50);
}

function createNextWordCountdown() {
  const el = document.createElement('div'); el.className = 'next-word-timer';
  let intervalId;
  function update() {
    const nextBoundary = dayKeyToDate(addDays(getDayKey(), 1)).getTime() + 5 * 60 * 60 * 1000;
    const remaining = nextBoundary - Date.now();
    if (remaining <= 0) {
      el.textContent = 'new challenge available — refresh this page!';
      clearInterval(intervalId);
      return;
    }
    const totalSec = Math.floor(remaining / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    el.textContent = `incoming challenge: ${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  update();
  intervalId = setInterval(update, 1000);
  return el;
}

function showDailyRecap(saved, root) {
  const msg = document.createElement('div'); msg.className = 'daily-recap';
  const line1 = document.createElement('div'); line1.className = 'recap-solved'; line1.textContent = 'already solved today';
  const line2 = document.createElement('div'); line2.className = 'recap-stats';
  const timeMs = saved.time_ms !== undefined ? saved.time_ms : saved.timeMs;
  line2.textContent = (saved.name ? saved.name + ' — ' : '') + formatTime(timeMs);
  msg.appendChild(line1); msg.appendChild(line2);
  msg.appendChild(createNextWordCountdown());
  msg.appendChild(createShareButton(() => formatTime(timeMs)));
  root.appendChild(msg);
}

function startFreeSession() {
  freeSession.active = true;
  freeSession.startTime = Date.now();
  freeSession.wordsSolved = 0;
  freeSession.sessionDone = false;
  const timerEl = document.getElementById('fp-timer');
  const scoreEl = document.getElementById('fp-score');
  if (scoreEl) scoreEl.textContent = '0 solved';
  clearInterval(freeSession.timerInterval);
  freeSession.timerInterval = setInterval(() => {
    const remaining = Math.max(0, FREE_SESSION_MS - (Date.now() - freeSession.startTime));
    const s = Math.ceil(remaining / 1000);
    if (timerEl) {
      timerEl.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      timerEl.classList.toggle('fp-timer-warn', remaining <= 60000 && remaining > 0);
    }
    if (remaining <= 0) {
      clearInterval(freeSession.timerInterval);
      freeSession.active = false;
      freeSession.sessionDone = true;
      endFreeSession();
    }
  }, 100);
}

function endFreeSession() {
  const timerEl = document.getElementById('fp-timer');
  if (timerEl) { timerEl.textContent = '0:00'; timerEl.classList.remove('fp-timer-warn'); timerEl.classList.add('fp-timer-done'); }
  const inp = document.querySelector('.ginput');
  const gbtn = document.querySelector('.gbtn');
  const revBtn = document.querySelector('.reveal-btn');
  if (inp) inp.disabled = true;
  if (gbtn) gbtn.disabled = true;
  if (revBtn) revBtn.style.display = 'none';
  const score = freeSession.wordsSolved;
  // Counts toward opening up the free play comments.
  if (window.Awards) Awards.tally('wordle_free_plays', 1);
  setTimeout(async () => {
    const [lb, deviceScore] = await Promise.all([fetchFreeScores(), fetchDeviceFreeScore()]);
    const qualifiesForBoard = score > 0 && (lb.length < 10 || score > lb[lb.length - 1].score);
    const beatPersonalBest = score > 0 && (!deviceScore || score > deviceScore.score);
    if (qualifiesForBoard || beatPersonalBest) {
      showFreeNameModal(score);
    } else {
      await renderFreeLeaderboard();
      const lb = document.getElementById('leaderboard');
      if (lb) lb.insertAdjacentElement('afterend', createShareButton(() => score + ' word' + (score === 1 ? '' : 's')));
    }
  }, 800);
}

function prefetchNextFreePuzzle() {
  if (prefetchInProgress || prefetchedPuzzle) return;
  prefetchInProgress = true;
  setTimeout(() => {
    const seed = Math.floor(Math.random() * 2147483646) + 1;
    prefetchedPuzzle = generateAcceptedPuzzle(seed, MAX_PUZZLE_SCORE_FREE, { words: WORDS, allWords: ALL_WORDS });
    prefetchInProgress = false;
  }, 0);
}

// Each day's puzzle gets its own thread, kept shut until the word is out of
// the bag (solved or revealed) so nobody reads a spoiler. Free play shares one.
// Stepping the scoreboard back to a past day shows that day's thread instead:
// those puzzles are over, so there's nothing left to spoil.
let wordleCommentsMode = 'daily', wordleCommentsOpen = false, boardPastDay = null;
function showWordleComments(mode, open) {
  wordleCommentsMode = mode;
  wordleCommentsOpen = !!open;
  const slot = document.getElementById('wordle-comments');
  const note = document.getElementById('wordle-comments-note');
  if (!slot || !note || !window.Comments) return;
  const past = mode === 'daily' && boardPastDay;
  const show = mode === 'free' || open || !!past;
  slot.hidden = !show;
  note.hidden = show;
  if (mode === 'free') Comments.mount(slot, 'wordle_free', 'freeplay');
  else if (past) Comments.mount(slot, 'wordle_daily', String(past.key), { label: past.label });
  else if (open) Comments.mount(slot, 'wordle_daily', String(getDayKey()));
}

// The daily scoreboard's day arrows (shared/month-board.js). Week and month
// views go back to today's thread.
document.addEventListener('monthboard:change', e => {
  const d = e.detail || {};
  boardPastDay = d.view === 'day' && !d.isToday ? { key: d.key, label: d.label } : null;
  if (wordleCommentsMode === 'daily') showWordleComments('daily', wordleCommentsOpen);
});

// The saved puzzle for a day (see publish-daily.js), or null if there isn't one. A failed
// request gets one more try, so a network blip doesn't drop us to the backup generator.
async function fetchSavedWord(dayKey) {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 800));
    try {
      const res = await fetch(
        `${window.SUPABASE_URL}/rest/v1/daily_words?date=eq.${dayKey}&select=word,guesses,results`,
        { headers: { 'apikey': window.SUPABASE_ANON_KEY, 'Authorization': await authHeader() } }
      );
      if (res.ok) return (await res.json())[0] || null;
    } catch {}
  }
  return null;
}

async function buildGame(mode) {
  const root = document.getElementById('root');
  root.innerHTML = '<div style="color:var(--text2);font-size:11px;letter-spacing:.2em;padding:80px 0">loading...</div>';
  const lb = document.getElementById('leaderboard');

  if (mode === 'daily') {
    lb.style.display = '';
    const deviceScore = await fetchDeviceScore();
    dailySolvedToday = !!deviceScore;
    showWordleComments('daily', !!deviceScore);
    if (deviceScore) {
      checkGiantSlayer();
      root.innerHTML = '';
      showDailyRecap(deviceScore, root);
      renderLeaderboard(true);
      return;
    }
    root.innerHTML = '';
    renderLeaderboard(false);
  } else {
    showWordleComments('free');
    renderFreeLeaderboard();  // async, fire-and-forget here
    document.getElementById('free-play-bar').style.display = '';
    if (!freeSession.active && !freeSession.sessionDone) startFreeSession();
  }

  let puzzle = null;
  if (mode === 'daily') {
    const saved = await fetchSavedWord(getDayKey());
    if (saved?.guesses) {
      puzzle = { answer: saved.word, guesses: saved.guesses, results: saved.results, uniqueAcrossAll: true };
    }
  }
  if (!puzzle) {
    if (mode === 'free' && prefetchedPuzzle) {
      puzzle = prefetchedPuzzle;
      prefetchedPuzzle = null;
    } else {
      const lists = { words: WORDS, allWords: ALL_WORDS };
      puzzle = mode === 'daily'
        ? generateDailyPuzzle(getDayKey(), lists)
        : generateAcceptedPuzzle(Math.floor(Math.random() * 2147483646) + 1, MAX_PUZZLE_SCORE_FREE, lists);
    }
  }
  const { answer, guesses, results } = puzzle;
  let nameTarget = null;

  const board = document.createElement('div'); board.className = 'board';
  for (let r = 0; r < guesses.length; r++) {
    const row = document.createElement('div'); row.className = 'row';
    for (let c = 0; c < 5; c++) {
      const t = document.createElement('div');
      t.className = 'tile ' + results[r][c];
      t.textContent = guesses[r][c].toUpperCase();
      row.appendChild(t);
    }
    board.appendChild(row);
  }
  const inputRowEl = document.createElement('div'); inputRowEl.className = 'row';
  const inputTiles = [];
  for (let c = 0; c < 5; c++) {
    const t = document.createElement('div'); t.className = 'tile empty'; t.id = 'it' + c;
    inputTiles.push(t); inputRowEl.appendChild(t);
  }
  board.appendChild(inputRowEl);
  root.appendChild(board);

  const winMsg = document.createElement('div'); winMsg.className = 'win-msg'; winMsg.textContent = 'correct!'; root.appendChild(winMsg);
  const fb = document.createElement('div'); fb.className = 'fb'; root.appendChild(fb);
  const ct = document.createElement('div'); ct.className = 'ct'; ct.textContent = 'what is the word?'; root.appendChild(ct);

  const gw = document.createElement('div'); gw.className = 'guess-wrap';
  const gl = document.createElement('div'); gl.className = 'glabel'; gl.textContent = 'your guess';
  const gr = document.createElement('div'); gr.className = 'ginput-row';
  const inp = document.createElement('input');
  inp.className = 'ginput'; inp.maxLength = 5; inp.placeholder = '?????';
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.inputMode = 'none';
  const gbtn = document.createElement('button'); gbtn.className = 'gbtn'; gbtn.textContent = 'guess';
  gr.appendChild(inp); gr.appendChild(gbtn); gw.appendChild(gl); gw.appendChild(gr); root.appendChild(gw);

  const revBtn = document.createElement('button'); revBtn.className = 'reveal-btn'; revBtn.textContent = mode === 'free' ? 'skip this word' : 'reveal the answer'; root.appendChild(revBtn);
  const revWord = document.createElement('div'); revWord.className = 'revealed'; revWord.textContent = answer.toUpperCase(); root.appendChild(revWord);

  const kb = document.createElement('div'); kb.className = 'kb';
  const kbLayout = [['q','w','e','r','t','y','u','i','o','p'],['a','s','d','f','g','h','j','k','l'],['z','x','c','v','b','n','m']];
  const kbMap = {};
  kbLayout.forEach((row, rowIdx) => {
    const div = document.createElement('div'); div.className = 'kb-row';
    row.forEach(k => {
      const btn = document.createElement('button'); btn.className = 'kk'; btn.textContent = k.toUpperCase(); btn.dataset.k = k;
      btn.addEventListener('click', () => { if (nameTarget) { if (nameTarget.value.length < 6) nameTarget.value += k.toUpperCase(); return; } if (inp.value.length < 5 && !gbtn.disabled) { inp.value += k; updateTiles(inp.value); } });
      kbMap[k] = btn; div.appendChild(btn);
    });
    if (rowIdx === 2) {
      const bksp = document.createElement('button'); bksp.className = 'kk kk-bksp'; bksp.textContent = '⌫';
      bksp.addEventListener('click', () => { if (nameTarget) { nameTarget.value = nameTarget.value.slice(0, -1); return; } if (!gbtn.disabled && inp.value.length > 0) { inp.value = inp.value.slice(0, -1); updateTiles(inp.value); } });
      div.appendChild(bksp);
    }
    kb.appendChild(div);
  });
  root.appendChild(kb);

  if (mode === 'daily' && dailyStartTime === null) {
    board.style.display = 'none';
    ct.style.display = 'none';
    gw.style.display = 'none';
    revBtn.style.display = 'none';
    kb.style.display = 'none';
    const startContainer = document.createElement('div');
    startContainer.className = 'start-container';
    const startBtn = document.createElement('button');
    startBtn.className = 'start-btn';
    startBtn.textContent = 'BEGIN';
    startBtn.addEventListener('click', () => {
      const now = Date.now();
      dailyStartTime = now;
      startTime = now;
      localStorage.setItem('wordle_start_' + getDayKey(), now);
      startContainer.remove();
      board.style.display = '';
      ct.style.display = '';
      gw.style.display = '';
      revBtn.style.display = '';
      kb.style.display = '';
      if (!('ontouchstart' in window)) inp.focus();
    });
    startContainer.appendChild(startBtn);
    root.appendChild(startContainer);
  } else if (!('ontouchstart' in window)) {
    inp.focus();
  }
  if (mode === 'free') prefetchNextFreePuzzle();

  if (mode === 'free' && freeSession.sessionDone) {
    gbtn.disabled = true; inp.disabled = true;
  }

  const usedLetters = {};
  for (let r = 0; r < guesses.length; r++) {
    for (let c = 0; c < 5; c++) {
      const l = guesses[r][c], s = results[r][c];
      if (!usedLetters[l] || usedLetters[l] === 'dark' || (usedLetters[l] === 'yellow' && s === 'green')) usedLetters[l] = s;
    }
  }
  Object.entries(usedLetters).forEach(([l, s]) => {
    if (kbMap[l]) kbMap[l].className = 'kk ' + (s === 'green' ? 'green' : s === 'yellow' ? 'yellow' : 'used');
  });

  let guessCount = 0, won = false, startTime = mode === 'daily' ? dailyStartTime : null;

  function updateTiles(val) {
    for (let c = 0; c < 5; c++) {
      const t = inputTiles[c];
      t.textContent = val[c] ? val[c].toUpperCase() : '';
      t.className = 'tile ' + (val[c] ? 'active-input' : 'empty');
    }
  }

  function shake() { inputTiles.forEach(t => { t.classList.add('shake'); setTimeout(() => t.classList.remove('shake'), 350); }); }
  function setFb(msg, cls) { fb.textContent = msg; fb.className = 'fb ' + (cls || ''); }
  function playThud() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(90, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.45, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.22);
    } catch(e) {}
  }

  function submit() {
    if (won || gbtn.disabled) return;
    const val = inp.value.toLowerCase().trim();
    if (val.length !== 5) { setFb('need 5 letters', 'warn'); return; }
    if (!VALID_GUESSES.has(val) && !WORDS.includes(val)) { setFb('not in word list', 'warn'); shake(); return; }
    const fitsClues = guesses.every((g, i) => filterWords([val], g, results[i]).length === 1);
    if (!fitsClues) { setFb('contradicts the clues', 'warn'); shake(); return; }
    guessCount++;
    if (val === answer) {
      won = true;
      inputTiles.forEach((t, i) => {
        t.textContent = val[i].toUpperCase();
        t.className = 'tile green';
        setTimeout(() => t.classList.add('win-bounce'), i * 80);
      });
      winMsg.style.display = 'block';
      setFb('', '');
      ct.textContent = '';
      gbtn.disabled = true; inp.disabled = true; revBtn.style.display = 'none';
      if (mode === 'daily') {
        if (window.Awards) Awards.unlock('wordle_daily');
        showWordleComments('daily', true);
        const timeMs = startTime ? Date.now() - startTime : 0;
        const dayKey = 'wordle_' + getDayKey();
        winMsg.insertAdjacentElement('afterend', createShareButton(() => formatTime(timeMs)));
        setTimeout(() => showNameModal(timeMs, guessCount, dayKey, t => { nameTarget = t; }), 800);
      } else if (mode === 'free') {
        freeSession.wordsSolved++;
        const scoreEl = document.getElementById('fp-score');
        if (scoreEl) scoreEl.textContent = freeSession.wordsSolved + ' solved';
        if (freeSession.wordsSolved >= 10 && window.Awards) Awards.unlock('wordle_free10');
        if (!freeSession.sessionDone) {
          setTimeout(() => { if (!freeSession.sessionDone) buildGame('free'); }, 1000);
        }
      }
    } else {
      setFb('not the word', 'err'); shake();
      ct.textContent = 'keep going';
      if (guessCount >= 3) revBtn.style.display = 'block';
    }
    if (!won) { inp.value = ''; updateTiles(''); inp.focus(); }
  }

  inp.addEventListener('input', () => {
    inp.value = inp.value.replace(/[^a-zA-Z]/g, '').toLowerCase().slice(0, 5);
    updateTiles(inp.value);
    setFb('', '');
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { submit(); return; }
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    const isNonLetter = !/[a-zA-Z]/.test(e.key);
    const isDarkLetter = /[a-zA-Z]/.test(e.key) && usedLetters[e.key.toLowerCase()] === 'dark';
    if (isNonLetter || isDarkLetter) {
      e.preventDefault();
      const idx = inp.value.length;
      if (idx < 5) {
        const t = inputTiles[idx];
        t.textContent = e.key.toUpperCase();
        t.classList.remove('invalid'); void t.offsetWidth;
        t.className = 'tile invalid';
        playThud();
        setTimeout(() => { t.textContent = ''; t.className = 'tile empty'; }, 500);
      } else {
        playThud();
      }
    }
  });
  gbtn.addEventListener('click', submit);
  revBtn.addEventListener('click', () => {
    revWord.style.display = 'block'; revBtn.style.display = 'none';
    inp.disabled = true; gbtn.disabled = true;
    if (mode === 'free' && !freeSession.sessionDone) {
      ct.textContent = 'skipped';
      setFb('', '');
      setTimeout(() => { if (!freeSession.sessionDone) buildGame('free'); }, 1200);
    } else {
      ct.textContent = 'better luck tomorrow';
      setFb('', '');
      showWordleComments('daily', true);
    }
  });
  if (mode === 'free') {
    setTimeout(() => { if (!won && !freeSession.sessionDone) revBtn.style.display = 'block'; }, 30000);
  }
}

let currentMode = 'daily';
let dailyStartTime = null;
let wordsReady = false;
let prefetchedPuzzle = null;
let prefetchInProgress = false;

const FREE_SESSION_MS = 5 * 60 * 1000;
let freeSession = { active: false, startTime: null, wordsSolved: 0, timerInterval: null, sessionDone: false };

(async function init() {
  const [wordsRes, guessesRes] = await Promise.all([
    fetch('words.json'),
    fetch('valid-guesses.json')
  ]);
  WORDS = await wordsRes.json();
  VALID_GUESSES = new Set(await guessesRes.json());
  ALL_WORDS = [...new Set([...WORDS, ...VALID_GUESSES])];
  wordsReady = true;

  const todayStartKey = 'wordle_start_' + getDayKey();
  const savedStart = localStorage.getItem(todayStartKey);
  dailyStartTime = savedStart ? parseInt(savedStart, 10) : null;
  buildGame('daily');

  if (window.MonthBoard) window.MonthBoard.announce('wordle');

  claimDailyScores();
  if (window.Auth) {
    window.Auth.onAuthStateChange(session => { if (session) claimDailyScores(); recheckDailySolved(); });
  }

  const yDate = new Date(Date.now() - 5 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000); // yesterday in EST
  const yKey = yDate.getUTCFullYear() * 10000 + (yDate.getUTCMonth() + 1) * 100 + yDate.getUTCDate();
  const savedYesterday = await fetchSavedWord(yKey);
  const word = savedYesterday
    ? savedYesterday.word
    : generateDailyPuzzle(yKey, { words: WORDS, allWords: ALL_WORDS }).answer;
  const el = document.getElementById('yesterday');
  if (el) el.innerHTML = 'yesterday<span class="yw">' + word.toUpperCase() + '</span>';
})();

document.getElementById('mode-daily').addEventListener('click', () => {
  if (currentMode === 'daily' || !wordsReady) return;
  currentMode = 'daily';
  clearInterval(freeSession.timerInterval);
  freeSession = { active: false, startTime: null, wordsSolved: 0, timerInterval: null, sessionDone: false };
  prefetchedPuzzle = null; prefetchInProgress = false;
  document.getElementById('free-play-bar').style.display = 'none';
  document.getElementById('mode-daily').classList.add('active');
  document.getElementById('mode-free').classList.remove('active');
  buildGame('daily');
});
document.getElementById('fp-restart').addEventListener('click', () => {
  if (!wordsReady || currentMode !== 'free') return;
  clearInterval(freeSession.timerInterval);
  freeSession = { active: false, startTime: null, wordsSolved: 0, timerInterval: null, sessionDone: false };
  prefetchedPuzzle = null; prefetchInProgress = false;
  const timerEl = document.getElementById('fp-timer');
  if (timerEl) { timerEl.textContent = '5:00'; timerEl.classList.remove('fp-timer-warn', 'fp-timer-done'); }
  buildGame('free');
});
document.getElementById('mode-free').addEventListener('click', () => {
  if (!wordsReady) return;
  if (currentMode === 'free' && !freeSession.sessionDone) return;
  currentMode = 'free';
  clearInterval(freeSession.timerInterval);
  freeSession = { active: false, startTime: null, wordsSolved: 0, timerInterval: null, sessionDone: false };
  prefetchedPuzzle = null; prefetchInProgress = false;
  document.getElementById('mode-free').classList.add('active');
  document.getElementById('mode-daily').classList.remove('active');
  buildGame('free');
});
