/* ── API key ─────────────────────────────────────────────── */
const API_KEY = 'YOUR_API_KEY_HERE';

/* ── Language config ────────────────────────────────────── */
const LANG = {
  chinese: {
    name:'Chinese', translit:'Pinyin', level:'HSK level', rtl:false,
    font:"'Noto Sans SC',serif",
    subtitle:'Upload an image or paste Chinese text. Every character is ranked by learning priority.',
    tier1ex:'我你他是的了在不人大小好来上下中国学生说看日月年这那有没家',
    levelSys:'HSK 1-6 (integer or null)',
  },
  arabic: {
    name:'Arabic', translit:'Transliteration', level:'CEFR level', rtl:true,
    font:"'Noto Sans Arabic',serif",
    subtitle:'Upload an image or paste Arabic text. Every word is ranked by learning priority.',
    tier1ex:'أنا أنت هو هي في من إلى على هذا ذلك ماذا كيف نعم لا مع',
    levelSys:'CEFR A1/A2/B1/B2/C1/C2 or null',
  }
};

/* ── State ──────────────────────────────────────────────── */
let analysisData = null;
let activeTiers  = new Set([1,2,3,4,5]);
let charFontSize = 22;
let vocabSortKey = 'tier', vocabSortDir = 1;
let imageBase64  = null, imageMime = 'image/jpeg';
let currentLang  = 'chinese';
let walkerIdx    = 0;
let walkerOrder  = [];   // vocab sorted by tier then freq
let walkerCovered= new Set();
let summaryLen   = 10;
let summaryCache = {};   // keyed by length
let interlinearData = null;
let rawText = '';        // plain text from paste or OCR

/* ── Language switch ────────────────────────────────────── */
function setLanguage(lang) {
  currentLang = lang;
  const cfg = LANG[lang];
  document.getElementById('analyseSubtitle').textContent = cfg.subtitle;
  document.getElementById('labelTranslit').textContent   = cfg.translit;
  document.getElementById('labelLevel').textContent      = cfg.level;
  document.getElementById('thTranslit').textContent      = cfg.translit + ' ↕';
  document.getElementById('thLevel').textContent         = cfg.level + ' ↕';
  const at = document.getElementById('articleText');
  at.dir = cfg.rtl ? 'rtl' : 'ltr';
  at.style.fontFamily = cfg.font;
  const ta = document.getElementById('pasteArea');
  ta.dir = cfg.rtl ? 'rtl' : 'ltr';
  ta.style.fontFamily = cfg.font;
  resetState();
}

function resetState() {
  analysisData = null; rawText = ''; summaryCache = {}; interlinearData = null;
  walkerIdx = 0; walkerOrder = []; walkerCovered = new Set();
  // Reset tier filters to all-on
  activeTiers = new Set([1,2,3,4,5]);
  document.querySelectorAll('.tier-toggle input').forEach(cb => cb.checked = true);
  document.getElementById('uploadArea').style.display = 'block';
  document.getElementById('previewRow').style.display = 'none';
  document.getElementById('articleWrap').style.display = 'none';
  document.getElementById('detailCard').style.display  = 'none';
  document.getElementById('loading').style.display     = 'none';
  document.getElementById('sidebarMeta').style.display = 'none';
  document.getElementById('tierLegend').style.display  = 'none';
  document.getElementById('exportBtn').style.display   = 'none';
  document.getElementById('walkerEmpty').style.display = 'block';
  document.getElementById('walkerContent').style.display = 'none';
  document.getElementById('summaryEmpty').style.display  = 'block';
  document.getElementById('summaryContent').style.display= 'none';
  document.getElementById('interlinearEmpty').style.display  = 'block';
  document.getElementById('interlinearContent').style.display= 'none';
  document.getElementById('vocabBody').innerHTML = '<tr><td colspan="7" class="empty-state">Analyse a text first.</td></tr>';
  document.getElementById('heatmapContainer').innerHTML = '<div class="empty-state">Analyse a text first.</div>';
  document.getElementById('pasteArea').value = '';
}

/* ── Panel & input tab switching ────────────────────────── */
function switchPanel(name, btn) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-pill').forEach(b => b.classList.remove('active'));
  document.getElementById('panel-' + name).classList.add('active');
  btn.classList.add('active');
}

