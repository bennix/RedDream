const data = require('./data');
const ai = require('./ai');

const HIDDEN_COUNCIL_SUMMARY_MODEL = 'google/gemini-3.1-pro-preview';
const PARTICIPANTS = ['贾宝玉', '林黛玉', '薛宝钗', '王熙凤', '贾母', '贾政', '史湘云', '贾探春', '袭人', '晴雯'];
const STANCE_HINTS = {
  贾宝玉: '先从自己重情轻物、厌恶俗套的性情说起，但要承认举动惊动长辈、连累旁人。',
  林黛玉: '先顾及寄人篱下的敏感处境，再说明宝玉此举让她既惊且知其心。',
  薛宝钗: '从礼数、分寸和家族体面说话，指出情意再深也不可失了稳重。',
  王熙凤: '从场面、人情和老太太的脸色说话，既能圆场，也能看出这事会牵动众人。',
  贾母: '以长辈口吻护住宝玉和黛玉，强调小儿女性情可怜，但家内和气要紧。',
  贾政: '从父道、功名和家教说话，严厉指出这类举止荒唐、不成体统。',
  史湘云: '从真性情与玩笑间的情分说话，语气爽朗，但不否认长辈会担心。',
  贾探春: '从府中规矩、秩序和后续影响说话，能看见小事背后的治理问题。',
  袭人: '从贴身服侍和劝宝玉安稳的角度说话，担心他一时性起伤身惹祸。',
  晴雯: '从不耐虚礼和不平之气说话，语气直接，替宝玉真心与黛玉委屈处发声。',
};

function templates() {
  return data.load('council_topics.json');
}

function protagonists() {
  const characters = data.load('characters.json');
  return data.load('protagonists.json').map((item) => {
    const info = characters[item.name] || {};
    return { ...item, family: info.family || '', role: info.role || '', personality: info.personality || '', fate: info.fate || '', importance: info.importance || 0 };
  });
}

function findTemplate(topicId) {
  if (!topicId) return null;
  return templates().find((item) => item.id === topicId) || null;
}

function relevantEvents(topic, chapter, eventId) {
  const events = data.load('events.json');
  if (eventId) {
    const event = events.find((item) => item.id === eventId);
    if (event) return [event];
  }
  const matches = [];
  for (const event of events) {
    if (chapter && event.chapter === chapter) matches.push(event);
    else if (topic.includes(event.name) || (event.characters || []).some((name) => topic.includes(name))) matches.push(event);
  }
  return matches.slice(0, 3);
}

function memoryFor(name, events, fallbackChapter) {
  const related = events.filter((event) => (event.characters || []).includes(name));
  if (related.length) return related.slice(0, 2);
  return data.load('events.json').filter((event) => (event.characters || []).includes(name)
    && (fallbackChapter == null || Number(event.chapter || 0) <= fallbackChapter)).slice(0, 2);
}

function stanceFor(name, events, chapter) {
  const characters = data.load('characters.json');
  const people = Object.fromEntries(protagonists().map((item) => [item.name, item]));
  const char = characters[name] || {};
  const protagonist = people[name] || {};
  const memories = memoryFor(name, events, chapter);
  const memoryText = memories.map((event) => `第${event.chapter}回《${event.name}》：${event.description}`).join('；')
    || '当前议题没有直接参与情节，只能依据已知性格与贾府处境谨慎发言';
  return {
    name,
    avatar: protagonist.asset || '',
    family: char.family || '',
    role: char.role || '',
    personality: char.personality || '',
    voice: protagonist.voice || '',
    stance: `${STANCE_HINTS[name] || '依据自身处境谨慎发言'} 我的判断只落在小说事实内：${memoryText}。`,
    evidence: memoryText,
  };
}

function fallbackSummary(topicTitle, statements) {
  const baoyu = statements.find((item) => item.name === '贾宝玉');
  const daiyu = statements.find((item) => item.name === '林黛玉');
  return `依我看，“${topicTitle}”这件事不可只当顽皮，也不必一味苛责。${baoyu ? baoyu.evidence : '宝玉素来重情'}，可见宝玉是情急处露了真心；${daiyu ? daiyu.evidence : '黛玉处境敏感'}，又可见黛玉初来府中，最怕被人轻慢。小儿女有真性情，长辈便该护着几分；只是府里有府里的体面，往后仍要教他们知分寸、惜情分，别叫一块玉反伤了人心。`;
}

function normalizeRounds(rounds) {
  const value = Number.parseInt(rounds, 10);
  if (!Number.isFinite(value)) return 3;
  return Math.max(1, Math.min(8, value));
}

function resolve(topicId, customTopic) {
  const template = findTemplate(topicId);
  let topicPrompt = String(customTopic || '').trim();
  if (!topicPrompt && template) topicPrompt = template.prompt;
  if (!topicPrompt) topicPrompt = '如何看待宝玉摔玉';
  const topicTitle = String(customTopic || '').trim() || (template ? template.title : topicPrompt);
  const chapter = template ? template.chapter : null;
  const eventId = template ? template.event_id : null;
  const events = relevantEvents(topicPrompt, chapter, eventId);
  return {
    topic: topicTitle,
    prompt: topicPrompt,
    template,
    chapter,
    events,
    participants: PARTICIPANTS.map((name) => stanceFor(name, events, chapter)),
  };
}

