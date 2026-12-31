/* NO-SLOP — 룰 기반 AI Slop 분석기 (브라우저 로컬 전용, 외부 요청 없음) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Slop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------------------------------------------------------- regex */
  var EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
  var TOKEN_RE = /[A-Za-z0-9\u00C0-\u024F\uAC00-\uD7A3]+(?:['\u2019\-][A-Za-z0-9\uAC00-\uD7A3]+)*/g;
  var NUM_RE = /\d+(?:[.,]\d+)?/g;
  var HASHTAG_RE = /#[\w\uAC00-\uD7A3]+/g;

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function round(n) { return Math.round(n); }

  /* ------------------------------------------------------------- cliches */
  /* w: 가중치(문장 100단어당), why: 왜 걸리는지, fixes: 대체 표현, rw: 리라이트 치환 */
  var CLICHES = [
    /* --- English multi-word --- */
    { re: /\b(?:I'?m|I am|we'?re|we are)\s+(?:thrilled|excited|delighted|humbled|proud|honored|happy|super excited)\s+to\s+(?:announce|share)(?:\s+that)?\b/gi, w: 8, label: 'thrilled to announce', why: '"기쁘게 발표합니다"로 시작하는 건 링크드인 상투구 중 가장 흔한 신호입니다. 감정 대신 무엇이 나왔는지부터 쓰세요.', fixes: ['I\'m thrilled to announce that we shipped X → We shipped X', 'Excited to share → Here\'s what we built:'], rw: function (m) { if (/\bthat$/i.test(m)) return ''; return /announce$/i.test(m) ? 'Announcing ' : 'Sharing '; } },
    { re: /\bthrilled\b/gi, w: 5, label: 'thrilled', why: '과한 감탄 어휘는 내용이 얇아 보이게 합니다.', fixes: ['glad', 'pleased', '그냥 사실만'], rw: 'glad' },
    { re: /\bgame[- ]?changer\b/gi, w: 8, label: 'game-changer', why: '"판을 바꾼다"는 말은 무엇이 어떻게 바뀌었는지 말하지 않습니다.', fixes: ['a real shift', '이걸로 X가 Y에서 Z로 바뀌었다'], rw: 'real shift' },
    { re: /\b(?:revolutionary|revolutioniz\w*)\b/gi, w: 6, label: 'revolutionary', why: '혁명이라는 말은 거의 항상 과장입니다.', fixes: ['new', 'different', '구체적 변화'], rw: 'new' },
    { re: /\bcutting[- ]edge\b/gi, w: 6, label: 'cutting-edge', why: '형용사 대신 어떤 기술·수치인지 적으세요.', fixes: ['new', 'latest', '기술 이름을 직접'], rw: 'new' },
    { re: /\bstate[- ]of[- ]the[- ]art\b/gi, w: 6, label: 'state-of-the-art', why: '근거 없는 최상급입니다.', fixes: ['최신', '구체적 버전·스펙'], rw: 'latest' },
    { re: /\bseamless(?:ly)?\b/gi, w: 4, label: 'seamless', why: '"끊김 없는"은 다들 쓰는 말입니다. 무엇이 몇 단계 줄었는지 쓰세요.', fixes: ['smooth', 'without extra steps', '한 단계 줄었다'], rw: 'smooth' },
    { re: /\bleverage\b/gi, w: 3, label: 'leverage', why: '동사로 쓸 때 대부분 "use"면 충분합니다.', fixes: ['use', 'build on'], rw: 'use' },
    { re: /\b(?:synergy|synergies|synergistic)\b/gi, w: 5, label: 'synergy', why: '"시너지"는 겹치는 부분이 무엇인지 말하지 않습니다.', fixes: ['overlap', '같이 쓰는 부분'], rw: 'overlap' },
    { re: /\bdisrupt(?:ive|ion|ing)?\b/gi, w: 5, label: 'disrupt', why: '산업을 뒤흔든다는 말은 대개 과장입니다.', fixes: ['changed', 'replaced', '구체적으로 무엇이 바뀌었는지'], rw: 'changed' },
    { re: /\bunlock(?:ing|s|ed)?\s+(?:the\s+)?(?:potential|possibilities|value|growth|future)\b/gi, w: 6, label: 'unlock potential', why: '"가능성을 열다"는 결과를 말하지 않습니다.', fixes: ['grew X from A to B', 'enabled X'], rw: 'enabled' },
    { re: /\bempower(?:ing|ed|s)?\b/gi, w: 4, label: 'empower', why: '누구에게 무엇을 할 수 있게 했는지 쓰세요.', fixes: ['help', 'let people'], rw: 'help' },
    { re: /\btransformative\b/gi, w: 5, label: 'transformative', why: '무엇이 얼마나 달라졌는지 수치가 없으면 빈 단어입니다.', fixes: ['달라진 점을 숫자로'], rw: '' },
    { re: /\bparadigm shift\b/gi, w: 8, label: 'paradigm shift', why: '가장 상투적인 과장 표현입니다.', fixes: ['방식이 어떻게 바뀐지 한 문장으로'], rw: 'shift' },
    { re: /\bin today'?s (?:fast[- ]paced|ever[- ]evolving|rapidly changing|dynamic|competitive) (?:world|landscape|market|era)\b/gi, w: 8, label: 'in today\'s fast-paced world', why: '도입부 상투구. 지워도 뒤 문장이 그대로 통합니다.', fixes: ['웅 — 도입부째로 삭제'], rw: '' },
    { re: /\b(?:let'?s )?dive (?:deep |right )?in(?:to)?\b/gi, w: 3, label: 'let\'s dive in', why: '말로만 넘기는 도입부입니다.', fixes: ['삭제'], rw: '' },
    { re: /\bthe future is (?:here|now)\b/gi, w: 5, label: 'the future is here', why: '근거 없는 선언입니다.', fixes: ['삭제', '구체적 사실'], rw: '' },
    { re: /\bskyrocket(?:ed|ing|s)?\b/gi, w: 5, label: 'skyrocket', why: '숫자를 직접 쓰세요.', fixes: ['grew 34%', '3배로 늘었다'], rw: 'grew' },
    { re: /\belevate\b/gi, w: 4, label: 'elevate', why: '무엇을 어떻게 높였는지 쓰세요.', fixes: ['improve', 'raise'], rw: 'improve' },
    { re: /\brobust\b/gi, w: 3, label: 'robust', why: '형용사만으로는 품질을 증명하지 못합니다.', fixes: ['solid', 'measured'], rw: 'solid' },
    { re: /\bfoster(?:ing|s|ed)?\b/gi, w: 3, label: 'foster', why: '누가 무엇을 했는지 주어로 쓰세요.', fixes: ['build', 'run'], rw: 'build' },
    { re: /\bembark(?:ing|s|ed)?\s+(?:on|upon)\b/gi, w: 4, label: 'embark on', why: '"여정을 시작하다"류 상투구.', fixes: ['start', 'begin'], rw: 'start' },
    { re: /\bjourney\b/gi, w: 4, label: 'journey', why: '"여정"은 내용 없이 분위기만 만듭니다. 기간과 과정을 적으세요.', fixes: ['work', 'process', '3주간의 작업'], rw: 'work' },
    { re: /\b(?:a )?testament to\b/gi, w: 6, label: 'a testament to', why: '상투적 칭찬입니다.', fixes: ['shows', '증거: 결과를 직접'], rw: 'shows' },
    { re: /\bwhat an incredible\b/gi, w: 5, label: 'what an incredible', why: '감탄으로 시작하지 말고 사실부터.', fixes: ['삭제'], rw: '' },
    { re: /\bmind[- ]blowing\b/gi, w: 5, label: 'mind-blowing', why: '과장 형용사.', fixes: ['삭제', '숫자로'], rw: '' },
    { re: /\bnext[- ]level\b/gi, w: 5, label: 'next-level', why: '과장 형용사.', fixes: ['삭제', '구체적으로'], rw: '' },
    { re: /\bwithout further ado\b/gi, w: 6, label: 'without further ado', why: '군더더기 도입부.', fixes: ['삭제'], rw: '' },
    { re: /\bstay tuned\b/gi, w: 4, label: 'stay tuned', why: '예고만 하고 내용이 없습니다.', fixes: ['다음 글이 나오면 날짜와 함께'], rw: '' },
    { re: /\b(?:proud|honored|humbled|blessed) to\b/gi, w: 4, label: 'proud to', why: '감정 앞세우기.', fixes: ['We shipped', 'I joined'], rw: '' },
    { re: /\b(?:change|changing) the game\b/gi, w: 6, label: 'change the game', why: '무엇이 바뀌었는지 말하지 않습니다.', fixes: ['구체적 변화'], rw: '' },
    { re: /\b(?:at|on) the (?:forefront|cutting edge) of\b/gi, w: 4, label: 'at the forefront of', why: '자리 매김 상투구.', fixes: ['in', 'working on'], rw: 'in' },
    { re: /\bworld[- ]class\b/gi, w: 5, label: 'world-class', why: '근거 없는 최상급.', fixes: ['구체적 기준'], rw: '' },
    { re: /\b(?:make|making|made) (?:a )?(?:real )?(?:impact|difference)\b/gi, w: 4, label: 'make an impact', why: '임팩트는 누구에게 얼마나인지로 증명합니다.', fixes: ['cut X by 12%', '구체적 결과'], rw: 'change' },
    { re: /\bfuel(?:ing|ed|s)? (?:our|the|your) (?:growth|journey|success)\b/gi, w: 4, label: 'fuel growth', why: '과장 비유.', fixes: ['grew'], rw: 'grew' },
    { re: /\bcan'?t wait to (?:share|see)\b/gi, w: 3, label: 'can\'t wait to', why: '감탄 예고.', fixes: ['삭제'], rw: '' },
    { re: /\b(?:super|really|incredibly) (?:proud|excited|thrilled)\b/gi, w: 5, label: 'super excited', why: '과한 감정 강조.', fixes: ['삭제', '사실만'], rw: '' },
    { re: /\b10x\b/gi, w: 4, label: '10x', why: '측정한 적 있나요? 있으면 근거를, 없으면 지우세요.', fixes: ['구체적 배수 + 측정 방법'], rw: '' },
    { re: /\bexciting (?:news|update|announcement)\b/gi, w: 4, label: 'exciting news', why: '흥분은 독자가 정할 일입니다.', fixes: ['update', 'news'], rw: 'update' },

    /* --- Korean --- */
    { re: /(?:\uC815\uB9D0\s*)?\uAE30\uC058\uAC8C\uB3C4|\uAE30\uC058\uACE0\s*\uC788\uB2E4\uACE0|\uAE30\uBF10 \uB9C8\uC74C\uC73C\uB85C/g, w: 6, label: '기쁜 마음으로', why: '감정을 앞세운 상투적 도입입니다.', fixes: ['바로 본론부터: "출시했습니다"'], rw: '' },
    { re: /(?:(?:정말|무척|대단히)\s*)?뜻깊은/g, w: 5, label: '뜻깊은', why: '내용 없는 감상 형용사입니다. 무엇을 했는지로 바꾸세요.', fixes: ['구체적 사실 (기간, 숫자, 결과)'], rw: '' },
    { re: /\uC5EC\uC815/g, w: 4, label: '여정', why: '"여정"은 내용 없이 분위기만 만듭니다. 기간과 과정을 적으세요.', fixes: ['과정', '작업', '3주간의 작업'], rw: '과정' },
    { re: /\uBB34\uD55C\uD55C\s*\uAC00\uB2A5\uC131|\uB2F4\uAE30\uC790|\uB354 \uB098\uC740 \uBBF8\uB798/g, w: 8, label: '무한한 가능성', why: '가장 흔한 AI 슬롭 구절입니다. 무엇이 가능한지 한 가지라도 쓰세요.', fixes: ['구체적인 한 가지: "X가 Y분 걸린다"'], rw: '' },
    { re: /\uD55C\s*\uAC78\uC74C\s*\uB354\s*\uB098\uC544\uAC00/g, w: 5, label: '한 걸음 더 나아가', why: '진전을 뭉갠 상투구.', fixes: ['"이번에 바뀐 것: ..."'], rw: '' },
    { re: /[\uAC00-\uD7A3]+\s*\uC218\s*\uC788\uC5C8\uC2B5\uB2C8\uB2E4/g, w: 5, label: '~할 수 있었습니다', why: '"~할 수 있었습니다"는 누가 무엇을 했는지 흐립니다. 과거형 동사 하나로 끝내세요.', fixes: ['했/냈습니다 (예: 찾았습니다, 줄였습니다)'], rw: function (m) { return rwHad(m); } },
    { re: /\uD328\uB7EC\uB2E4\uC784/g, w: 8, label: '패러다임', why: '가장 상투적인 과장어입니다. 무엇이 어떻게 바뀌었는지 쓰세요.', fixes: ['방식', '구조', '구체적으로 무엇이 바뀌었는지'], rw: '방식' },
    { re: /\uD600\uC2E0\uC801(?:인|\uC73C\uB85C|\uC774\uBA70|\uC774\uACE0)?|\uD61C\uC2E0\uC801(?:인|\uC73C\uB85C)?/g, w: 6, label: '혁신적인', why: '"혁신적"은 결과가 아니라 기대를 말합니다.', fixes: ['새', '달라진', '구체적 변화'], rw: '' },
    { re: /\uC555\uB3C4\uC801(?:인|\uC73C\uB85C)?|\uD3ED\uBC1C\uC801(?:인)?|\uC720\uB840\uC5C6\uB294/g, w: 5, label: '압도적인', why: '측정 없이 크기만 강조하는 형용사입니다.', fixes: ['숫자로: "2배", "34% 줄었다"'], rw: '' },
    { re: /\uC0C8\uB85C\uC6B4\s*\uC9C0\uD3C9/g, w: 8, label: '새로운 지평', why: '가장 전형적인 AI 슬롭 구절입니다.', fixes: ['"이번에 새로 생긴 것: ..."'], rw: '' },
    { re: /\uC9C4\uC815\uD55C\s*\uAC00\uCE58|\uC9C4\uC815\uD55C\s*\uD611\uC5C5/g, w: 6, label: '진정한 가치', why: '무엇이 가치인지 말하지 않습니다.', fixes: ['구체적 고객 이익: "환불 문의가 12% 줄었다"'], rw: '' },
    { re: /\uCD5C\uC120\uC744\s*\uB2E4\uD558\uACA0\uC2B5\uB2C8\uB2E4|\uCD5C\uC120\uC744\s*\uB2E4\uD560\s*\uAC83/g, w: 4, label: '최선을 다하겠습니다', why: '다짐은 정보가 아닙니다. 계획이 있으면 날짜·숫자로.', fixes: ['"다음 주 금요일까지 X를 올립니다"'], rw: '' },
    { re: /\uC55E\uC73C\uB85C\uB3C4|\uD5A5\uD6C4\uC5D0\uB3C4/g, w: 0, label: '앞으로도', why: '도입 부사. 문장을 짧게 만듭니다.', fixes: ['삭제'], rw: '', onlyWith: true },
    { re: /(?:\uB9CE\uC740|\uD070)\s*\uAD00\uC2EC(?:\uACFC\s*\uC131\uC6D0)?(?:\uC744)?\s*\uBD80\uD0C1|\uB9CE\uC740 \uAD00\uC2EC \uBD80\uD0C1\uB4DC\uB9BD\uB2C8\uB2E4/g, w: 5, label: '많은 관심 부탁', why: '마무리 상투구.', fixes: ['삭제'], rw: '' },
    { re: /\uC9C4\uC2EC\uC73C\uB85C\s*\uAC10\uC0AC(?:\uB4DC\uB9BD\uB2C8\uB2E4|\uD569\uB2C8\uB2E4)/g, w: 3, label: '진심으로 감사드립니다', why: '진심이라는 말을 빼고 누구에게 무엇을 감사하는지 적으면 더 좋습니다.', fixes: ['함께해 주신 분들께 감사드립니다'], rw: '감사드립니다' },
    { re: /(?:\uC815\uB9D0|\uBB34\uCC99)\s*\uAE30\uB300(?:\uB429\uB2C8\uB2E4|\uB41C\uB2E4)/g, w: 4, label: '정말 기대됩니다', why: '감상 마무리는 정보가 없습니다.', fixes: ['삭제', '다음 단계 계획'], rw: '' },
    { re: /\uC601\uAD11(?:\uC785\uB2C8\uB2E4|\uC774\uC5D0\uC694|\uC774\uB2E4)?|\uD070 \uC601\uAD11/g, w: 5, label: '영광입니다', why: '감사 인사 상투구.', fixes: ['삭제', '사실만'], rw: '' },
    { re: /\uC774 \uC790\uB9AC\uB97C (\uBE4C\uC5B4|\uD1B5\uD574)/g, w: 5, label: '이 자리를 빌어', why: '연설체 상투구.', fixes: ['삭제'], rw: '' },
    { re: /\uD568\uAEE8\uD558\uAC8C\s*\uB418\uC5B4|\uD568\uAEE8\uD560 \uC218 \uC788\uC5B4|\uD568\uAEE8\uD574\s*\uC8FC\uC154\uC11C/g, w: 4, label: '함께하게 되어', why: '감사 상투구.', fixes: ['삭제', '무엇을 같이 했는지'], rw: '' },
    { re: /\uC131\uC7A5\uD560 \uC218 \uC788\uB294 (?:좋\uC740 )?\uAE30\uD68C|\uC131\uC7A5\uD560 \uC218 \uC788\uB294 \uAE30\uD68C/g, w: 4, label: '성장할 수 있는 기회', why: '배움 강조 상투구.', fixes: ['배운 점 한 가지를 구체적으로'], rw: '' },
    { re: /\uC5ED\uC0AC\uC801(?:인)?|\uC138\uACC4\s*\uCD5C\uCD08|\uAD6D\uB0B4\s*\uCD5C\uCD08/g, w: 5, label: '역사적인 / 최초', why: '근거 없는 최상급. 진짜 최초면 무엇이 최초인지 쓰세요.', fixes: ['"업계 첫 X — 근거: ..."'], rw: '' },
    { re: /\uB4E0\uB4E0\uD55C (?:파\uD2B8\uB108|\uBC84\uD300\uBAA9|\uC9C0\uC6D0)/g, w: 4, label: '든든한 파트너', why: '홍보 상투구.', fixes: ['실제로 무엇을 같이 했는지'], rw: '' },
    { re: /\uC18C\uC911\uD55C (?:경험|\uC2DC\uAC04|\uC778\uC5F0|\uAC00\uCE58)/g, w: 3, label: '소중한', why: '내용 없는 형용사.', fixes: ['삭제'], rw: '' },
    { re: /\uC78A\uC9C0 \uBABB\uD560|\uC5CA\uC744 \uC218 \uC5C6\uB294/g, w: 4, label: '잊지 못할', why: '감상 형용사.', fixes: ['삭제'], rw: '' },
    { re: /\uD55C\uB9C8\uC74C(?:\uC73C\uB85C)?/g, w: 3, label: '한마음으로', why: '상투적 부사.', fixes: ['삭제', '구체적으로 누가 무엇을 했는지'], rw: '' },
    { re: /\uC9C0\uC18D \uAC00\uB2A5\uD55C (?:성장|\uBBF8\uB798|\uBC1C\uC804)|\uD568께 \uB9CC\uB4E4\uC5B4|\uBBF8\uB798를 \uB9CC\uB4E4/g, w: 4, label: '지속 가능한 미래', why: '구호 상투구.', fixes: ['구체적 목표와 숫자'], rw: '' },
    { re: /\uC0C8\uB85C\uC6B4 \uC2DC\uC791/g, w: 4, label: '새로운 시작', why: '구호 상투구.', fixes: ['무엇을 시작했는지'], rw: '' },
    { re: /\uB05D\uC784\uC5C6\uC774 (?:도전|\uC131장|\uB178\uB825)|\uACC4\uC18D\s*\uB3C4\uC804/g, w: 4, label: '끊임없이 도전', why: '구호 상투구.', fixes: ['삭제', '지금 하는 일'], rw: '' },
    { re: /\uAC00\uB2A5\uC131\uC744 (\uC5F4|\uD655\uC7A5|\uB113\uD790|\uD5A5\uD574)/g, w: 5, label: '가능성을 열다', why: '무엇이 가능한지 말하지 않습니다.', fixes: ['구체적 결과로'], rw: '' },
    { re: /\uCD08\uACA9\uCC28|\uC120\uB3C4\uD560|\uC120\uB3C4\uD558\uB294/g, w: 3, label: '선도', why: '자기 칭찬.', fixes: ['무엇을 했는지'], rw: '' },
    { re: /\uB9CE\uC740 \uACE0\uBBFC \uB05D\uC5D0/g, w: 4, label: '많은 고민 끝에', why: '과정 자랑은 결과를 흐립니다.', fixes: ['삭제'], rw: '' },
    { re: /\uAC1C\uC120\uD574\s*\uB098\uAC00\uACA0\uC2B5\uB2C8\uB2E4|\uC774\uC5B4\uAC00\uACA0\uC2B5\uB2C8\uB2E4|\uD574\uB098\uAC00\uACA0\uC2B5\uB2C8\uB2E4|\uBC1C\uC804\uD558\uACA0\uC2B5\uB2C8\uB2E4/g, w: 4, label: '~해 나가겠습니다', why: '다짐으로 끝내면 남는 게 없습니다. 다음 행동과 날짜를 적으세요.', fixes: ['"다음 스프린트에 X를 합니다"'], rw: '' },
    { re: /\uC815\uB9D0|\uB9E4\uC6B0/g, w: 0, label: '', why: '', fixes: [], rw: '', skip: true },
    { re: /\uAC12\uC9C4/g, w: 4, label: '값진', why: '내용 없는 감상 형용사.', fixes: ['삭제', '구체적 사실'], rw: '' },
    { re: /\uB354 \uB098\uC740/g, w: 3, label: '더 나은', why: '막연한 비교. 무엇이 나아졌는지 쓰세요.', fixes: ['구체적 변화'], rw: '' }
  ].filter(function (c) { return !c.skip; });

  /* ~할 수 있었습니다 → ~했습니다 (흔한 활용만) */
  function rwHad(m) {
    var map = {
      '나아갈 수 있었습니다': '나아갔습니다', '찾을 수 있었습니다': '찾았습니다', '만들어낼 수 있었습니다': '만들었습니다',
      '이뤄낼 수 있었습니다': '이뤘습니다', '얻을 수 있었습니다': '얻었습니다', '누릴 수 있었습니다': '누렸습니다',
      '줄일 수 있었습니다': '줄였습니다', '늘릴 수 있었습니다': '늘렸습니다', '넓힐 수 있었습니다': '넓혔습니다',
      '높일 수 있었습니다': '높였습니다', '키울 수 있었습니다': '키웠습니다', '이어갈 수 있었습니다': '이어갔습니다',
      '확인할 수 있었습니다': '확인했습니다', '달성할 수 있었습니다': '달성했습니다', '제공할 수 있었습니다': '제공했습니다',
      '개선할 수 있었습니다': '개선했습니다', '해결할 수 있었습니다': '해결했습니다', '검증할 수 있었습니다': '검증했습니다'
    };
    var key = m.trim();
    if (map[key]) return map[key];
    return key.replace(/할 수 있었습니다$/, '했습니다').replace(/을 수 있었습니다$/, '었습니다');
  }

  /* --------------------------------------------------------- abstract nouns */
  var ABSTRACT = [
    { re: /\uAC00\uB2A5\uC131/g, w: 1.0, label: '가능성', why: '무엇이 가능한지 말하지 않는 대표 추상어입니다. 숫자·사례로 바꾸세요.', fixes: ['"X가 Y에서 Z로 바뀐다"'] },
    { re: /\uC2DC\uB108\uC9C0|\uBE44\uC804|\uD328\uB7EC\uB2E4\uC784|\uC0DD\uD0DC\uACC4|\uC7A0\uC7AC\uB825|\uC5F4\uB9DD|\uB9C8\uC778\uB4DC\uC14B|\uCC3D\uC758\uC131|\uC5ED\uB7C9|\uC5F4\uC815/g, w: 1.0, label: '추상어', why: '눈에 보이지 않는 추상명사입니다. 누가·무엇을·얼마나로 바꾸세요.', fixes: ['구체적 행동·수치로 바꾸기'] },
    { re: /\uD600\uC2E0|\uC131\uC7A5|\uC601\uD5A5\uB825|\uC194\uB8E8\uC158/g, w: 0.8, label: '추상어', why: '크기나 방향이 없는 단어입니다. 측정된 결과로 바꾸세요.', fixes: ['숫자 + 기간으로'] },
    { re: /\uAC00\uCE58|\uBB38\uD654|\uD611\uC5C5|\uC18C\uD1B5|\uC2E0\uB8B0|\uAE30\uD68C|\uB3C4\uC804|\uC131\uACFC|\uACBD\uD5D8|\uD50C\uB7AB\uD3FC|\uC804\uB7B5|\uBBF8\uB798|\uD6A8\uC728\uC131|\uC0DD\uC0B0\uC131|\uC9C0\uC18D\uAC00\uB2A5\uC131/g, w: 0.5, label: '추상어', why: '자주 쓰지만 내용을 담지 않는 단어입니다. 구체적 사례가 옆에 있으면 괜찮습니다.', fixes: ['한 줄 구체적 예시를 붙이기'] },
    { re: /\bpotential\b|\bsynerg\w+\b|\bvision\b|\becosystem\b|\bmindset\b|\bpassion\b|\bcreativity\b|\binnovation\b|\btransformation\b|\bexcellence\b|\bempowerment\b/gi, w: 1.0, label: '추상어', why: '내용 없는 추상명사입니다. 누가·무엇을·얼마나로 바꾸세요.', fixes: ['a number or a concrete example'] },
    { re: /\bimpact\b|\bgrowth\b|\bvalue\b|\bsolutions?\b|\bopportunit(?:y|ies)\b|\bstrategy\b|\bculture\b|\bcollaboration\b|\bcommunication\b|\btrust\b|\bplatform\b|\bfuture\b|\befficienc(?:y|ies)\b|\bproductivit(?:y|ies)\b|\bexperiences?\b|\bjourney\b/gi, w: 0.5, label: '추상어', why: '자주 쓰지만 내용을 담지 않는 단어입니다. 구체적 사례가 옆에 있으면 괜찮습니다.', fixes: ['구체적 예시·숫자를 붙이기'] }
  ];

  /* ---------------------------------------------------------------- fillers */
  var FILLERS = [
    { re: /(?:정말|매우|너무|굉장히|대단히|무척|드디어|굳이|사실|기본적으로|결론적으로|요약하자면|다시 말해|어쨌든|그야말로|무엇보다도|다시 한번)(?:로|은|는)?[ \t]*/g, w: 3, label: '군더더기 부사', why: '지워도 뜻이 그대로 통하는 강조 부사입니다.', fixes: ['삭제'], rw: '' },
    { re: /\b(?:very|really|extremely|incredibly|truly|basically|actually|literally|simply|ultimately|absolutely)[ \t]+/gi, w: 3, label: 'filler adverb', why: '지워도 뜻이 그대로 통하는 강조 부사입니다.', fixes: ['삭제'], rw: '' },
    { re: /\b(?:needless to say|it goes without saying|as we all know|in conclusion|at the end of the day|for what it'?s worth)\b[,]?[ \t]*/gi, w: 4, label: 'filler phrase', why: '내용 없이 말만 늘리는 상투구입니다.', fixes: ['삭제'], rw: '' },
    { re: /(?:\uC5D0 \uB300\uD574(?:\uC11C)?|\uC774\uB77C\uB294 \uC810\uC5D0\uC11C|\uC744 \uD1B5\uD574|\uB97C \uD1B5\uD574|\uC5D0 \uC788\uC5B4(?:\uC11C)?|\uB418\uC5B4\uC9C4\uB2E4)/g, w: 3, label: '번역투·회피 표현', why: '"~에 대해", "~을 통해" 같은 번역투는 문장을 늘어지게 합니다.', fixes: ['"~를" 로 줄이기: "이를 통해 줄였다" → "이걸로 줄였다"'], rw: '' },
    { re: /\b(?:it is important to note|it'?s worth noting|arguably|in order to|the fact that)\b/gi, w: 3, label: 'hedge phrase', why: '군더더기 회피 표현입니다.', fixes: ['삭제', 'to', 'since'], rw: '' }
  ];

  var STRUCT_RE = /(?:(?:단순한|단지|그저)\s+)?[^.!?\n,]{1,24}(?:이|가)\s*아니라,?[ \t]*|\b(?:it'?s|it is|this is|that'?s|we'?re)?\s*not (?:just |only |about |merely )?[^.!?\n]{1,40},?\s+but (?:also )?/gi;

  /* --------------------------------------------------------------- flags */
  function collectFlags(text) {
    var raw = [];
    var priority = { cliche: 0, structure: 1, abstract: 2, filler: 3, emoji: 4 };

    function scan(entry, type, w, label, why, fixes, rw) {
      var re = new RegExp(entry.source, entry.flags.indexOf('g') >= 0 ? entry.flags : entry.flags + 'g');
      var m;
      while ((m = re.exec(text))) {
        if (!m[0] || !m[0].trim()) { if (m[0] === '') re.lastIndex++; continue; }
        raw.push({
          start: m.index, end: m.index + m[0].length, text: m[0], type: type,
          w: w || 0, label: label, why: why, fixes: fixes || [],
          rw: typeof rw === 'function' ? rw(m[0]) : (rw == null ? null : rw)
        });
        if (re.lastIndex === m.index) re.lastIndex++;
      }
    }

    CLICHES.forEach(function (c) { scan(c.re, 'cliche', c.w, c.label, c.why, c.fixes, c.rw); });
    ABSTRACT.forEach(function (a) { scan(a.re, 'abstract', a.w, a.label, a.why, a.fixes, null); });
    FILLERS.forEach(function (f) { scan(f.re, 'filler', f.w, f.label, f.why, f.fixes, f.rw); });
    scan(STRUCT_RE, 'structure', 0, 'Not X, but Y', '대조 강조("단순한 X가 아니라 Y")는 AI가 즐겨 쓰는 문형입니다. 뒤쪽 내용만 그대로 쓰면 됩니다.', ['"Y가 핵심이다" 한 문장으로', '예: "일하는 방식이 바뀌었다"'], null);

    var reE = new RegExp(EMOJI_RE.source, 'gu');
    var me;
    while ((me = reE.exec(text))) {
      if (!me[0]) { reE.lastIndex++; continue; }
      raw.push({ start: me.index, end: me.index + me[0].length, text: me[0], type: 'emoji', w: 0, label: '이모지', why: '이모지는 감정을 대신해 문장의 정보를 가립니다. 링크드인 글에서는 특히 AI 티가 납니다.', fixes: ['본문에서는 지우기 (꼭 필요하면 문장 끝에 하나만)'], rw: '' });
    }

    raw.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      var l = (b.end - b.start) - (a.end - a.start);
      if (l !== 0) return l;
      return priority[a.type] - priority[b.type];
    });

    var merged = [];
    var lastEnd = -1;
    for (var i = 0; i < raw.length; i++) {
      var f = raw[i];
      if (f.start < lastEnd) continue;
      merged.push(f);
      lastEnd = f.end;
    }
    return merged;
  }

  /* ------------------------------------------------------------ sentences */
  function getSentences(text) {
    var out = [];
    var lines = text.split(/\n+/);
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line) continue;
      if (/^#[\w\uAC00-\uD7A3]/.test(line) && line.indexOf(' ') < 0) continue; /* 해시태그 줄 제외 */
      var re = /[^.!?…\n]+(?:[.!?…]+(?!\d)|$)/g;
      var m;
      while ((m = re.exec(line))) {
        var s = m[0].trim();
        if (!s) { if (re.lastIndex === m.index) re.lastIndex++; continue; }
        var toks = s.match(TOKEN_RE) || [];
        if (toks.length) {
          out.push({
            text: s, tokens: toks.length,
            last: toks[toks.length - 1].toLowerCase(),
            first: toks[0].toLowerCase()
          });
        }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------- analysis */
  function analyze(input) {
    var text = (input || '').replace(/\r\n?/g, '\n');
    var trimmed = text.trim();
    var tokens = trimmed.match(TOKEN_RE) || [];
    var words = tokens.length;
    var chars = trimmed.length;
    var sents = getSentences(trimmed);
    var flags = words ? collectFlags(text) : [];

    var byType = { cliche: [], abstract: [], filler: [], emoji: [], structure: [] };
    flags.forEach(function (f) { byType[f.type].push(f); });

    var numTokens = (trimmed.match(NUM_RE) || []).length;
    var numPer100 = words ? numTokens / words * 100 : 0;
    var emojiCount = (trimmed.match(EMOJI_RE) || []).length;
    var hashtags = (trimmed.match(HASHTAG_RE) || []).length;

    /* --- 1. cliche / hype --- */
    var clicheW = 0;
    byType.cliche.forEach(function (f) { clicheW += f.w; });
    var clicheDensity = words ? clicheW / words * 100 : 0;
    var clicheScore = clamp(clicheDensity * 1.55, 0, 100);

    /* --- 2. abstraction / concreteness --- */
    var abstractW = 0;
    byType.abstract.forEach(function (f) { abstractW += f.w; });
    var abstractDensity = words ? abstractW / words * 100 : 0;
    var abstractScore = clamp(abstractDensity * 11 + (numTokens === 0 && words >= 20 ? 24 : numTokens > 0 && numPer100 < 2 ? 12 : 0), 0, 100);

    /* --- 3. rhythm / structure --- */
    var rhythm = 0;
    rhythm += clamp(emojiCount * 3, 0, 30);
    rhythm += Math.min(25, byType.structure.length * 12);
    var exclaims = (trimmed.match(/[!?]/g) || []).length;
    rhythm += clamp((exclaims - 1) * 3, 0, 18);
    var counted = sents.filter(function (s) { return s.tokens >= 2; });
    if (counted.length >= 3) {
      var lens = counted.map(function (s) { return s.tokens; });
      var mean = lens.reduce(function (a, b) { return a + b; }, 0) / lens.length;
      var variance = lens.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / lens.length;
      var cv = mean ? Math.sqrt(variance) / mean : 0;
      if (cv < 0.22) rhythm += 24; else if (cv < 0.32) rhythm += 20; else if (cv < 0.45) rhythm += 11; else if (cv < 0.6) rhythm += 3;
      var repeatStarts = 0, repeatEnds = 0;
      for (var i = 1; i < counted.length; i++) {
        if (counted[i].first === counted[i - 1].first) repeatStarts++;
        if (counted[i].last === counted[i - 1].last) repeatEnds++;
      }
      rhythm += Math.min(15, repeatStarts * 8) + Math.min(15, repeatEnds * 8);
    }
    rhythm += clamp((hashtags >= 4 ? 6 : 0), 0, 6);
    rhythm = clamp(rhythm, 0, 100);

    /* --- 4. leader / PM voice (fit, then invert to "부재") --- */
    var fit = 0;
    var first = counted.length ? counted[0].tokens : 0;
    if (first && first <= 12) fit += 20; else if (first && first <= 16) fit += 10;
    if (numPer100 >= 3) fit += 20; else if (numPer100 >= 1.5) fit += 12; else if (numTokens > 0) fit += 5;
    var tradeoffRe = /(?:한계|다만|하지만|단점|리스크|트레이드오프|실패|부족|아쉽|확신하기 어렵|모릅니다|모른다|아직|\bhowever\b|\bdownside\b|\btrade-?off\b|\blimitation\b|\bfailed\b|\bdidn'?t work\b|\bnot sure\b|\bwe don'?t know\b|\bthe catch\b|\brisk\b)/i;
    if (tradeoffRe.test(trimmed)) fit += 16;
    var honestyRe = /(?:한계|모릅니다|모른다|아직|확신하기 어렵|부족|실패|아쉽|\blimitation|\bwe don'?t know\b|\bnot sure\b|\bdidn'?t work\b|\bfailed\b|\bunknown\b)/i;
    if (honestyRe.test(trimmed)) fit += 12;
    var actionCount = (trimmed.match(/(?:했습니다|했어요|했고|했습|됐습니다|되었습니다|줄였|늘었|바꿨|붙였|올렸|썼고|썼습니다|만들었|찾았|측정|확인했|적용했|진행했)|\b[a-z]{3,}ed\b/gi) || []).length;
    var actionDensity = words ? actionCount / words * 100 : 0;
    if (actionDensity >= 2.5) fit += 14; else if (actionDensity >= 1.2) fit += 9; else if (actionCount > 0) fit += 4;
    fit += 14 * (1 - clicheScore / 100);
    fit += 14 * (1 - Math.max(clicheScore, abstractScore, rhythm) / 100);
    fit = clamp(fit, 0, 100);
    var leaderScore = clamp(100 - fit, 0, 100);

    /* --- 5. readability / filler --- */
    var filler = 0;
    byType.filler.forEach(function (f) { filler += f.w; });
    filler += hashtags * 4;
    var longSents = counted.filter(function (s) { return s.tokens > 30; }).length;
    filler += longSents * 6;
    filler += (trimmed.match(/[!?]{2,}|…{2,}|\.{4,}/g) || []).length * 3;
    filler += clamp(Math.max(0, exclaims - 3) * 2, 0, 8);
    var allcaps = (trimmed.match(/\b[A-Z]{3,}\b/g) || []).filter(function (w) { return !/^[A-Z]{2,4}$/.test(w) || w.length > 4; }).length;
    filler += clamp(allcaps * 3, 0, 9);
    filler = clamp(filler, 0, 100);

    /* --- overall --- */
    var rawScore = clicheScore * 0.32 + abstractScore * 0.18 + rhythm * 0.2 + leaderScore * 0.15 + filler * 0.15;
    var score = rawScore > 0 ? Math.round(100 * Math.pow(clamp(rawScore, 0, 100) / 100, 0.8)) : 0;
    if (words === 0) score = 0;

    var grade = 'CLEAN';
    if (score > 45) grade = 'HEAVY SLOP'; else if (score > 15) grade = 'MILD SLOP';

    var axes = [
      { key: 'cliche', name: '클리셰 · 과장 표현', desc: 'thrilled to announce, 혁신적인, 패러다임', value: round(clicheScore) },
      { key: 'abstract', name: '공허한 추상명사', desc: '가능성·가치·성장 같은 말 vs 숫자·사례', value: round(abstractScore) },
      { key: 'rhythm', name: '리듬 · 구조 단조로움', desc: '같은 길이의 문장, 이모지, Not X but Y', value: round(rhythm) },
      { key: 'leader', name: '리더 문체 부재', desc: '짧은 결론·수치·트레이드오프·한계 언급 없음', value: round(leaderScore) },
      { key: 'filler', name: '가독성 · 군더더기', desc: '강조 부사, 해시태그, 긴 문장, 번역투', value: round(filler) }
    ];

    var counts = {
      cliche: byType.cliche.length, abstract: byType.abstract.length, filler: byType.filler.length,
      structure: byType.structure.length, emoji: emojiCount
    };

    return {
      empty: words === 0,
      score: score,
      grade: grade,
      axes: axes,
      flags: flags,
      counts: counts,
      stats: {
        words: words, chars: chars, sentences: sents.length,
        avgSentence: sents.length ? +(words / sents.length).toFixed(1) : 0,
        numTokens: numTokens, numPer100: +numPer100.toFixed(1),
        clicheW: clicheW, clichePer100: +clicheDensity.toFixed(1),
        emoji: emojiCount, hashtags: hashtags,
        firstSentence: first
      }
    };
  }

  /* ---------------------------------------------------------- style stats */
  var STOP = {};
  ('the a an to of and in is it for on that this with as at be are was were we our i you your they their he she his her but or not by from have has had will can do does did so if than then about into over after more most very just also only its'.split(' ')).forEach(function (w) { STOP[w] = 1; });
  ('그리고 하지만 및 또한 있다 이다 것을 위해 대한 하는 하고 등 수 것 이 가 은 는 을 를 에 로 와 과 도 만 으로 것들 더 또 그 저 이번 우리 저희 팀 모두 함께 이나 거나'.split(' ')).forEach(function (w) { STOP[w] = 1; });

  function styleStats(input) {
    var text = (input || '').replace(/\r\n?/g, '\n').trim();
    var tokens = text.match(TOKEN_RE) || [];
    var words = tokens.length;
    var sents = getSentences(text).filter(function (s) { return s.tokens >= 2; });
    var lens = sents.map(function (s) { return s.tokens; });
    var mean = lens.length ? lens.reduce(function (a, b) { return a + b; }, 0) / lens.length : 0;
    var variance = lens.length ? lens.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / lens.length : 0;
    var cv = mean ? Math.sqrt(variance) / mean : 0;
    var nums = (text.match(NUM_RE) || []).length;
    var flags = collectFlags(text);
    var clicheW = 0, clicheHits = 0, emoji = 0;
    flags.forEach(function (f) { if (f.type === 'cliche') { clicheW += f.w; clicheHits++; } if (f.type === 'emoji') emoji++; });
    var lower = tokens.map(function (t) { return t.toLowerCase(); });
    var uniq = {};
    var freq = {};
    var contentCount = 0;
    lower.forEach(function (w) {
      uniq[w] = 1;
      if (w.length < 2 || STOP[w]) return;
      freq[w] = (freq[w] || 0) + 1; contentCount++;
    });
    var top = 0, topWord = '';
    Object.keys(freq).forEach(function (k) { if (freq[k] > top) { top = freq[k]; topWord = k; } });
    var formal = (text.match(/(?:습니다|합니다|입니다|됩니다|입니다\.)/g) || []).length;
    var casual = (text.match(/(?:해요|예요|이에요|어요|아요|네요|죠)/g) || []).length;
    var tone = formal + casual === 0 ? (words ? (/\b(?:we|I|the|and)\b/i.test(text) ? '영문' : '기타') : '-') : (formal >= casual ? '합니다체' : '해요체');
    return {
      words: words,
      sentences: sents.length,
      avgSentence: +mean.toFixed(1),
      sentenceCV: +cv.toFixed(2),
      firstSentence: lens.length ? lens[0] : 0,
      numPer100: words ? +(nums / words * 100).toFixed(1) : 0,
      clicheHits: clicheHits,
      clicheWPer100: words ? +(clicheW / words * 100).toFixed(1) : 0,
      emojiPer100: words ? +(emoji / words * 100).toFixed(1) : 0,
      diversity: words ? +(Object.keys(uniq).length / words * 100).toFixed(0) : 0,
      topWord: topWord, topWordShare: contentCount ? +(top / contentCount * 100).toFixed(1) : 0,
      tone: tone
    };
  }

  /* -------------------------------------------------------------- rewrite */
  function rwReplace(text, re, fn) {
    return text.replace(re, typeof fn === 'function' ? fn : function () { return fn; });
  }

  function rewrite(input) {
    var t = (input || '').replace(/\r\n?/g, '\n');
    var orig = t.trim();
    if (!orig) return '';

    /* 1) 문장째로 날리는 상투구 (사실 정보가 없는 문장) */
    t = rwReplace(t, /[^\n.!?]*(?:무한한\s*가능성|한\s*걸음\s*더\s*나아가|새로운\s*지평)[^\n.!?]*[.!?]?/g, '');
    t = rwReplace(t, /[^\n.!?]*(?:뜻깊은|값진)\s*(?:여정|경험|배움|시간)[^\n.!?]*[.!?]?/g, '');
    t = rwReplace(t, /[^\n.!?]*(?:앞으로도|향후에도)[^\n.!?]*(?:하겠습니다|나가겠습니다|이어가겠습니다|다짐|기대됩니다)[^\n.!?]*[.!?]?/g, '');
    t = rwReplace(t, /[^\n.!?]*(?:정말|무척)\s*기대(?:됩니다|된다)[^\n.!?]*[.!?]?/g, '');
    t = rwReplace(t, /[^\n.!?]*최선을\s*다하겠습니다[^\n.!?]*[.!?]?/g, '');
    t = rwReplace(t, /\b(?:in today'?s|in this) (?:fast[- ]paced|ever[- ]evolving|rapidly changing|dynamic)[^\n.!?]*world[,.]?\s*/gi, '');
    t = rwReplace(t, /\b(?:let'?s )?dive (?:deep |right )?in(?:to)?[.!]?\s*/gi, '');
    t = rwReplace(t, /\bwithout further ado[,]?\s*/gi, '');
    t = rwReplace(t, /\bstay tuned[.!]?\s*/gi, '');
    t = rwReplace(t, /\bcan'?t wait to (?:share|see)[^.!?\n]*[.!]?\s*/gi, '');

    /* 2) 문장 다듬기 */
    t = rwReplace(t, /(?:이\s*)?여정에\s*함께해\s*주신\s*/g, '함께해 주신 ');
    t = rwReplace(t, /함께해\s*주신\s*모든\s*분들께\s*진심으로\s*감사드립니다/g, '함께해 주신 분들께 감사드립니다');
    t = rwReplace(t, /진심으로\s*/g, '');
    t = rwReplace(t, /\b(?:I'?m|I am|we'?re|we are)\s+(?:thrilled|excited|delighted|humbled|proud|honored|happy|super excited)\s+to\s+(?:announce|share)\s+that\s+/gi, '');
    t = rwReplace(t, /\b(?:I'?m|I am|we'?re|we are)\s+(?:thrilled|excited|delighted|humbled|proud|honored|happy|super excited)\s+to\s+announce\s+/gi, 'Announcing ');
    t = rwReplace(t, /\b(?:I'?m|I am|we'?re|we are)\s+(?:thrilled|excited|delighted|humbled|proud|honored|happy|super excited)\s+to\s+share\s+/gi, 'Sharing ');
    t = rwReplace(t, /\b(?:super|really|incredibly) (?:proud|excited|thrilled)\b\s*/gi, '');
    t = rwReplace(t, /\b(?:proud|honored|humbled|blessed) to\s+/gi, '');

    /* 3) 표현 치환 */
    var maps = [
      [/(?:단순한|단지|그저)?\s*[^.!?\n,]{1,24}(?:이|가)\s*아니라,?\s*/g, ''],
      [/방식의\s*패러다임을\s*바꾸는/g, '방식을 바꾸는'],
      [/패러다임을\s*바꾸는/g, '방식을 바꾸는'],
      [/[가-힣]+\s*수\s*있었습니다/g, function (m) { return rwHad(m); }],
      [/[가-힣]+\s*수\s*있도록/g, ''],
      [/패러다임/g, '방식'],
      [/혁신적(?:인|으로|이며|이고)?\s*/g, ''],
      [/압도적(?:인|으로)?\s*/g, ''],
      [/폭발적(?:인)?\s*/g, ''],
      [/유례없는\s*/g, ''],
      [/역사적(?:인)?\s*/g, ''],
      [/새로운\s*지평/g, ''],
      [/진정한\s*/g, ''],
      [/무한한\s*/g, ''],
      [/한마음으로\s*/g, ''],
      [/많은 고민 끝에\s*/g, ''],
      [/꾸준히\s*/g, ''],
      [/드디어\s*/g, ''],
      [/정말\s*|매우\s*|무척\s*|굉장히\s*|대단히\s*|너무\s*/g, ''],
      [/사실\s*|기본적으로\s*|결론적으로\s*|요약하자면\s*|다시 말해\s*|어쨌든\s*|그야말로\s*|무엇보다도\s*/g, ''],
      [/이 자리를 (?:빌어|통해)\s*/g, ''],
      [/큰 영광입니다|영광입니다/g, ''],
      [/최선을 다하겠습니다/g, ''],
      [/앞으로도\s*|향후에도\s*/g, ''],
      [/\s*(?:에 대해(?:서)?|이라는 점에서|을 통해|를 통해|에 있어(?:서)?)\s*/g, function (m) {
        if (/에 대해/.test(m)) return ' ';
        if (/점에서/.test(m)) return ' ';
        return '로 '; /* ~을 통해 → 로 (거친 축약) */
      }],
      [/\bgame[- ]?changer\b/gi, 'real shift'],
      [/\b(?:revolutionary|revolutioniz\w*)\b/gi, 'new'],
      [/\bcutting[- ]edge\b|\bstate[- ]of[- ]the[- ]art\b/gi, 'latest'],
      [/\bseamless(?:ly)?\b/gi, 'smooth'],
      [/\bleverage\b/gi, 'use'],
      [/\b(?:synergy|synergies|synergistic)\b/gi, 'overlap'],
      [/\bdisrupt(?:ive|ion|ing)?\b/gi, 'changed'],
      [/\bunlock(?:ing|s|ed)?\s+(?:the\s+)?(?:potential|possibilities|value|growth|future)\b/gi, 'enabled'],
      [/\bempower(?:ing|ed|s)?\b/gi, 'help'],
      [/\btransformative\b/gi, ''],
      [/\bparadigm shift\b/gi, 'shift'],
      [/\bthe future is (?:here|now)\b/gi, ''],
      [/\bskyrocket(?:ed|ing|s)?\b/gi, 'grew'],
      [/\belevate\b/gi, 'improve'],
      [/\brobust\b/gi, 'solid'],
      [/\bfoster(?:ing|s|ed)?\b/gi, 'build'],
      [/\bembark(?:ing|s|ed)?\s+(?:on|upon)\b/gi, 'start'],
      [/\bjourney\b/gi, 'work'],
      [/\b(?:a )?testament to\b/gi, 'shows'],
      [/\bwhat an incredible\s*/gi, ''],
      [/\bmind[- ]blowing\b|\bnext[- ]level\b|\bworld[- ]class\b/gi, ''],
      [/\b(?:change|changing) the game\b/gi, 'change'],
      [/\b(?:at|on) the (?:forefront|cutting edge) of\b/gi, 'in'],
      [/\b(?:make|making|made) (?:a )?(?:real )?(?:impact|difference)\b/gi, 'change'],
      [/\bfuel(?:ing|ed|s)? (?:our|the|your) (?:growth|journey|success)\b/gi, 'grew'],
      [/\b10x\b/gi, ''],
      [/\bexciting (?:news|update|announcement)\b/gi, 'update'],
      [/\bthrilled\b/gi, 'glad'],
      [/\b(?:very|really|extremely|incredibly|truly|basically|actually|literally|simply|ultimately|absolutely)\s+/gi, ''],
      [/\b(?:needless to say|it goes without saying|as we all know|in conclusion|at the end of the day)[,]?\s*/gi, '']
    ];
    maps.forEach(function (p) { t = rwReplace(t, p[0], p[1]); });

    /* 4) 이모지 · 해시태그 · 구두점 */
    t = t.replace(EMOJI_RE, '');
    t = t.replace(/[ \t]+#[^\s#]+/g, function (m) { return /^[\s]+$/.test(m) ? ' ' : ' ' + m.trim(); });
    t = t.replace(/(^|\n)\s*(?:#[\w\uAC00-\uD7A3-]+\s*)+/g, '$1');
    t = t.replace(/!{2,}/g, '.');
    t = t.replace(/!/g, '.');
    t = t.replace(/([.!?])\1+/g, '$1');
    t = t.replace(/[ \t]{2,}/g, ' ');
    t = t.replace(/\s+([.,!?])/g, '$1');
    t = t.replace(/([.,!?])\1+/g, '$1');
    t = t.replace(/[ \t]+\n/g, '\n');
    t = t.replace(/\n{3,}/g, '\n\n');
    /* 빈 문장 / 점만 남은 줄 제거 */
    t = t.split('\n').map(function (line) {
      var l = line.trim();
      if (/^[.,!?~\s]*$/.test(l)) return '';
      return l;
    }).filter(function (l) { return l.length > 0; }).join('\n');
    /* 문장 첫 글자 대문자 */
    t = t.replace(/(^|[.!?]\s+|\n)([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    t = t.replace(/^[\s.,]+/, '').replace(/[\s]+$/, '');
    /* 연속된 마침표 정리 */
    t = t.replace(/\.\s*\./g, '.');
    t = t.replace(/[ \t]+\./g, '.');
    return t;
  }

  /* -------------------------------------------------------------- samples */
  var SAMPLES = [
    {
      id: 'slop', label: 'AI 슬롭', note: '링크드인 상투구 풀세트',
      text: '🚀 I\'m thrilled to announce that 우리 팀이 드디어 새로운 AI 기반 협업 플랫폼을 출시했습니다!! 🎉\n\n이번 프로젝트는 정말 뜻깊은 여정이었습니다. 우리는 무한한 가능성을 향해 한 걸음 더 나아갈 수 있었습니다. ✨\n\n단순한 기능 추가가 아니라, 일하는 방식의 패러다임을 바꾸는 혁신적인 시도였습니다.🔥\n\n팀원 모두가 한마음으로 협업한 덕분에 압도적인 성과를 만들어낼 수 있었습니다. 💪\n\n앞으로도 우리는 새로운 지평을 열어가며, 고객에게 진정한 가치를 전달할 수 있도록 최선을 다하겠습니다!\n\n이 여정에 함께해 주신 모든 분들께 진심으로 감사드립니다! 우리의 미래가 정말 기대됩니다! 🚀\n\n#AI #Innovation #FutureOfWork #Collaboration #Growth'
    },
    {
      id: 'draft', label: '보통 초안', note: '무난하지만 살짝 AI 티',
      text: '최근 사내 해커톤에 참여해서 결제 실패 알림을 개선하는 프로젝트를 진행했습니다.\n처음에는 실패 원인이 5가지로 나뉘어 있어 고객이 어디서 막혔는지 파악하기 어려웠습니다.\n팀원들과 함께 많은 고민 끝에 알림 문구를 원인별로 다시 쓰고 재시도 버튼을 첫 화면에 올렸습니다.\n덕분에 데모에서 참가자 12명 중 9명이 개선 전보다 원인을 빨리 찾을 수 있었습니다.\n이번 프로젝트는 팀 모두에게 뜻깊은 경험이었습니다.\n앞으로도 고객의 더 나은 경험을 위해 꾸준히 개선해 나가겠습니다.'
    },
    {
      id: 'po', label: 'PO 메모', note: '결론·수치·한계가 있는 글',
      text: '결론: 재시도 버튼을 첫 화면으로 올리면 결제 실패 이탈이 줄어듭니다.\n\n근거는 해커톤 데모입니다. 12명 중 9명이 개선 전보다 실패 원인을 빨리 찾았습니다.\n바꾼 건 두 가지입니다. 알림 문구를 원인별로 다시 썼고, 재시도 버튼을 첫 화면에 붙였습니다.\n\n한계도 분명합니다. 표본이 12명이라 효과 크기는 아직 모릅니다. 실트래픽에서는 실패율이 높은 카드사에 쏠릴 수 있습니다.\n다음 스프린트 2주 동안 A/B 테스트로 확인하고, 전환율이 3%p 이상 오르면 전체 적용하겠습니다.'
    }
  ];

  return {
    analyze: analyze,
    rewrite: rewrite,
    styleStats: styleStats,
    getSentences: getSentences,
    SAMPLES: SAMPLES
  };
});