function switchInputTab(tab, btn) {
  document.querySelectorAll('.input-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('imageInput').style.display = tab === 'image' ? 'block' : 'none';
  document.getElementById('textInput').style.display  = tab === 'text'  ? 'block' : 'none';
}

/* ── File handling ──────────────────────────────────────── */
function ev(e) { e.preventDefault(); }
function drop(e) { e.preventDefault(); const f = e.dataTransfer.files[0]; if(f) handleFile(f); }
function handleFile(file) {
  if (!file) return;
  imageMime = file.type || 'image/jpeg';
  const reader = new FileReader();
  reader.onload = e => {
    imageBase64 = e.target.result.split(',')[1];
    document.getElementById('previewImg').src = e.target.result;
    document.getElementById('previewName').textContent = file.name;
    document.getElementById('uploadArea').style.display = 'none';
    document.getElementById('previewRow').style.display = 'flex';
    document.getElementById('articleWrap').style.display = 'none';
    document.getElementById('detailCard').style.display = 'none';
    document.getElementById('loading').style.display = 'none';
  };
  reader.readAsDataURL(file);
}

/* ── JSON extraction ─────────────────────────────────────── */
function extractJSON(raw) {
  let s = raw.trim()
    .replace(/^```json\s*/im,'').replace(/^```\s*/im,'').replace(/\s*```\s*$/g,'').trim();
  const start = s.indexOf('{');
  if (start === -1) throw new Error('No JSON in response');
  s = s.slice(start);
  s = s.replace(/\u201c/g,'\\u201c').replace(/\u201d/g,'\\u201d');
  s = s.replace(/[\u2018\u2019]/g,"'");
  s = s.replace(/,(\s*[}\]])/g,'$1');
  try { return dedup(JSON.parse(s)); } catch(e) {}
  // Truncation recovery
  const vi = s.indexOf('"vocabulary"');
  if (vi === -1) throw new Error('No vocabulary in response');
  const ai = s.indexOf('[', vi);
  if (ai === -1) throw new Error('No vocabulary array');
  const entries = []; let i = ai+1;
  while (i < s.length) {
    while (i < s.length && ',\n\r\t '.includes(s[i])) i++;
    if (i >= s.length || s[i] !== '{') break;
    let depth=0, inStr=false, esc=false, j=i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (esc) { esc=false; continue; }
      if (c==='\\') { esc=true; continue; }
      if (c==='"') { inStr=!inStr; continue; }
      if (inStr) continue;
      if (c==='{') depth++; else if (c==='}') { depth--; if(depth===0) break; }
    }
    if (depth !== 0) break;
    try { entries.push(JSON.parse(s.slice(i,j+1))); i=j+1; } catch(e) { break; }
  }
  if (!entries.length) throw new Error('No complete entries found');
  let fullText='';
  const ftm = s.match(/"full_text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (ftm) { try { fullText=JSON.parse('"'+ftm[1]+'"'); } catch(e) { fullText=ftm[1]; } }
  return dedup({ full_text:fullText, vocabulary:entries });
}

function dedup(r) {
  if (r.vocabulary) {
    const seen = new Set();
    r.vocabulary = r.vocabulary.filter(v => { if(seen.has(v.char)) return false; seen.add(v.char); return true; });
  }
  return r;
}

/* ── Build prompt ────────────────────────────────────────── */
function buildVocabPrompt(cfg) {
  return `You are a language education expert for beginner students of ${cfg.name}.
Analyse the provided ${cfg.name} text. Output a single JSON object only.
No markdown. No code fences. No explanation. Start with { and end with }.

Tasks:
1. Put the complete text verbatim into full_text (use \\n for line breaks). Straight ASCII double quotes only.
2. Parse the text into WORDS according to how they are used in the text, then list each unique word in vocabulary.

WORD SEGMENTATION (very important):
- Parse the text into words as a native reader would, NOT character by character.
- A word may be one character or several. Examples: 世界 is ONE word meaning "world" (not 世 + 界). 朝鲜 is ONE word meaning "North Korea". 进行 is ONE word meaning "to carry out".
- Parse out ALL multi-character words, including names and phonetic loanwords, e.g. 巴西 = "Brazil", 习近平 = "Xi Jinping", 国际 = "international".
- Every meaningful word in the text must appear in vocabulary. Do not skip any. Do not leave gaps.
- Each word gets exactly one entry. Do not also list its individual characters separately.

Tier system (Year 1 learners), based on the WORD's frequency/usefulness:
1 = Essential — most common everyday words (${cfg.tier1ex})
2 = High-value — common words
3 = Useful — moderately common
4 = Advanced — less common but learnable
5 = Specialist/rare — proper nouns, technical terms, anything uncommon

Rules:
- Every word gets a tier 1-5. No exceptions. If unsure, use tier 4 or 5.
- "char" field = the word exactly as segmented (one or more characters).
- pinyin/transliteration and teaching_tip: under 60 chars, no quote characters inside them.
- hsk_level: ${cfg.levelSys}. If the word has no level, use null.
- frequency: exact count of times this WORD appears in full_text.
- No trailing commas. Straight ASCII double quotes only throughout.

JSON shape:
{"full_text":"...","vocabulary":[{"char":"世界","pinyin":"shì jiè","meaning":"world","tier":1,"hsk_level":"HSK1","frequency":3,"frequency_note":"short note","teaching_tip":"short tip"}]}`;
}

/* ── Analyse image ───────────────────────────────────────── */
async function analyzeImage() {
  if (!imageBase64) return;
  const cfg = LANG[currentLang];
  document.getElementById('previewRow').style.display = 'none';
  document.getElementById('loading').style.display = 'block';
  document.getElementById('articleWrap').style.display = 'none';
  try {
    const resp = await callAPI([{
      role:'user',
      content:[
        { type:'image', source:{ type:'base64', media_type:imageMime, data:imageBase64 } },
        { type:'text',  text: buildVocabPrompt(cfg) }
      ]
    }], 8000);
    const raw = resp.content.filter(b=>b.type==='text').map(b=>b.text).join('');
    console.log('Raw:', raw);
    analysisData = extractJSON(raw);
    rawText = analysisData.full_text;
    postAnalysis();
  } catch(e) {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('previewRow').style.display = 'flex';
    alert('Analysis failed: ' + e.message); console.error(e);
  }
}

/* ── Analyse pasted text ─────────────────────────────────── */
async function analyzeText() {
  const text = document.getElementById('pasteArea').value.trim();
  if (!text) { alert('Please paste some text first.'); return; }
  const cfg = LANG[currentLang];
  document.getElementById('textInput').style.display = 'none';
  document.getElementById('loading').style.display = 'block';
  document.getElementById('articleWrap').style.display = 'none';
  const prompt = buildVocabPrompt(cfg) + `\n\nText to analyse:\n${text}`;
  try {
    const resp = await callAPI([{ role:'user', content:[{ type:'text', text:prompt }] }], 8000);
    const raw = resp.content.filter(b=>b.type==='text').map(b=>b.text).join('');
    console.log('Raw:', raw);
    analysisData = extractJSON(raw);
    rawText = text;
    analysisData.full_text = text;
    postAnalysis();
  } catch(e) {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('textInput').style.display = 'block';
    alert('Analysis failed: ' + e.message); console.error(e);
  }
}

/* ── Shared API call ─────────────────────────────────────── */
async function callAPI(messages, maxTokens=2000, system=null) {
  const body = { model:'claude-sonnet-4-6', max_tokens:maxTokens, messages };
  if (system) body.system = system;
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      'x-api-key': API_KEY,
      'anthropic-version':'2023-06-01',
      'anthropic-dangerous-direct-browser-access':'true'
    },
    body: JSON.stringify(body)
  });
  const data = await resp.json();
  if (data.error) throw new Error(data.error.message);
  return data;
}

/* ── Reconcile vocab with actual text ────────────────────────
   The AI sometimes (a) invents words not in the text, or (b) miscounts
   frequencies. We tokenize the real text, keep only words that genuinely
   appear, and set each word's frequency to its true occurrence count.
   This makes every downstream view (article, heatmap, table, walker,
   coverage) consistent and accurate. */
function reconcileVocabWithText() {
  const tokens = tokenizeText(analysisData.full_text);
  const realCounts = {};
  for (const tok of tokens) {
    if (tok.word) realCounts[tok.word.char] = (realCounts[tok.word.char] || 0) + 1;
  }
  analysisData.vocabulary = analysisData.vocabulary
    .filter(v => realCounts[v.char] > 0)
    .map(v => ({ ...v, frequency: realCounts[v.char] }));
}

/* ── Post-analysis render ────────────────────────────────── */
function postAnalysis() {
  document.getElementById('loading').style.display = 'none';
  reconcileVocabWithText();
  renderSidebar();
  renderArticle();
  renderHeatmap();
  renderVocabTable();
  initWalker();
  document.getElementById('exportBtn').style.display = 'block';
  document.getElementById('sidebarMeta').style.display = 'flex';
  document.getElementById('tierLegend').style.display = 'flex';
  summaryCache = {};
  document.getElementById('summaryEmpty').style.display = 'none';
  document.getElementById('summaryContent').style.display = 'block';
  document.getElementById('summaryBox').innerHTML = '<p style="color:var(--ink3);font-size:13px">Click a length above to generate a summary.</p>';
  document.getElementById('summaryVocabList').innerHTML = '';
  interlinearData = null;
  document.getElementById('interlinearEmpty').style.display = 'none';
  document.getElementById('interlinearContent').style.display = 'block';
  document.getElementById('interlinearText').innerHTML = '<div style="text-align:center;padding:32px"><button class="analyse-btn" onclick="generateInterlinear()" style="font-size:14px;padding:10px 20px">Generate interlinear translation ↗</button><p style="color:var(--ink3);font-size:12px;margin-top:10px">Makes an additional API call</p></div>';
  document.getElementById('interlinearExplanations').innerHTML = '';
}

/* ── Sidebar ─────────────────────────────────────────────── */
function renderSidebar() {
  const v = analysisData.vocabulary;
  document.getElementById('metaTotal').textContent  = v.reduce((s,x)=>s+(x.frequency||1),0);
  document.getElementById('metaUnique').textContent = v.length;
  [1,2,3,4,5].forEach(t => {
    const el = document.getElementById('tc'+t);
    if (el) el.textContent = v.filter(x=>x.tier===t).length;
  });
}

/* ── Article ─────────────────────────────────────────────── */
function renderArticle() {
  const cfg = LANG[currentLang];
  const display = document.getElementById('articleText');
  display.dir = cfg.rtl ? 'rtl' : 'ltr';
  display.style.fontFamily = cfg.font;
  display.innerHTML = buildTextHTML(analysisData.full_text, 'selectChar');
  display.style.fontSize = charFontSize + 'px';
  document.getElementById('articleWrap').style.display = 'block';
}

/* ── Word tokenizer (greedy longest-match) ──────────────────
   Segments text into vocab words. For Chinese, tries longest word
   first so 世界 matches as one token, not 世 + 界. Returns an array
   of {text, word|null} where word is the matched vocab entry or null. */
function tokenizeText(text) {
  const cfg = LANG[currentLang];
  const vocabMap = {};
  let maxLen = 1;
  analysisData.vocabulary.forEach(v => {
    vocabMap[v.char] = v;
    if (v.char.length > maxLen) maxLen = v.char.length;
  });

  if (cfg.rtl) {
    // Arabic: split on whitespace/punctuation, match whole tokens
    const out = [];
    const parts = text.split(/(\s+|[\u060C\u061B\u061F\n\r!,.;?!])/);
    for (const p of parts) {
      if (p === '') continue;
      const stripped = p.trim();
      if (stripped && vocabMap[stripped]) out.push({ text: p, word: vocabMap[stripped] });
      else out.push({ text: p, word: null });
    }
    return out;
  }

  // Chinese: greedy longest-match character walk
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '\n') { out.push({ text: '\n', word: null }); i++; continue; }
    if (!isCJKChar(ch)) { out.push({ text: ch, word: null }); i++; continue; }
    // Try longest match first
    let matched = null, matchLen = 0;
    for (let len = Math.min(maxLen, n - i); len >= 1; len--) {
      const sub = text.substr(i, len);
      if (vocabMap[sub]) { matched = vocabMap[sub]; matchLen = len; break; }
    }
    if (matched) {
      out.push({ text: text.substr(i, matchLen), word: matched });
      i += matchLen;
    } else {
      out.push({ text: ch, word: null, cjk: true });
      i++;
    }
  }
  return out;
}

function buildTextHTML(text, onclickFn, coveredSet=null, currentWord=null) {
  const cfg = LANG[currentLang];
  const tokens = tokenizeText(text);
  let html = '';
  for (const tok of tokens) {
    if (tok.text === '\n') { html += '<br>'; continue; }
    if (tok.word) {
      const v = tok.word;
      const show = activeTiers.has(v.tier);
      let cls = `char t${v.tier}${show?'':' dimmed'}`;
      if (coveredSet !== null) {
        if (v.char === currentWord) cls = 'char wt-current';
        else if (coveredSet.has(v.char)) cls = 'char wt-covered';
        else cls = 'char wt-uncovered';
      }
      const safe = v.char.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      const extra = onclickFn ? ` onclick="${onclickFn}('${safe}')"` : '';
      html += `<span class="${cls}" data-char="${v.char}"${extra}>${tok.text}</span>`;
    } else if (tok.cjk) {
      // CJK char with no vocab entry
      html += `<span class="char-unclassified">${tok.text}</span>`;
    } else {
      html += `<span>${tok.text}</span>`;
    }
  }
  return html;
}

function changeSize(delta) {
  charFontSize = Math.max(14, Math.min(36, charFontSize+delta));
  document.getElementById('articleText').style.fontSize = charFontSize + 'px';
}

function toggleTier(n, cb) {
  if (cb.checked) activeTiers.add(n); else activeTiers.delete(n);
  if (!analysisData) return;
  document.querySelectorAll('.char').forEach(el => {
    const v = analysisData.vocabulary.find(x=>x.char===el.dataset.char);
    if (v) el.classList.toggle('dimmed', !activeTiers.has(v.tier));
  });
  renderHeatmap(); filterVocab();
}

/* ── Detail card ─────────────────────────────────────────── */
function selectChar(ch) {
  const v = analysisData.vocabulary.find(x=>x.char===ch);
  if (!v) return;
  document.querySelectorAll('.char').forEach(el=>el.classList.remove('selected'));
  document.querySelectorAll(`.char[data-char="${ch}"]`).forEach(el=>el.classList.add('selected'));
  const cfg = LANG[currentLang];
  const dc = document.getElementById('detailChar');
  dc.textContent = ch; dc.style.fontFamily = cfg.font; dc.dir = cfg.rtl?'rtl':'ltr';
  document.getElementById('dPinyin').textContent  = v.pinyin || '—';
  document.getElementById('dMeaning').textContent = v.meaning || '—';
  document.getElementById('dTier').textContent    = `Tier ${v.tier}`;
  document.getElementById('dHsk').textContent     = v.hsk_level || '—';
  document.getElementById('dFreq').textContent    = v.frequency_note || '—';
  document.getElementById('dTip').textContent     = v.teaching_tip || '—';
  document.getElementById('detailCard').style.display = 'block';
}

function closeDetail() {
  document.getElementById('detailCard').style.display = 'none';
  document.querySelectorAll('.char').forEach(el=>el.classList.remove('selected'));
}

/* ── Word Walker ─────────────────────────────────────────── */
function initWalker() {
  // Vocab is already reconciled with the text (real words, real counts).
  // Sort by frequency descending — most frequent first = most coverage per step.
  walkerOrder = [...analysisData.vocabulary].sort((a, b) => (b.frequency||1) - (a.frequency||1));
  walkerIdx = 0;
  document.getElementById('walkerEmpty').style.display = 'none';
  document.getElementById('walkerContent').style.display = 'block';
  renderWalker();
}

function walkerStep(dir) {
  walkerIdx = Math.max(0, Math.min(walkerOrder.length-1, walkerIdx+dir));
  renderWalker();
}

function renderWalker() {
  const cfg = LANG[currentLang];
  const v = walkerOrder[walkerIdx];
  // seen = everything before current (black); current = gold; after = grey
  const seenSet    = new Set(walkerOrder.slice(0, walkerIdx).map(x=>x.char));
  const currentSet = new Set([v.char]);

  // Top bar
  const ww = document.getElementById('wWord');
  ww.textContent = v.char;
  ww.style.fontFamily = cfg.font;
  ww.dir = cfg.rtl ? 'rtl' : 'ltr';
  document.getElementById('wTranslit').textContent    = v.pinyin || '';
  document.getElementById('wMeaning').textContent     = v.meaning || '';
  document.getElementById('wRank').textContent        = walkerIdx + 1;
  document.getElementById('wOccurrences').textContent = `${v.frequency||1}× in text`;
  document.getElementById('wLevel').textContent       = v.hsk_level || '—';
  const tc = document.getElementById('wTier');
  tc.textContent = `Tier ${v.tier}`;
  tc.className   = `walker-chip tier-chip t${v.tier}-chip`;
  document.getElementById('wCounter').textContent = `${walkerIdx+1} / ${walkerOrder.length}`;

  // Cumulative coverage: scan the actual text and count chars that are "known"
  // This is accurate regardless of AI frequency miscounts
  const knownSet = new Set(walkerOrder.slice(0, walkerIdx + 1).map(w => w.char));
  const total   = getTotalTokens();
  const covered = getCoveredTokens(knownSet);
  const pct = total > 0 ? Math.round(covered / total * 100) : 0;
  document.getElementById('wCovPct').textContent  = pct + '%';
  document.getElementById('wCovBar').style.width  = pct + '%';
  document.getElementById('wCovSub').textContent  =
    `${walkerIdx+1} word${walkerIdx!==0?'s':''} known · ${pct}% of this text covered`;

  // Walker text: grey=unseen, black=seen, gold=current
  const wt = document.getElementById('walkerText');
  wt.dir = cfg.rtl ? 'rtl' : 'ltr';
  wt.style.fontFamily = cfg.font;
  wt.innerHTML = buildWalkerHTML(seenSet, v.char);
}

function buildWalkerHTML(seenSet, currentChar) {
  const tokens = tokenizeText(analysisData.full_text);
  let html = '';
  for (const tok of tokens) {
    if (tok.text === '\n') { html += '<br>'; continue; }
    if (tok.word) {
      const w = tok.word.char;
      const cls = w === currentChar ? 'wt-current'
                : seenSet.has(w)     ? 'wt-seen'
                :                      'wt-unseen';
      html += '<span class="' + cls + '">' + tok.text + '</span>';
    } else if (tok.cjk) {
      // CJK char with no vocab entry — treat as unseen
      html += '<span class="wt-unseen">' + tok.text + '</span>';
    } else {
      html += '<span class="wt-neutral">' + tok.text + '</span>';
    }
  }
  return html;
}

function isCJKChar(c) {
  const cp = c.codePointAt(0);
  return (cp >= 0x4e00 && cp <= 0x9fff)   // CJK Unified Ideographs
      || (cp >= 0x3400 && cp <= 0x4dbf)   // CJK Extension A
      || (cp >= 0x20000 && cp <= 0x2a6df) // CJK Extension B
      || (cp >= 0xf900 && cp <= 0xfaff);  // CJK Compatibility
}

function getTotalTokens() {
  // Total = number of word-tokens in the text (multi-char words count as 1)
  const tokens = tokenizeText(analysisData.full_text);
  return tokens.filter(t => t.word || t.cjk).length;
}

function getCoveredTokens(coveredSet) {
  // Covered = word-tokens whose word is in the known set
  const tokens = tokenizeText(analysisData.full_text);
  return tokens.filter(t => t.word && coveredSet.has(t.word.char)).length;
}

/* ── Heatmap ─────────────────────────────────────────────── */
function renderHeatmap() {
  if (!analysisData) return;
  const cfg = LANG[currentLang];
  const container = document.getElementById('heatmapContainer');
  const sk = document.getElementById('heatSort').value;
  let vocab = analysisData.vocabulary.filter(v=>activeTiers.has(v.tier));
  if (sk==='freq') vocab.sort((a,b)=>(b.frequency||1)-(a.frequency||1));
  else if (sk==='tier') vocab.sort((a,b)=>a.tier-b.tier||(b.frequency||1)-(a.frequency||1));
  else vocab.sort((a,b)=>a.char.localeCompare(b.char));
  const maxF = Math.max(...vocab.map(v=>v.frequency||1),1);
  container.innerHTML = '';
  vocab.forEach(v => {
    const freq = v.frequency||1;
    const size = Math.round(36+(freq/maxF)*60);
    const cell = document.createElement('div');
    cell.className = `hm-cell t${v.tier}`;
    cell.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size*.42)}px`;
    cell.style.fontFamily = cfg.font;
    cell.dir = cfg.rtl ? 'rtl' : 'ltr';
    cell.textContent = v.char;
    cell.addEventListener('mousemove', e => {
      const tip = document.getElementById('hmTooltip');
      tip.style.display='block';
      tip.style.left=(e.clientX+14)+'px'; tip.style.top=(e.clientY-10)+'px';
      tip.innerHTML=`<strong>${v.char}</strong> ${v.pinyin||''}<br>${v.meaning}<br>Tier ${v.tier} &middot; ${freq}&times;`;
    });
    cell.addEventListener('mouseleave',()=>{ document.getElementById('hmTooltip').style.display='none'; });
    cell.addEventListener('click',()=>{
      switchPanel('analyse',document.querySelector('[data-panel="analyse"]'));
      selectChar(v.char);
      setTimeout(()=>{ const el=document.querySelector(`.char[data-char="${v.char}"]`); if(el) el.scrollIntoView({behavior:'smooth',block:'center'}); },80);
    });
    container.appendChild(cell);
  });
  if (!vocab.length) container.innerHTML='<div class="empty-state">No words match selected tiers.</div>';
}

