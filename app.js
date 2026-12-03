// ---------- elements ----------
const $ = id => document.getElementById(id);
const log = $('log'), input = $('input'), sendBtn = $('send'), orb = $('orb');
const KEY_STORE = 'zorp_key', HIST_STORE = 'psych_history', NOTES_STORE = 'psych_notes';
const ANSWERS_STORE = 'psych_answers', PHASE_STORE = 'psych_phase';
const SOUND_STORE = 'zorp_sound', SOUND_VOLUME_STORE = 'zorp_sound_volume';
let audioContext = null;
let masterGain = null;
let compressor = null;
let soundEnabled = localStorage.getItem(SOUND_STORE) !== 'off';
let soundVolume = Number(localStorage.getItem(SOUND_VOLUME_STORE));
if (!Number.isFinite(soundVolume) || soundVolume < 0.1 || soundVolume > 1) soundVolume = 1;
let orbTapCount = 0;
let orbTapTimer = 0;

// ---------- state ----------
let history = JSON.parse(localStorage.getItem(HIST_STORE) || '[]');   // [{role:'user'|'model', text}]
let notes   = JSON.parse(localStorage.getItem(NOTES_STORE) || '[]');
let interviewAnswers = JSON.parse(localStorage.getItem(ANSWERS_STORE) || '[]');
let phase = localStorage.getItem(PHASE_STORE) || 'interview';
let busy = false;
const getKey = () => (localStorage.getItem(KEY_STORE) || CONFIG.API_KEY || '').trim().replace(/^["']|["']$/g, '');
const QUESTIONS = [
  'When you unexpectedly get a free afternoon, what do you usually feel drawn to do?',
  'When a decision matters to you, what tends to guide you most: careful thought, instinct, advice, or trying it out?',
  'What is something people who know you well often rely on you for?',
  'What kinds of situations leave you feeling most energized, and which tend to drain you?',
  'What is one small thing you would like to make more room for in your life lately?'
];

function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('Web Audio is not supported by this browser.');
  if (!audioContext || audioContext.state === 'closed') {
    audioContext = new AudioContextClass({ latencyHint: 'interactive' });
    masterGain = audioContext.createGain();
    compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = .004;
    compressor.release.value = .14;
    masterGain.gain.value = soundVolume;
    masterGain.connect(compressor).connect(audioContext.destination);
  }
  return audioContext;
}

async function playTone(notesToPlay, duration = .42) {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (audioContext.state !== 'running') await audioContext.resume();
  if (audioContext.state !== 'running') throw new Error('The browser has not enabled audio playback.');
  const frequencies = Array.isArray(notesToPlay) ? notesToPlay : [notesToPlay];
  frequencies.forEach((frequency, index) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const start = ctx.currentTime + .025 + index * duration * .42;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * .985, start + duration);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, start);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(.2, start + duration * .38);
    gain.gain.setValueAtTime(.2, start + duration * .78);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration * 2.2);
    oscillator.connect(filter).connect(gain).connect(masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration * 2.2 + .05);
  });
}

function sound(notes, duration) {
  if (!soundEnabled) return;
  playTone(notes, duration).catch(error => {
    console.warn('Sound effect could not play:', error);
    showToast('Sound could not start. Check your browser audio settings.');
  });
}
const sendSound = () => sound([392, 493.88, 587.33], .38);
const receiveSound = () => sound([349.23, 440, 523.25], .46);
const tapSound = () => sound([440, 554.37], .3);

function unlockAudio() {
  if (!soundEnabled) return;
  try {
    const ctx = getAudioContext();
    if (ctx.state !== 'running') {
      ctx.resume().catch(error => {
        console.warn('Could not unlock audio after user interaction:', error);
        showToast('Audio is blocked by the browser. Check this site’s sound permissions.');
      });
    }
  } catch (error) {
    console.warn('Could not initialize audio:', error);
    showToast('Sound is not supported in this browser.');
  }
}

