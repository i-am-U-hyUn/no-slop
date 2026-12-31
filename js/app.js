/* NO-SLOP — UI wiring. 모든 분석은 브라우저 안에서만 실행됩니다. */
(function () {
  'use strict';

  var S = window.Slop;
  var $ = function (id) { return document.getElementById(id); };

  var input = $('input');
  var refInput = $('refInput');
  var wordCount = $('wordCount');
  var sampleNote = $('sampleNote');
  var scoreEmpty = $('scoreEmpty');
  var scoreBody = $('scoreBody');
  var scoreNum = $('scoreNum');
  var gradeEl = $('grade');
  var verdictEl = $('verdict');
  var axesEl = $('axes');
  var hlSection = $('hlSection');
  var hlText = $('hlText');
  var hlHint = $('hlHint');
  var legend = $('legend');
  var flagCount = $('flagCount');
  var detail = $('detail');
  var detailType = $('detailType');
  var detailQuote = $('detailQuote');
  var detailWhy = $('detailWhy');
  var detailFixWrap = $('detailFixWrap');
  var detailFix = $('detailFix');
  var detailApply = $('detailApply');
  var detailClose = $('detailClose');
  var rwSection = $('rwSection');
  var rwOut = $('rwOut');
  var rwHint = $('rwHint');
  var rwCopy = $('rwCopy');
  var rwAi = $('rwAi');
  var rwStatus = $('rwStatus');
  var rwAiNote = $('rwAiNote');
  var refResult = $('refResult');
  var cmpBody = $('cmpBody');
  var refNote = $('refNote');
  var refWait = $('refWait');
  var byokDetails = $('byokDetails');
  var byokProvider = $('byokProvider');
  var byokKey = $('byokKey');
  var byokSave = $('byokSave');
  var byokClear = $('byokClear');
  var byokStatus = $('byokStatus');

  var state = { analysis: null, flags: [], active: -1, rw: '', rwIsAi: false, aiBusy: false };
  var KEY_STORE = 'noslop.byok.v1';

  var TYPE_LABEL = {
    cliche: '클리셰 · 과장 표현',
    abstract: '추상명사',
    filler: '군더더기',
    structure: '문형 · Not X, but Y',
    emoji: '이모지'
  };

  var VERDICT = {
    'CLEAN': '사람이 쓴 문장입니다. 결론과 숫자가 먼저 보입니다.',
    'MILD SLOP': '쓸 만하지만 몇 군데에서 AI 냄새가 납니다. 표시된 곳만 고쳐 보세요.',
    'HEAVY SLOP': '클리셰가 문장을 먹었습니다. 절반만 남기고 다시 쓰세요.'
  };

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function setStatus(el, msg, isError) {
    el.textContent = msg || '';
    el.classList.toggle('is-error', !!isError);
  }

  /* --------------------------------------------------------------- render */
  function run() {
    var text = input.value;
    var trimmed = text.trim();

    if (!trimmed) {
      wordCount.textContent = '0 단어 · 0자';
      scoreEmpty.hidden = false;
      scoreBody.hidden = true;
      hlSection.hidden = true;
      rwSection.hidden = true;
      state.analysis = null; state.flags = []; state.rw = '';
      updateRef();
      return;
    }

    var a = S.analyze(text);
    state.analysis = a;
    state.flags = a.flags;
    state.active = -1;
    wordCount.textContent = a.stats.words.toLocaleString() + ' 단어 · ' + a.stats.chars.toLocaleString() + '자';

    renderScore(a);
    renderHighlights(text, a);
    renderRewrite(text, a);
    updateRef();
  }

  function renderScore(a) {
    scoreEmpty.hidden = true;
    scoreBody.hidden = false;
    scoreNum.textContent = String(a.score);
    gradeEl.textContent = a.grade;
    gradeEl.classList.remove('is-clean', 'is-mild', 'is-heavy');
    gradeEl.classList.add(a.grade === 'CLEAN' ? 'is-clean' : a.grade === 'MILD SLOP' ? 'is-mild' : 'is-heavy');
    verdictEl.textContent = VERDICT[a.grade] || '';

    axesEl.textContent = '';
    a.axes.forEach(function (ax) {
      var li = document.createElement('li');
      li.className = 'axis' + (ax.value >= 50 ? ' is-high' : '');

      var head = document.createElement('div');
      head.className = 'axis-head';
      var name = document.createElement('span');
      name.className = 'axis-name';
      name.textContent = ax.name;
      var val = document.createElement('span');
      val.className = 'axis-val';
      val.textContent = String(ax.value);
      head.appendChild(name); head.appendChild(val);

      var bar = document.createElement('div');
      bar.className = 'axis-bar';
      bar.setAttribute('role', 'presentation');
      var fill = document.createElement('div');
      fill.className = 'axis-fill';
      fill.style.width = Math.max(0, Math.min(100, ax.value)) + '%';
      bar.appendChild(fill);

      var desc = document.createElement('p');
      desc.className = 'axis-desc';
      desc.textContent = ax.desc;

      li.appendChild(head); li.appendChild(bar); li.appendChild(desc);
      axesEl.appendChild(li);
    });
  }

  function renderHighlights(text, a) {
    hlSection.hidden = false;
    detail.hidden = true;
    hlText.textContent = '';
    hlText.classList.remove('is-clean');

    if (!a.flags.length) {
      hlText.classList.add('is-clean');
      hlText.textContent = '걸린 표현이 없습니다. 그대로 올려도 좋습니다.';
      hlHint.hidden = true;
      legend.hidden = true;
      flagCount.textContent = '0곳';
      return;
    }
    hlHint.hidden = false;
    legend.hidden = false;
    var c = a.counts;
    var parts = [];
    if (c.cliche) parts.push('클리셰 ' + c.cliche);
    if (c.abstract) parts.push('추상어 ' + c.abstract);
    if (c.structure) parts.push('문형 ' + c.structure);
    if (c.filler) parts.push('군더더기 ' + c.filler);
    if (c.emoji) parts.push('이모지 ' + c.emoji);
    flagCount.textContent = a.flags.length + '곳 걸림';
    hlHint.textContent = '표시된 구절을 누르면 왜 걸렸는지와 대체 표현이 나옵니다. (' + parts.join(' · ') + ')';

    var frag = document.createDocumentFragment();
    var pos = 0;
    a.flags.forEach(function (f, i) {
      if (f.start > pos) frag.appendChild(document.createTextNode(text.slice(pos, f.start)));
      var m = document.createElement('mark');
      m.className = 'hl hl-' + f.type;
      m.dataset.idx = String(i);
      m.tabIndex = 0;
      m.setAttribute('role', 'button');
      m.textContent = text.slice(f.start, f.end);
      frag.appendChild(m);
      pos = f.end;
    });
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    hlText.appendChild(frag);
  }

  function openDetail(i) {
    var f = state.flags[i];
    if (!f) return;
    state.active = i;
    var marks = hlText.querySelectorAll('mark.hl');
    marks.forEach(function (m) { m.classList.toggle('is-active', m.dataset.idx === String(i)); });

    detailType.textContent = TYPE_LABEL[f.type] || f.type;
    detailQuote.textContent = '“' + f.text.trim() + '”';
    detailWhy.textContent = f.why || '';
    detailFix.textContent = '';
    if (f.fixes && f.fixes.length) {
      detailFixWrap.hidden = false;
      f.fixes.forEach(function (fx) {
        var li = document.createElement('li');
        li.textContent = fx;
        detailFix.appendChild(li);
      });
    } else {
      detailFixWrap.hidden = true;
    }
    if (f.rw !== null && f.rw !== undefined) {
      detailApply.hidden = false;
      detailApply.textContent = f.rw === '' ? '이 표현 지우기' : '이 표현 바꾸기';
    } else {
      detailApply.hidden = true;
    }
    detail.hidden = false;
    if (window.innerWidth <= 940) {
      detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function closeDetail() {
    detail.hidden = true;
    state.active = -1;
    hlText.querySelectorAll('mark.hl.is-active').forEach(function (m) { m.classList.remove('is-active'); });
  }

  function renderRewrite(text, a) {
    rwSection.hidden = false;
    state.rwIsAi = false;
    rwAiNote.hidden = true;
    setStatus(rwStatus, '');
    rwOut.classList.remove('is-empty');

    var rw = S.rewrite(text);
    state.rw = rw;
    if (rw.trim() === text.trim()) {
      rwOut.textContent = text.trim();
      rwHint.textContent = '고칠 표현이 없습니다. 원문을 그대로 둡니다 — 이미 담백한 문장입니다.';
    } else {
      rwOut.textContent = rw;
      rwHint.textContent = '룰 기반 초안 — 걸린 표현을 지우고 압축했습니다. 문맥은 직접 한 번 더 다듬어 주세요.';
    }
  }

  /* -------------------------------------------------------------- compare */
  function fmt(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  function addRow(label, sub, mine, mineBad, ref) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.textContent = label;
    if (sub) { var sm = document.createElement('small'); sm.textContent = sub; td1.appendChild(sm); }
    var td2 = document.createElement('td');
    td2.className = 'mine' + (mineBad ? ' bad' : '');
    td2.textContent = mine;
    var td3 = document.createElement('td');
    td3.className = 'ref';
    td3.textContent = ref;
    tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3);
    cmpBody.appendChild(tr);
  }

  function updateRef() {
    var mine = input.value.trim();
    var ref = refInput.value.trim();
    cmpBody.textContent = '';
    refNote.textContent = '';

    if (!mine) {
      refResult.hidden = true;
      refWait.hidden = true;
      return;
    }
    if (ref.length < 15) {
      refResult.hidden = true;
      refWait.hidden = false;
      refWait.textContent = '레퍼런스 글을 붙여 넣으면 내 글과 나란히 비교합니다.';
      return;
    }
    refWait.hidden = true;
    refResult.hidden = false;

    var s = S.styleStats(mine);
    var r = S.styleStats(ref);

    addRow('문장 평균 길이', '단어 / 문장', fmt(s.avgSentence) + ' 단어', r.avgSentence > 0 && s.avgSentence > r.avgSentence * 1.45, fmt(r.avgSentence) + ' 단어');
    addRow('첫 문장 길이', '짧은 결론이면 좋음', s.firstSentence + ' 단어', r.firstSentence > 0 && s.firstSentence > r.firstSentence * 1.6, r.firstSentence + ' 단어');
    addRow('숫자 밀도', '/100단어', fmt(s.numPer100), r.numPer100 >= 1 && s.numPer100 < r.numPer100 * 0.55, fmt(r.numPer100));
    addRow('클리셰 밀도', '/100단어 가중치', fmt(s.clicheWPer100), s.clicheWPer100 > r.clicheWPer100 + 4, fmt(r.clicheWPer100));
    addRow('이모지', '/100단어', fmt(s.emojiPer100), s.emojiPer100 > r.emojiPer100 + 1, fmt(r.emojiPer100));
    addRow('최다 반복어 비중', s.topWord ? '내 글: “' + s.topWord + '”' : '내용어 기준', fmt(s.topWordShare) + '%', r.topWordShare > 0 && s.topWordShare > r.topWordShare * 1.6, fmt(r.topWordShare) + '%');
    addRow('어휘 다양도', '고유 단어 / 전체', s.diversity + '%', false, r.diversity + '%');
    addRow('문장 수', '', String(s.sentences), false, String(r.sentences));
    addRow('문체', '', s.tone, false, r.tone);

    var notes = [];
    if (r.avgSentence > 0) {
      var ratio = s.avgSentence / r.avgSentence;
      if (ratio >= 1.3) notes.push('문장이 레퍼런스보다 ' + ratio.toFixed(1) + '배 깁니다 (' + fmt(s.avgSentence) + ' vs ' + fmt(r.avgSentence) + ' 단어). 짧게 끊어 보세요.');
      else if (ratio <= 0.75) notes.push('문장이 레퍼런스보다 짧습니다 (' + fmt(s.avgSentence) + ' vs ' + fmt(r.avgSentence) + ' 단어). 리듬은 좋은 방향입니다.');
    }
    if (r.numPer100 >= 1) {
      if (s.numPer100 < r.numPer100 * 0.55) notes.push('숫자 밀도가 레퍼런스의 ' + Math.round(s.numPer100 / r.numPer100 * 100) + '%입니다. 숫자·기간·비율을 한두 개 넣어 보세요.');
      else if (s.numPer100 >= r.numPer100) notes.push('숫자 밀도는 레퍼런스와 같거나 높습니다 (' + fmt(s.numPer100) + ' vs ' + fmt(r.numPer100) + ').');
    }
    if (s.clicheWPer100 > r.clicheWPer100 + 4) notes.push('클리셰 밀도가 레퍼런스보다 높습니다 (' + fmt(s.clicheWPer100) + ' vs ' + fmt(r.clicheWPer100) + ').');
    if (s.emojiPer100 > r.emojiPer100 + 1) notes.push('레퍼런스에는 이모지가 거의 없는데 내 글에는 100단어당 ' + fmt(s.emojiPer100) + '개 있습니다.');
    if (r.topWordShare > 0 && s.topWordShare > r.topWordShare * 1.6) notes.push('같은 단어를 더 자주 반복합니다 (' + (s.topWord || '') + ' ' + fmt(s.topWordShare) + '% vs ' + fmt(r.topWordShare) + '%).');
    if (s.tone !== r.tone) notes.push('문체: 내 글은 ' + s.tone + ', 레퍼런스는 ' + r.tone + '입니다.');
    if (!notes.length) notes.push('레퍼런스와 문체 지표가 크게 다르지 않습니다.');

    notes.forEach(function (n) {
      var p = document.createElement('p');
      p.textContent = n;
      refNote.appendChild(p);
    });
  }

  /* --------------------------------------------------------------- copy */
  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }

  /* --------------------------------------------------------------- BYOK */
  function loadByok() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY_STORE) || 'null');
      if (d && d.key && (d.provider === 'openai' || d.provider === 'gemini')) return d;
    } catch (e) { /* ignore */ }
    return null;
  }

  function maskKey(k) { return k.length <= 10 ? '••••' : k.slice(0, 3) + '…' + k.slice(-4); }

  function refreshByokUI() {
    var cfg = loadByok();
    if (cfg) {
      byokProvider.value = cfg.provider;
      rwAi.hidden = false;
      var name = cfg.provider === 'openai' ? 'OpenAI' : 'Gemini';
      setStatus(byokStatus, '저장된 키: ' + name + ' · ' + maskKey(cfg.key) + ' (이 브라우저에만 저장)');
    } else {
      rwAi.hidden = true;
      setStatus(byokStatus, '저장된 키 없음');
    }
  }

  var SYSTEM_PROMPT = 'You are a blunt senior PM at a big tech company editing a colleague\'s draft. Rewrite the text so it reads like a sharp, concrete, human-written note: lead with the conclusion, keep numbers and specifics, state tradeoffs and limits honestly, remove cliches, hype, emojis, hashtags and filler. Keep the original language (Korean or English), the facts, and the original meaning. Do not invent facts or numbers. Return only the rewritten text, no preface, no quotes.';

  function callOpenAI(key, text) {
    return fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.3,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text }
        ]
      })
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { throw new Error(errMsg(res.status, t)); });
      return res.json();
    }).then(function (data) {
      var out = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (!out) throw new Error('응답을 해석하지 못했습니다');
      return out.trim();
    });
  }

  function callGemini(key, text) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(key);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: text }] }],
        generationConfig: { temperature: 0.3 }
      })
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { throw new Error(errMsg(res.status, t)); });
      return res.json();
    }).then(function (data) {
      var parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      var out = parts ? parts.map(function (p) { return p.text || ''; }).join('') : '';
      if (!out) throw new Error('응답을 해석하지 못했습니다');
      return out.trim();
    });
  }

  function errMsg(status, body) {
    if (status === 401 || status === 403) return '키를 확인해 주세요 (' + status + ')';
    if (status === 429) return '한도 초과 — 잠시 후 다시 시도해 주세요 (429)';
    if (status === 404) return '모델을 찾지 못했습니다 (404)';
    var detail = '';
    try { detail = (JSON.parse(body).error && JSON.parse(body).error.message) || ''; } catch (e) { /* ignore */ }
    return '요청 실패 (' + status + ')' + (detail ? ' — ' + detail.slice(0, 80) : '');
  }

  function aiRewrite() {
    var cfg = loadByok();
    if (!cfg || !cfg.key || state.aiBusy) return;
    var text = input.value.trim();
    if (!text) { setStatus(rwStatus, '먼저 01 원고에 글을 넣어 주세요.', true); return; }

    state.aiBusy = true;
    rwAi.disabled = true;
    setStatus(rwStatus, 'AI가 다듬는 중…');
    var call = cfg.provider === 'gemini' ? callGemini(cfg.key, text) : callOpenAI(cfg.key, text);
    call.then(function (out) {
      state.rw = out;
      state.rwIsAi = true;
      rwOut.classList.remove('is-empty');
      rwOut.textContent = out;
      rwHint.textContent = 'AI 리라이트 결과입니다. 복사해서 그대로 쓰거나, 한 번 더 다듬어 보세요.';
      rwAiNote.hidden = false;
      setStatus(rwStatus, '완료 — 복사해서 사용하세요');
    }).catch(function (e) {
      setStatus(rwStatus, '실패: ' + (e && e.message ? e.message : '네트워크 오류'), true);
    }).then(function () {
      state.aiBusy = false;
      rwAi.disabled = false;
    });
  }

  /* -------------------------------------------------------------- events */
  var runDebounced = debounce(run, 220);

  input.addEventListener('input', runDebounced);
  refInput.addEventListener('input', debounce(updateRef, 260));

  Array.prototype.forEach.call(document.querySelectorAll('.chip[data-sample]'), function (chip) {
    chip.addEventListener('click', function () {
      var id = chip.dataset.sample;
      var s = S.SAMPLES.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      input.value = s.text;
      Array.prototype.forEach.call(document.querySelectorAll('.chip[data-sample]'), function (c) { c.classList.toggle('is-on', c === chip); });
      sampleNote.hidden = false;
      sampleNote.textContent = '샘플 · ' + s.label + ' — ' + s.note;
      run();
    });
  });

  $('clearBtn').addEventListener('click', function () {
    input.value = '';
    sampleNote.hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll('.chip[data-sample]'), function (c) { c.classList.remove('is-on'); });
    run();
    input.focus();
  });

  hlText.addEventListener('click', function (ev) {
    var t = ev.target;
    if (t && t.tagName === 'MARK' && t.dataset.idx !== undefined) openDetail(parseInt(t.dataset.idx, 10));
  });
  hlText.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var t = ev.target;
    if (t && t.tagName === 'MARK' && t.dataset.idx !== undefined) {
      ev.preventDefault();
      openDetail(parseInt(t.dataset.idx, 10));
    }
  });
  detailClose.addEventListener('click', closeDetail);

  detailApply.addEventListener('click', function () {
    var f = state.flags[state.active];
    if (!f) return;
    var text = input.value;
    var before = text.slice(0, f.start);
    var after = text.slice(f.end);
    if (f.rw === '') {
      if (before === '' || /\n$/.test(before)) after = after.replace(/^[ \t]+/, '');
      if (/^[a-z]/.test(after)) after = after.charAt(0).toUpperCase() + after.slice(1);
    } else if (/ $/.test(f.rw)) {
      after = after.replace(/^[ \t]+/, '');
    }
    input.value = before + f.rw + after;
    run();
    input.focus();
  });

  rwCopy.addEventListener('click', function () {
    var text = state.rw || '';
    if (!text) return;
    copyText(text).then(function () {
      setStatus(rwStatus, '복사됨');
      setTimeout(function () { if (rwStatus.textContent === '복사됨') setStatus(rwStatus, ''); }, 1800);
    }).catch(function () {
      setStatus(rwStatus, '복사가 막혔습니다. 본문을 길게 눌러 직접 복사해 주세요.', true);
    });
  });

  rwAi.addEventListener('click', aiRewrite);

  byokSave.addEventListener('click', function () {
    var key = byokKey.value.trim();
    var provider = byokProvider.value === 'gemini' ? 'gemini' : 'openai';
    if (!key) { setStatus(byokStatus, 'API 키를 입력해 주세요.', true); return; }
    try {
      localStorage.setItem(KEY_STORE, JSON.stringify({ provider: provider, key: key }));
      byokKey.value = '';
      refreshByokUI();
      setStatus(byokStatus, '저장됨 — ' + (provider === 'openai' ? 'OpenAI' : 'Gemini') + ' · ' + maskKey(key) + ' (이 브라우저에만 저장)');
    } catch (e) {
      setStatus(byokStatus, '브라우저 저장소를 쓸 수 없습니다.', true);
    }
  });

  byokClear.addEventListener('click', function () {
    try { localStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
    byokKey.value = '';
    refreshByokUI();
  });

  refreshByokUI();
  run();
})();