/* ── Vocab table ─────────────────────────────────────────── */
function renderVocabTable() { if (analysisData) filterVocab(); }

function filterVocab() {
  if (!analysisData) return;
  const cfg = LANG[currentLang];
  const q = document.getElementById('vocabSearch').value.toLowerCase();
  let vocab = analysisData.vocabulary.filter(v=>
    activeTiers.has(v.tier) &&
    (!q || v.char.includes(q)||(v.pinyin||'').toLowerCase().includes(q)||v.meaning.toLowerCase().includes(q))
  );
  vocab.sort((a,b)=>{
    let va=a[vocabSortKey]??999, vb=b[vocabSortKey]??999;
    return typeof va==='string' ? va.localeCompare(vb)*vocabSortDir : (va-vb)*vocabSortDir;
  });
  const tbody = document.getElementById('vocabBody');
  if (!vocab.length) { tbody.innerHTML='<tr><td colspan="7" class="empty-state">No results.</td></tr>'; return; }
  tbody.innerHTML = vocab.map(v=>{
    const safe = v.char.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    return `<tr onclick="jumpToChar('${safe}')">
      <td><span class="tier-pill t${v.tier}">Tier ${v.tier}</span></td>
      <td class="char-cell" style="font-family:${cfg.font}" dir="${cfg.rtl?'rtl':'ltr'}">${v.char}</td>
      <td>${v.pinyin||'—'}</td><td>${v.meaning}</td>
      <td>${v.hsk_level||'—'}</td><td>${v.frequency||1}&times;</td>
      <td class="tip-cell">${v.teaching_tip||'—'}</td>
    </tr>`;
  }).join('');
}