function showToast(message) {
  const toast = $('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove('visible'), 3200);
}

const GREETING = "Welcome to the Psychometric Analyser. I’ll ask five everyday questions, then offer a playful, astrology-inspired reflection based on your answers. It’s for entertainment and self-reflection—not a validated psychological test or a prediction. Share only what you’re comfortable sharing.";

// ---------- plankton + eyes ----------
(() => {
  const p = $('plankton');
  for (let i = 0; i < 18; i++) {
    const e = document.createElement('i');
    e.style.left = Math.random() * 100 + '%';
    e.style.animationDuration = (10 + Math.random() * 16) + 's';
    e.style.animationDelay = (-Math.random() * 20) + 's';
    p.appendChild(e);
  }
})();

// ---------- rendering ----------
function addMsg(text, cls, timestamp = new Date()) {
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  d.textContent = text;
  if (timestamp) {
    const time = document.createElement('span');
    time.className = 'msg-time';
    time.textContent = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    d.appendChild(time);
  }
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}
function setMood(m) {
  orb.dataset.mood = m;
  $('moodText').textContent = m;
  $('moodLabel').textContent = 'Mood: ' + m;
  const colors = { curious:'#FF6FA5', amused:'#FFD36F', confused:'#9C8CFF', alarmed:'#FF5A5A', delighted:'#7CF3E0' };
  $('moodDot').style.background = $('moodDot').style.boxShadow = colors[m] || colors.curious;
  $('moodDot').style.boxShadow = `0 0 12px ${colors[m] || colors.curious}`;
}
function renderNotes() {
  const ul = $('notesList');
  ul.innerHTML = '';
  notes.forEach(n => { const li = document.createElement('li'); li.textContent = n; ul.appendChild(li); });
  $('notesEmpty').style.display = notes.length ? 'none' : 'block';
}
function updateProgress() {
  const count = interviewAnswers.length;
  $('progressCount').textContent = `${count} / 5`;
  $('progressBar').style.width = `${count * 20}%`;
  $('progressText').textContent = phase === 'chatting' ? 'Reflection in progress' : 'Interview progress';
  input.placeholder = phase === 'chatting'
    ? 'Share a thought or ask a follow-up…'
    : phase === 'analysis_pending'
      ? 'Preparing your reading…'
      : 'Write your answer here…';
  input.disabled = busy || phase === 'analysis_pending';
  sendBtn.disabled = busy || phase === 'analysis_pending';
  $('starters').style.display = phase === 'analysis_pending' && !busy ? 'flex' : 'none';
  const retry = $('starters').querySelector('button');
  retry.textContent = phase === 'analysis_pending' ? 'Retry my reading' : 'Start the five-question interview';
}
function save() {
  localStorage.setItem(HIST_STORE, JSON.stringify(history.slice(-40)));
  localStorage.setItem(NOTES_STORE, JSON.stringify(notes));
  localStorage.setItem(ANSWERS_STORE, JSON.stringify(interviewAnswers));
  localStorage.setItem(PHASE_STORE, phase);
}
function showTyping() {
  const d = document.createElement('div');
  d.className = 'msg alien typing';
  d.innerHTML = '<i></i><i></i><i></i>';
  log.appendChild(d); log.scrollTop = log.scrollHeight;
  orb.classList.add('thinking');
  return d;
}

// ---------- Gemini call ----------
async function askGemini() {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.MODEL}:generateContent`;
  const interviewText = QUESTIONS.map((question, index) =>
    `${index + 1}. ${question}\nAnswer: ${interviewAnswers[index]?.text || ''}`
  ).join('\n\n');
  const body = {
    system_instruction: { parts: [{ text: CONFIG.SYSTEM_PROMPT }] },
    contents: [
      { role: 'user', parts: [{ text: `The person completed this five-question interview:\n\n${interviewText}` }] },
      ...history.slice(-24).map(m => ({ role: m.role, parts: [{ text: m.text }] }))
    ],
    generationConfig: { temperature: 1 }
  };
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getKey() }, body: JSON.stringify(body) }); }
  catch { throw new Error('Could not reach Google. Check your internet connection, and open the page from a normal browser (not an in-app preview).'); }
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error?.message || 'Request failed');
    err.status = res.status;
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  if (!text) throw new Error('The analyser returned an empty reply. Try again.');
  return text;
}

// strip the hidden [MOOD:] / [NOTE:] footer
function parseReply(raw) {
  const mood = raw.match(/\[MOOD:\s*([a-z]+)\s*\]/i)?.[1]?.toLowerCase();
  const note = raw.match(/\[NOTE:\s*(.+?)\s*\]/i)?.[1];
  const clean = raw.replace(/\[(MOOD|NOTE):[^\]]*\]/gi, '').trim();
  return { clean, mood, note };
}

async function analyzeProfile() {
  if (busy || phase !== 'analysis_pending') return;
  if (!getKey()) return openKeyDialog();
  busy = true;
  updateProgress();
  addMsg('All five answers are in. I’m shaping a reflection from what you shared.', 'alien', null);
  const typing = showTyping();
  try {
    const raw = await askGemini();
    const { clean, mood, note } = parseReply(raw);
    typing.remove();
    const replyTimestamp = new Date().toISOString();
    addMsg(clean, 'alien', replyTimestamp);
    receiveSound();
    history.push({ role: 'model', text: raw, timestamp: replyTimestamp });
    phase = 'chatting';
    if (mood) setMood(mood);
    if (note && !notes.includes(note)) { notes.push(note); renderNotes(); }
    save();
  } catch (e) {
    typing.remove();
    const real = `Google said (${e.status || 'network'}): ${e.message}`;
    if (/api key not valid|API_KEY_INVALID/i.test(e.message)) {
      localStorage.removeItem(KEY_STORE);
      addMsg('That API key is not valid. Please add a valid key to generate your reading.\n\n' + real, 'err');
      openKeyDialog();
    } else if (e.status === 429) {
      addMsg('The service limit was reached. Wait a moment, then retry your reading.\n\n' + real, 'err');
    } else {
      addMsg(real, 'err'); // show the real reason instead of guessing
    }
  } finally {
    orb.classList.remove('thinking');
    busy = false;
    updateProgress();
  }
}

// ---------- interview and follow-up ----------
async function send(text) {
  text = text.trim();
  if (!text || busy || phase === 'analysis_pending') return;
  sendSound();

  if (phase === 'interview') {
    const timestamp = new Date().toISOString();
    interviewAnswers.push({ text, timestamp });
    input.value = '';
    input.style.height = 'auto';
    if (interviewAnswers.length === QUESTIONS.length) phase = 'analysis_pending';
    save();
    restore();
    if (phase === 'analysis_pending') await analyzeProfile();
    return;
  }

  if (!getKey()) return openKeyDialog();
  busy = true;
  updateProgress();
  const userTimestamp = new Date().toISOString();
  addMsg(text, 'me', userTimestamp);
  history.push({ role: 'user', text, timestamp: userTimestamp });
  input.value = '';
  input.style.height = 'auto';
  const typing = showTyping();
  try {
    const raw = await askGemini();
    const { clean, mood, note } = parseReply(raw);
    typing.remove();
    const replyTimestamp = new Date().toISOString();
    addMsg(clean, 'alien', replyTimestamp);
    receiveSound();
    history.push({ role: 'model', text: raw, timestamp: replyTimestamp });
    if (mood) setMood(mood);
    if (note && !notes.includes(note)) { notes.push(note); renderNotes(); }
    save();
  } catch (e) {
    typing.remove();
    history.pop();
    const real = `Google said (${e.status || 'network'}): ${e.message}`;
    if (/api key not valid|API_KEY_INVALID/i.test(e.message)) {
      localStorage.removeItem(KEY_STORE);
      addMsg('That API key is not valid. Please add a valid key and try again.\n\n' + real, 'err');
      openKeyDialog();
    } else if (e.status === 429) {
      addMsg('The service limit was reached. Wait a moment and try again.\n\n' + real, 'err');
    } else {
      addMsg(real, 'err');
    }
  } finally {
    orb.classList.remove('thinking');
    busy = false;
    updateProgress();
    input.focus();
  }
}

// ---------- boot ----------
function openKeyDialog() {
  const k = getKey();
  $('keyInput').value = '';
  $('keyInput').placeholder = k ? 'Current: ' + k.slice(0, 6) + '…' + k.slice(-4) : 'AIza…';
  $('keyCancel').style.display = k ? '' : 'none';
  if (!$('keyDialog').open) $('keyDialog').showModal();
}
function restore() {
  log.innerHTML = '';
  addMsg(GREETING, 'alien', null);
  interviewAnswers.forEach((answer, index) => {
    addMsg(QUESTIONS[index], 'alien', null);
    addMsg(answer.text, 'me', answer.timestamp || null);
  });
  if (phase === 'interview') {
    addMsg(QUESTIONS[interviewAnswers.length], 'alien', null);
  } else if (phase === 'analysis_pending') {
    addMsg('Your five answers are saved. I’m preparing your reading.', 'alien', null);
  }
  history.forEach(m => {
    if (m.role === 'user') addMsg(m.text, 'me', m.timestamp || null);
    else addMsg(parseReply(m.text).clean, 'alien', m.timestamp || null);
  });
  updateProgress();
  renderNotes();
}

$('form').addEventListener('submit', e => { e.preventDefault(); send(input.value); });
input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } });
input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; });
$('starters').addEventListener('click', () => {
  if (phase === 'analysis_pending') analyzeProfile();
  else input.focus();
});
$('notesToggle').addEventListener('click', () => $('notes').classList.toggle('open'));
$('soundVolume').value = String(soundVolume);
$('soundVolume').addEventListener('input', () => {
  soundVolume = Number($('soundVolume').value);
  localStorage.setItem(SOUND_VOLUME_STORE, String(soundVolume));
  if (masterGain && audioContext?.state !== 'closed') {
    masterGain.gain.setTargetAtTime(soundVolume, audioContext.currentTime, .025);
  }
});
$('soundBtn').setAttribute('aria-pressed', String(soundEnabled));
$('soundBtn').textContent = soundEnabled ? '♫' : '×';
$('soundBtn').title = soundEnabled ? 'Mute sound' : 'Enable sound';
$('soundBtn').setAttribute('aria-label', $('soundBtn').title);
$('soundBtn').addEventListener('click', async () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem(SOUND_STORE, soundEnabled ? 'on' : 'off');
  $('soundBtn').setAttribute('aria-pressed', String(soundEnabled));
  $('soundBtn').textContent = soundEnabled ? '♫' : '×';
  $('soundBtn').title = soundEnabled ? 'Mute sound' : 'Enable sound';
  $('soundBtn').setAttribute('aria-label', $('soundBtn').title);
  if (soundEnabled) {
    try {
      await playTone([392, 493.88, 587.33], .46);
      showToast(`Sound is on · volume ${Math.round(soundVolume * 100)}%`);
    } catch (error) {
      console.warn('Could not enable sound:', error);
      showToast('Sound could not start. Check your browser audio settings.');
    }
  } else {
    showToast('Sound is off');
  }
});
$('orb').addEventListener('click', () => {
  orbTapCount += 1;
  clearTimeout(orbTapTimer);
  orbTapTimer = setTimeout(() => { orbTapCount = 0; }, 2400);
  if (orbTapCount >= 5) {
    orbTapCount = 0;
    $('orb').classList.add('secret-glow');
    setTimeout(() => $('orb').classList.remove('secret-glow'), 1400);
    showToast('A small reminder: you are more than any reading.');
    tapSound();
  } else {
    $('orb').classList.toggle('orb-wink');
  }
});
$('resetBtn').addEventListener('click', () => {
  if (!confirm('Clear this reading and start the five questions again?')) return;
  tapSound();
  history = [];
  notes = [];
  interviewAnswers = [];
  phase = 'interview';
  save();
  setMood('curious');
  restore();
});
$('keyBtn').addEventListener('click', () => { tapSound(); openKeyDialog(); });
$('keyCancel').addEventListener('click', () => $('keyDialog').close());
$('keyInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('keySave').click(); });
$('keySave').addEventListener('click', () => {
  const k = $('keyInput').value.trim();
  if (k) {
    localStorage.setItem(KEY_STORE, k);
    tapSound();
    $('keyDialog').close();
    if (phase === 'analysis_pending') analyzeProfile();
    else if (input.value.trim()) send(input.value);
    else input.focus();
  }
});

$('name').textContent = CONFIG.ALIEN_NAME;
document.addEventListener('pointerdown', unlockAudio, { capture: true });
document.addEventListener('keydown', unlockAudio, { capture: true });
restore();
if (phase === 'analysis_pending') {
  if (getKey()) analyzeProfile();
  else openKeyDialog();
}