function speechMarkdown(participant, topicTitle, roundNo, total) {
  const evidence = participant.evidence || '只能依据已知性格与贾府处境谨慎发言';
  const voice = participant.voice || participant.personality || '依据自身处境谨慎发言';
  if (roundNo === 1) {
    return `### 第${roundNo}轮：先表立场\n我看“${topicTitle}”，先要从自己的性情和处境说起。${participant.stance || ''}\n\n**依据**：${evidence}`;
  }
  if (roundNo === total) {
    return `### 第${roundNo}轮：收束己见\n听过众人说法，我仍以为此事不可离开人物本性来看。${participant.name}的口吻应是：${voice} 所以我的结论是，既要看情分，也要看它在贾府规矩里激起的波澜。\n\n> 只就小说事实而言：${evidence}`;
  }
  return `### 第${roundNo}轮：回应补充\n若回应前一轮的争执，我要补一句：这不是孤立的小事。它牵连的不是一个人的脾气，而是各人在贾府中的位置、亲疏与顾虑。以${participant.name}的性情看，重点在于：${voice}\n\n**可援事实**：${evidence}`;
}

function roleMessages(participant, topicTitle, topicPrompt, roundNo, total, delivered) {
  const recent = delivered.slice(-8).map((item) => `- 第${item.round || '?'}轮 ${item.name || ''}：${String(item.stance || '').slice(0, 160)}`).join('\n') || '暂无前序发言。';
  return [
    {
      role: 'system',
      content: `你是《红楼梦》中的${participant.name}。请严格依据给定人物性格、处境和小说事实发言，不得编造小说外经历。你正在参加议事厅多轮讨论。输出 Markdown，可有短小标题；不要替别人总结。每次发言控制在120到220字。引用章回时写成“第3回《黛玉进府》”这样的形式。`,
    },
    {
      role: 'user',
      content: `议题：${topicTitle}\n讨论提示：${topicPrompt}\n当前轮次：第${roundNo}/${total}轮\n你的身份：${participant.name}；${participant.family || ''}；${participant.role || ''}\n你的性格：${participant.personality || ''}\n你的口吻：${participant.voice || ''}\n你可用的小说事实：${participant.evidence || ''}\n前序发言：\n${recent}\n请以第一人称发言，体现你的身份特点和当下处境。`,
    },
  ];
}

async function summarize(topicTitle, topicPrompt, statements) {
  const fallback = fallbackSummary(topicTitle, statements);
  try {
    const text = await ai.complete([
      { role: 'system', content: '你只根据给定《红楼梦》人物发言与事实总结，不得新增情节。请以贾母口吻作最后结论：慈祥、有长辈权威、偏护宝玉但也重家内和气。输出一段中文，不超过180字。' },
      { role: 'user', content: `议题：${topicTitle}\n讨论提示：${topicPrompt}\n众人发言：\n${statements.map((item) => `- ${item.name}：${item.stance}`).join('\n')}` },
    ], HIDDEN_COUNCIL_SUMMARY_MODEL);
    return { text: text.trim() || fallback, source: 'hidden_gemini' };
  } catch (_) {
    return { text: fallback, source: 'local_fallback' };
  }
}

function jiamuAvatar() {
  return protagonists().find((item) => item.name === '贾母')?.asset || '';
}

async function discuss(topicId, customTopic) {
  const resolved = resolve(topicId, customTopic);
  const conclusion = await summarize(resolved.topic, resolved.prompt, resolved.participants);
  return {
    ...resolved,
    conclusion: { speaker: '贾母', avatar: jiamuAvatar(), content: conclusion.text, source: conclusion.source },
  };
}

async function* streamDiscussion(topicId, customTopic, rounds) {
  const resolved = resolve(topicId, customTopic);
  const total = normalizeRounds(rounds);
  yield { type: 'start', topic: resolved.topic, prompt: resolved.prompt, rounds: total, participants: resolved.participants, events: resolved.events };
  const delivered = [];
  for (let roundNo = 1; roundNo <= total; roundNo += 1) {
    yield { type: 'round_start', round: roundNo, rounds: total };
    for (const participant of resolved.participants) {
      const speechId = `r${roundNo}-${participant.name}`;
      yield { type: 'speech_start', id: speechId, round: roundNo, speaker: participant.name, avatar: participant.avatar || '', family: participant.family || '', role: participant.role || '' };
      let speech = '';
      try {
        for await (const chunk of ai.stream(roleMessages(participant, resolved.topic, resolved.prompt, roundNo, total, delivered))) {
          speech += chunk;
          yield { type: 'speech_delta', id: speechId, content: chunk };
        }
      } catch (_) { speech = ''; }
      if (!speech.trim()) {
        speech = speechMarkdown(participant, resolved.topic, roundNo, total);
        for (let i = 0; i < speech.length; i += 18) yield { type: 'speech_delta', id: speechId, content: speech.slice(i, i + 18) };
      }
      yield { type: 'speech_done', id: speechId, content: speech };
      delivered.push({ ...participant, round: roundNo, stance: speech });
    }
    yield { type: 'round_done', round: roundNo };
  }
  const conclusion = await summarize(resolved.topic, resolved.prompt, delivered.length ? delivered : resolved.participants);
  const avatar = jiamuAvatar();
  yield { type: 'conclusion_start', speaker: '贾母', avatar, source: conclusion.source };
  const markdown = `### 贾母最后结论\n${conclusion.text}`;
  for (let i = 0; i < markdown.length; i += 18) yield { type: 'conclusion_delta', content: markdown.slice(i, i + 18) };
  yield { type: 'conclusion_done', speaker: '贾母', avatar, content: markdown, source: conclusion.source };
  yield { type: 'done' };
}

module.exports = { templates, protagonists, discuss, streamDiscussion };