function sortVocab(key) {
  vocabSortDir = vocabSortKey===key ? vocabSortDir*-1 : 1;
  vocabSortKey = key; filterVocab();
}

function jumpToChar(ch) {
  switchPanel('analyse',document.querySelector('[data-panel="analyse"]'));
  selectChar(ch);
  setTimeout(()=>{ const el=document.querySelector(`.char[data-char="${ch}"]`); if(el) el.scrollIntoView({behavior:'smooth',block:'center'}); },80);
}

/* ── Summary ─────────────────────────────────────────────── */
function setSummaryLen(len, btn) {
  summaryLen = len;
  document.querySelectorAll('.sum-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  generateSummary(len);
}

async function generateSummary(len) {
  if (!analysisData) return;
  if (summaryCache[len]) { renderSummary(summaryCache[len]); return; }
  const cfg = LANG[currentLang];
  document.getElementById('summaryBox').innerHTML = '<div class="spinner" style="margin:24px auto"></div>';
  document.getElementById('summaryVocabList').innerHTML = '';
  const prompt = `Summarise the following ${cfg.name} text in approximately ${len} ${cfg.name} words/characters.

CRITICAL RULES:
- Write the summary in ${cfg.name}, NOT in English.
- Use ONLY words and characters that already appear in the original text. Do not introduce new vocabulary.
- The summary must read as natural ${cfg.name}.
- Output ONLY the ${cfg.name} summary text. No English. No introduction. No labels. No pinyin. No translation. Nothing else.

Original text:
${rawText}`;
  try {
    const resp = await callAPI([{role:'user',content:[{type:'text',text:prompt}]}], 800);
    const summary = resp.content.filter(b=>b.type==='text').map(b=>b.text).join('').trim();
    const result = { summary };
    summaryCache[len] = result;
    renderSummary(result);
  } catch(e) {
    document.getElementById('summaryBox').textContent = 'Failed to generate summary: '+e.message;
    console.error(e);
  }
}

function renderSummary(data) {
  const cfg = LANG[currentLang];
  const box = document.getElementById('summaryBox');
  box.textContent = data.summary || '';
  box.style.fontFamily = cfg.font;
  box.style.fontSize = '20px';
  box.style.lineHeight = '2';
  box.dir = cfg.rtl ? 'rtl' : 'ltr';
  document.getElementById('summaryVocabList').innerHTML = '';
}

/* ── Interlinear ─────────────────────────────────────────── */
async function generateInterlinear() {
  if (!analysisData) return;
  const cfg = LANG[currentLang];
  const wrap = document.getElementById('interlinearText');
  wrap.innerHTML = '<div class="loading"><div class="spinner"></div><p>Generating interlinear translation...</p></div>';
  document.getElementById('interlinearExplanations').innerHTML = '';

  // Split text into lines for simpler processing
  const lines = rawText.split('\n').filter(l => l.trim());

  const prompt = `You are a language education expert. Translate this ${cfg.name} text line by line into an interlinear format.

For each line of the text, return:
1. The original line
2. A word-by-word English gloss beneath each word/character
3. A free English translation of the whole line

Also identify 5-8 words/characters in the entire text that are culturally specific, idiomatic, or linguistically complex — words that a student might misunderstand even with a translation.

Return ONLY valid JSON, no markdown, no code fences:
{"lines":[{"orig":"original line","pairs":[{"w":"word","g":"gloss"}],"trans":"free translation"}],"highlights":[{"word":"word","explanation":"2-3 sentence explanation of why this is complex"}]}

Rules:
- orig: the original line exactly as given
- pairs: one object per word/character in the line, w=the word, g=short English gloss (1-3 words)
- trans: natural English translation of the whole line
- highlights: 5-8 entries max, words that carry cultural/idiomatic/grammatical complexity
- Straight ASCII double quotes only. No trailing commas.

Text:
${rawText}`;

  try {
    const resp = await callAPI([{role:'user',content:[{type:'text',text:prompt}]}], 8000);
    const raw = resp.content.filter(b=>b.type==='text').map(b=>b.text).join('');
    console.log('Interlinear raw:', raw);
    interlinearData = parseInterlinearJSON(raw);
    renderInterlinear();
  } catch(e) {
    wrap.innerHTML = '<p style="color:var(--ink3);padding:20px;font-size:13px">Failed: '+e.message+'<br><br>Try again — the model occasionally returns malformed data.</p>';
    console.error(e);
  }
}

// Robust parser for interlinear JSON with truncation recovery
function parseInterlinearJSON(raw) {
  let s = raw.trim()
    .replace(/^```json\s*/im,'').replace(/^```\s*/im,'').replace(/\s*```\s*$/g,'').trim();
  const start = s.indexOf('{');
  if (start === -1) throw new Error('No JSON found');
  s = s.slice(start);
  // Escape typographic quotes so they survive parsing
  s = s.replace(/\u201c/g,'\\u201c').replace(/\u201d/g,'\\u201d');
  s = s.replace(/[\u2018\u2019]/g,"'");
  s = s.replace(/,(\s*[}\]])/g,'$1');

  // Try clean parse first
  try { return JSON.parse(s); } catch(e) {}

  // Truncation recovery: salvage complete "lines" entries
  const linesIdx = s.indexOf('"lines"');
  if (linesIdx === -1) throw new Error('No lines array found');
  const arrStart = s.indexOf('[', linesIdx);
  if (arrStart === -1) throw new Error('No lines array start');

  const lines = [];
  let i = arrStart + 1;
  while (i < s.length) {
    while (i < s.length && ',\n\r\t '.includes(s[i])) i++;
    if (i >= s.length || s[i] !== '{') break;
    let depth=0, inStr=false, esc=false, j=i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (esc) { esc=false; continue; }
      if (c==='\\') { esc=true; continue; }
      if (c==='"') { inStr=!inStr; continue; }
      if (inStr) continue;
      if (c==='{') depth++; else if (c==='}') { depth--; if(depth===0) break; }
    }
    if (depth !== 0) break; // truncated entry
    try { lines.push(JSON.parse(s.slice(i,j+1))); i=j+1; } catch(e) { break; }
  }

  if (!lines.length) throw new Error('Could not recover any lines');

  // Try to salvage highlights too
  let highlights = [];
  const hlIdx = s.indexOf('"highlights"');
  if (hlIdx !== -1) {
    const hlArrStart = s.indexOf('[', hlIdx);
    if (hlArrStart !== -1) {
      let k = hlArrStart + 1;
      while (k < s.length) {
        while (k < s.length && ',\n\r\t '.includes(s[k])) k++;
        if (k >= s.length || s[k] !== '{') break;
        let depth=0, inStr=false, esc=false, m=k;
        for (; m < s.length; m++) {
          const c = s[m];
          if (esc) { esc=false; continue; }
          if (c==='\\') { esc=true; continue; }
          if (c==='"') { inStr=!inStr; continue; }
          if (inStr) continue;
          if (c==='{') depth++; else if (c==='}') { depth--; if(depth===0) break; }
        }
        if (depth !== 0) break;
        try { highlights.push(JSON.parse(s.slice(k,m+1))); k=m+1; } catch(e) { break; }
      }
    }
  }

  return { lines, highlights };
}

function renderInterlinear() {
  const cfg = LANG[currentLang];
  const wrap = document.getElementById('interlinearText');
  wrap.dir = cfg.rtl ? 'rtl' : 'ltr';

  // Build highlighted word set for quick lookup
  const hlWords = new Set((interlinearData.highlights||[]).map(h=>h.word));

  let html = '';
  for (const line of (interlinearData.lines||[])) {
    if (!line.pairs || !line.pairs.length) continue;
    html += '<div class="il-line">';
    // Pairs row
    html += '<div class="il-pairs-row">';
    for (const p of line.pairs) {
      const isHL = hlWords.has(p.w);
      html += '<span class="il-token' + (isHL?' il-highlight':'') + '">'
        + '<span class="il-orig" style="font-family:'+cfg.font+'">' + p.w + '</span>'
        + '<span class="il-trans">' + (p.g||'') + '</span>'
        + '</span>';
    }
    html += '</div>';
    // Free translation
    if (line.trans) {
      html += '<div class="il-free-trans">' + line.trans + '</div>';
    }
    html += '</div>';
  }
  wrap.innerHTML = html || '<p style="color:var(--ink3);padding:20px">No content returned.</p>';

  // Explanations
  const expl = document.getElementById('interlinearExplanations');
  const highlights = interlinearData.highlights||[];
  if (!highlights.length) { expl.innerHTML=''; return; }
  let ehtml = '<h3 style="font-size:18px;font-weight:400;margin-bottom:12px">Words needing extra explanation</h3>';
  for (const h of highlights) {
    ehtml += '<div class="ilex-entry"><div class="ilex-entry-word" style="font-family:'+cfg.font+'">'+h.word+'</div><div class="ilex-entry-body">'+h.explanation+'</div></div>';
  }
  expl.innerHTML = ehtml;
}


/* ── CSV export ──────────────────────────────────────────── */
function exportCSV() {
  if (!analysisData) return;
  const cfg = LANG[currentLang];
  const rows = [['Word',cfg.translit,'Meaning','Tier',cfg.level,'Frequency','Teaching Tip']];
  [...analysisData.vocabulary].sort((a,b)=>a.tier-b.tier)
    .forEach(v=>rows.push([v.char,v.pinyin||'',v.meaning,v.tier,v.hsk_level||'',v.frequency||1,(v.teaching_tip||'').replace(/,/g,';')]));
  const csv = rows.map(r=>r.map(c=>`"${c}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}));
  a.download = `charmap_${currentLang}_vocabulary.csv`;
  a.click();
}

/* ── Feedback modal ──────────────────────────────────────── */
function openFeedback() {
  document.getElementById('feedbackOverlay').classList.add('open');
}
function closeFeedback(e) {
  if (!e || e.target === document.getElementById('feedbackOverlay')) {
    document.getElementById('feedbackOverlay').classList.remove('open');
  }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFeedback(); });
