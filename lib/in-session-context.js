import { isDeepStrictEqual } from 'node:util';
import { readContextHistory, hasLegacyContext } from './context-history.js';

const nativeId = turn => `turn-${turn}`;
const isTurn = turn => Number.isSafeInteger(turn) && turn > 0;
const isId = id => typeof id === 'string' && /^[\w-]{1,120}$/.test(id);
const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;

/** Validate stored references before the same history can drive a model request. */
export function inSessionRevision(state) {
  const dictionary = value => value && typeof value === 'object' && !Array.isArray(value);
  if (state?.version !== 1 || !Number.isSafeInteger(state.through) || state.through < 0
    || !dictionary(state.nodes) || !dictionary(state.tails) || !Array.isArray(state.removed)) return false;
  const { nodes, head, pending } = state;
  const hasNode = id => isId(id) && own(nodes, id) !== undefined;
  const parent = id => id === null || hasNode(id);
  return parent(head) && state.removed.every(hasNode) && Object.entries(nodes).every(([id, node]) =>
    isId(id) && dictionary(node) && isTurn(node.turn) && isTurn(node.group) && parent(node.parent)
    && (node.prompt === undefined || Array.isArray(node.prompt))
    && (node.answer === undefined || node.answer === null || typeof node.answer === 'string')
    && (node.hidePrompt === undefined || typeof node.hidePrompt === 'boolean')
    && (node.textOnly === undefined || typeof node.textOnly === 'boolean'))
    && Object.entries(state.tails).every(([id, tail]) => hasNode(id) && hasNode(tail))
    && (pending === null || (dictionary(pending) && isId(pending.messageId) && isTurn(pending.group) && parent(pending.parent)));
}

function pathTo(nodes, head) {
  const path = [], seen = new Set();
  for (let id = head; id !== null;) {
    const node = own(nodes, id);
    if (node === undefined || seen.has(id)) throw new Error('无法读取工具栏的当前回答历史。');
    path.push({ id, ...node });
    seen.add(id);
    id = node.parent;
  }
  return path.reverse();
}

function initialRevision(turns, legacy) {
  const state = { version: 1, through: 0, nodes: {}, head: null, tails: {}, removed: [], pending: null };
  const hiddenPrompts = new Set(legacy.hidden?.prompts);
  if (!hasLegacyContext(legacy) && hiddenPrompts.size === 0) return state;

  const byTurn = new Map(turns.map(turn => [turn.turn, turn]));
  const hiddenTurns = new Set(legacy.hidden?.turns), hiddenAnswers = new Set(legacy.hidden?.answers);
  const replays = { ...legacy.replays };
  for (const [group, run] of Object.entries(legacy.runs ?? {})) {
    for (const member of run?.turns ?? []) {
      if (member > Number(group)) replays[member] ??= Number(group);
    }
  }
  // First follow the physical log. A replay jumps back to its question's
  // parent; an ordinary turn continues the answer that existed at that point.
  const groups = new Map();
  for (const current of turns) {
    const member = current.turn;
    state.through = member;
    const question = byTurn.get(questionRoot(replays, member)) ?? current;
    const group = question.turn;
    if (hiddenTurns.has(group)) continue;
    let branch = groups.get(group);
    if (!branch) {
      branch = { parent: state.head, first: nativeId(member) };
      groups.set(group, branch);
    }
    const run = legacy.runs?.[group];
    const prompt = legacy.prompts?.[group];
    const original = question.user?.data.content;
    const content = original && prompt ? promptWith(original, prompt.text, prompt.files) : original;
    const native = nativeId(member);
    const slot = legacy.answers?.[member];
    const model = run?.models?.[member];
    const common = { turn: member, group, parent: branch.parent,
      ...(hiddenPrompts.has(group) ? { hidePrompt: true } : {}),
      ...(content && current.user && !isDeepStrictEqual(content, current.user.data.content) ? { prompt: content } : {}) };
    const deleted = hiddenTurns.has(member) || hiddenAnswers.has(member);
    state.nodes[native] = { ...common,
      ...(typeof model?.model === 'string' ? { model: model.model } : {}),
      ...(typeof model?.provider === 'string' ? { provider: model.provider } : {}),
      ...(deleted ? { answer: null } : typeof slot?.override?.text === 'string' ? { answer: slot.override.text } : {}) };
    state.head = native;
    if (deleted) continue;
    let selected = native;
    for (const [index, item] of (slot?.items ?? []).entries()) {
      if (typeof item?.text !== 'string') continue;
      const id = `${native}-legacy-${index}`;
      state.nodes[id] = { ...common, answer: item.text, textOnly: true,
        ...(typeof item.model === 'string' ? { model: item.model } : {}),
        ...(typeof item.provider === 'string' ? { provider: item.provider } : {}) };
      if (slot.active === item.id) selected = id;
    }
    branch.latest = selected;
    if (member === run?.active) branch.selected = selected;
  }
  // Restore choices only after their descendants have owners. Resolve from
  // the leaves so even an inactive outer branch remembers its nested choice.
  const next = new Map();
  for (const branch of groups.values()) {
    next.set(branch.parent, branch.selected ?? branch.latest ?? branch.first);
  }
  for (const id of Object.keys(state.nodes).reverse()) {
    const child = next.get(id);
    if (child) state.tails[id] = state.tails[child] ?? child;
  }
  const first = next.get(null);
  state.head = state.tails[first] ?? first ?? null;
  return state;
}

export function promptWith(original, text, files) {
  if (text === undefined && files === undefined) return original;
  const attachment = block => block.type === 'image' || block.type === 'file';
  return [
    ...(text === undefined ? original.filter(block => block.type === 'text') : text ? [{ type: 'text', text }] : []),
    ...original.filter(block => block.type !== 'text' && !attachment(block)),
    ...(files ?? original.filter(attachment)),
  ];
}

function hasAnswerContent(turn) {
  return turn.answers.some(({ data }) => data.message?.content?.some(block => {
    if (block.type === 'text' || block.type === 'reasoning') return Boolean(block.text?.trim());
    return true;
  }));
}

// The old importer inserted all members of a run before its intervening turns;
// it could also treat a surviving replay as a separate question.
// The last recorded legacy replay bounds what is known to predate conversion.
function repairLegacyRevision(state, saved, turns, legacy) {
  const replays = legacy.replays ?? {};
  const members = Object.keys(replays);
  if (!members.length) return;
  const entries = Object.entries(saved.nodes);
  let latestReplay = 0;
  const groupedOutOfOrder = entries.some(([, node]) => {
    if (node.turn < latestReplay || questionRoot(replays, node.group) !== node.group) return true;
    if (questionRoot(replays, node.turn) < node.turn) latestReplay = node.turn;
    const parent = saved.nodes[node.parent];
    return parent?.turn > node.turn && questionRoot(replays, parent.turn) < node.turn;
  });
  if (!groupedOutOfOrder) return;
  let through = 0;
  for (const member of members.map(Number)) {
    if (member <= saved.through && questionRoot(replays, member) < member) through = Math.max(through, member);
  }
  const baseline = initialRevision(turns.filter(turn => turn.turn <= through), legacy);
  const removed = new Set(saved.removed);
  const surviving = new Set(entries.filter(([id]) => !removed.has(id)).map(([, node]) => questionRoot(replays, node.group)));
  const prefix = new Set(), parents = new Map(), fallback = new Map();
  for (const [id, node] of entries) {
    const basis = baseline.nodes[nativeId(node.turn)];
    if (!basis) continue;
    let parent = basis.parent;
    while (parent && (!saved.nodes[parent] || !surviving.has(baseline.nodes[parent].group))) {
      parent = baseline.nodes[parent].parent;
    }
    prefix.add(id);
    state.nodes[id] = { ...node, group: basis.group, parent };
    parents.set(basis.group, parent);
    if (removed.has(id)) continue;
    const previous = state.nodes[fallback.get(parent)];
    if (!previous || (node.answer !== null && (previous.answer === null || node.turn > previous.turn))) fallback.set(parent, id);
  }
  if (!prefix.size) return;

  // Keep the choices recorded along each old path, including inactive tails.
  // A later ordinary follow-up stays on the branch that was actually selected
  // when it was saved. Its parent moves past the repaired historical prefix.
  function readChoices(end, choices, seen) {
    for (let id = end; id && !seen.has(id); id = saved.nodes[id].parent) {
      seen.add(id);
      const node = state.nodes[id];
      if (prefix.has(id) && !removed.has(id) && !choices.has(node.parent)
        && (node.answer !== null || fallback.get(node.parent) === id)) choices.set(node.parent, id);
    }
  }
  const preferred = new Map(), seen = new Set();
  for (const end of [saved.head, ...Object.values(saved.tails)]) readChoices(end, preferred, seen);
  const children = new Map([...fallback, ...preferred]);
  const mapped = new Map();
  function continuation(end) {
    if (!prefix.has(end)) return end;
    if (!mapped.has(end)) {
      const choices = new Map();
      readChoices(end, choices, new Set());
      // A saved edge to a text alternative identifies the answer explicitly.
      // Keep that anchor when its own historical parent has moved.
      let id = state.nodes[end].textOnly && !removed.has(end) ? end : null;
      while (children.has(id)) id = choices.get(id) ?? children.get(id);
      mapped.set(end, id);
    }
    return mapped.get(end);
  }
  function repairedLocation(node) {
    const group = questionRoot(replays, node.group);
    return { group, parent: parents.has(group) ? parents.get(group) : continuation(node.parent) };
  }
  for (const [id, node] of entries) {
    if (!prefix.has(id)) state.nodes[id] = { ...node, ...repairedLocation(node) };
  }
  state.head = continuation(saved.head);
  if (state.pending) state.pending = { ...state.pending, ...repairedLocation(state.pending) };
  const chronological = Object.entries(state.nodes).sort(([, a], [, b]) => a.turn - b.turn);
  state.nodes = Object.fromEntries(chronological);
  state.tails = {};
  for (const [id] of chronological.reverse()) {
    const child = children.get(id);
    if (child) state.tails[id] = state.tails[child] ?? child;
  }
  for (const end of new Set(Object.values(saved.tails))) {
    const tail = continuation(end);
    for (const { id } of pathTo(state.nodes, tail)) {
      if (saved.tails[id] === end) state.tails[id] = tail;
    }
  }
}

/** Extend the saved choice using admitted prompts and their actual turn outcomes. */
export function inSessionView(events, saved, legacy = {}, { includeOpenRetry = false } = {}) {
  const { turns, retryStatus } = readContextHistory(events, saved?.pending?.messageId);
  const state = saved === undefined ? initialRevision(turns, legacy) : {
    ...saved, nodes: { ...saved.nodes }, tails: { ...saved.tails }, removed: [...saved.removed],
  };
  if (saved !== undefined) repairLegacyRevision(state, saved, turns, legacy);
  for (const turn of turns) {
    if (turn.turn <= state.through) continue;
    const id = nativeId(turn.turn);
    const retry = state.pending && turn.input?.id === state.pending.messageId ? state.pending : undefined;
    state.through = turn.turn;
    if (retry) {
      state.pending = null;
      // Only the live tail can be previewed. A stopped or failed retry leaves
      // both the previous selection and its later turns intact on replay.
      if (turn.end === undefined) {
        if (!includeOpenRetry || turn !== turns.at(-1)) continue;
      } else if (turn.end.data.reason?.kind !== 'completed' || !hasAnswerContent(turn)) continue;
    }
    state.nodes[id] = { turn: turn.turn, group: retry?.group ?? turn.turn,
      parent: retry === undefined ? state.head : retry.parent,
      ...(retry?.model ? { model: retry.model.model, provider: retry.model.provider } : {}) };
    state.head = id;
  }
  const replays = legacy.replays ?? {};
  if (Object.keys(replays).length > 0) {
    const deleted = new Set(legacy.hidden?.turns?.filter(turn => questionRoot(replays, turn) === turn));
    if (state.removed.length > 0) {
      const removed = new Set(state.removed);
      const remainingGroups = new Set(Object.entries(state.nodes).filter(([id]) => !removed.has(id)).map(([, node]) => node.group));
      // Older selections used `removed` for both one answer and an entire question.
      for (const id of removed) {
        const { group } = state.nodes[id];
        if (!remainingGroups.has(group)) deleted.add(questionRoot(replays, group));
      }
    }
    if (deleted.size > 0) removeQuestions(state, node => deleted.has(questionRoot(replays, node.group)));
  }
  const path = pathTo(state.nodes, state.head);
  return { state, path, turns, replays, retryStatus, modified: saved !== undefined || hasLegacyContext(legacy) };
}

export function selectPath(view, turn, id) {
  const { path, state } = view;
  const current = path.find(node => node.turn === turn);
  const picked = own(state.nodes, id);
  if (!current || !picked || current.group !== picked.group || state.removed.includes(id) || picked.answer === null) {
    throw new TypeError('这个回答已不可选，请刷新后重试。');
  }
  if (current.id === id) return;
  rememberContinuation(view);
  const tail = own(state.tails, id);
  const continuation = tail ? pathTo(state.nodes, tail) : [];
  state.head = continuation.some(node => node.id === id)
    && continuation.every(node => !state.removed.includes(node.id)) ? tail : id;
}

export function rememberContinuation({ path, state }) {
  for (const node of path) state.tails[node.id] = state.head;
  state.pending = null;
}

export function editTurn({ state }, node, changes) {
  // This version keeps its identity so its later questions and their
  // alternate answers still point to it.
  state.nodes[node.id] = { ...state.nodes[node.id], ...changes };
  state.pending = null;
}

function questionRoot(replays, group) {
  // Every replay was appended after the turn it answers. Ignore stale or
  // malformed forward references rather than conflating unrelated questions.
  let parent;
  while (isTurn(parent = own(replays, group)) && parent < group) group = parent;
  return group;
}

export function deleteQuestion({ state, replays }, node) {
  const root = questionRoot(replays, node.group);
  removeQuestions(state, candidate => questionRoot(replays, candidate.group) === root);
  state.pending = null;
}

function removeQuestions(state, includes) {
  const nodes = Object.entries(state.nodes);
  const deleted = new Set(nodes.filter(([, node]) => includes(node)).map(([id]) => id));
  const nearestParent = start => {
    const seen = new Set();
    let id = start;
    while (deleted.has(id)) {
      if (seen.has(id)) throw new Error('无法读取工具栏的当前回答历史。');
      seen.add(id);
      id = state.nodes[id].parent;
    }
    return id;
  };
  // Keep every unrelated continuation, including tails on inactive paths.
  for (const [id, candidate] of nodes) {
    if (!deleted.has(id) && deleted.has(candidate.parent)) {
      state.nodes[id] = { ...candidate, parent: nearestParent(candidate.parent) };
    }
  }
  state.removed = [...new Set([...state.removed, ...deleted])];
  state.head = nearestParent(state.head);
  for (const [id, tail] of Object.entries(state.tails)) {
    const kept = nearestParent(tail);
    if (deleted.has(id) || kept === null) delete state.tails[id];
    else state.tails[id] = kept;
  }
}

function assistantEdit(message, text, textOnly) {
  const { replayState: _replayState, ...source } = message?.source ?? { kind: 'model', provider: '', model: '' };
  const content = textOnly ? [] : message.content.filter(block => block.type !== 'text');
  return { ...message, role: 'assistant', source, content: [...content, { type: 'text', text }] };
}

function textOf(message) {
  return (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
}

export function inSessionDisplay(view, sessionId) {
  const turnOrder = view.path.map(node => node.turn);
  const contextOrder = turnOrder.some((turn, index) => index > 0 && turn < turnOrder[index - 1]) ? turnOrder : undefined;
  const active = new Set(turnOrder);
  const byTurn = new Map(view.turns.map(turn => [turn.turn, turn]));
  const gone = new Set(view.state.removed);
  const hidden = { turns: view.turns.filter(turn => !active.has(turn.turn)).map(turn => turn.turn), answers: [], prompts: [] };
  const answers = {}, prompts = {}, contextChoices = {}, promptAttachments = {};
  const groups = new Map();
  for (const [id, node] of Object.entries(view.state.nodes)) {
    const turn = byTurn.get(node.turn);
    if (!turn || gone.has(id) || node.answer === null) continue;
    const model = turn.answers.at(-1)?.data.message?.source;
    const preview = node.answer ?? textOf(turn.answers.at(-1)?.data.message);
    if (!groups.has(node.group)) groups.set(node.group, []);
    groups.get(node.group).push({ id, turn: node.turn, sessionId, preview: preview.slice(0, 120),
      model: node.model ?? model?.model, provider: node.provider ?? model?.provider });
  }
  for (const node of view.path) {
    const turn = byTurn.get(node.turn);
    if (!turn) continue;
    if (turn.user) {
      const content = node.prompt ?? turn.user.data.content;
      const files = content.filter(block => block.type === 'file' || block.type === 'image');
      promptAttachments[node.turn] = files;
      if (node.prompt) prompts[node.turn] = { text: textOf({ content }), files };
    }
    if (node.hidePrompt) hidden.prompts.push(node.turn);
    if (node.answer === null) hidden.answers.push(node.turn);
    if (typeof node.answer === 'string') answers[node.turn] = { active: 'native', items: [], override: { text: node.answer } };
    contextChoices[node.turn] = { active: node.id, items: groups.get(node.group) ?? [] };
  }
  return { hidden, answers, prompts, contextChoices, promptAttachments, contextOrder };
}

/** Select only the current answer path, using DSH's immutable render of each event. */
export function projectModelHistory(session, events, view) {
  const history = [];
  const project = event => session.deriveEventMessage(event);
  const push = (event, message = project(event), sourceSeq = event.seq) => {
    if (message != null) history.push({ seq: event.seq, sourceSeq, message, unchanged: message === project(event) });
  };
  const surface = session.surface.nodes;
  // The native system head is always first. An in-history update from an
  // inactive turn is omitted below. Keep the current effective instructions.
  const systemHead = events[surface[0]]?.type === 'system/message' ? events[surface[0]] : undefined;
  const originalHead = events.find(event => event.type === 'system/message' && event.surfaceOp === 'append');
  if (systemHead) push(systemHead);

  const allTurns = new Map(view.turns.map(turn => [turn.turn, turn]));
  const firstTurn = events.find(event => event.type === 'turn/start')?.seq ?? events.length;
  const systemUpdate = event => event.type === 'system/message' && event !== originalHead && event !== systemHead;
  const ordinaryUser = event => event.type === 'user/message' && event.data.source?.kind !== 'compact-checkpoint';
  for (const event of events.slice(0, firstTurn)) {
    if (event.surfaceOp === 'append' && (ordinaryUser(event) || systemUpdate(event))) push(event);
  }
  const replacements = new Map();
  const covered = new Map();
  for (const event of events) {
    const op = event.surfaceOp;
    if (op?.op !== 'replace') continue;
    if (event.type === 'tool/result' && op.startSeq === op.endSeq) {
      const original = covered.get(op.startSeq) ?? op.startSeq;
      replacements.set(original, event);
      covered.set(event.seq, original);
    }
  }
  for (const node of view.path) {
    const turn = allTurns.get(node.turn);
    if (!turn) throw new Error('工具栏当前回答引用了缺失的会话消息。');
    const final = turn.answers.at(-1);
    for (const event of turn.events) {
      if (event.surfaceOp !== 'append') continue;
      if (ordinaryUser(event)) {
        push(event, event === turn.user && node.prompt !== undefined ? { ...project(event), content: node.prompt } : project(event));
      } else if (systemUpdate(event) || (event.type === 'developer/message' && node.answer !== null && !node.textOnly)) {
        push(event);
      } else if (event.type === 'assistant/message' && node.answer !== null && !node.textOnly) {
        if (event === final && typeof node.answer === 'string') push(event, assistantEdit(project(event) ?? event.data.message, node.answer, false));
        else push(event);
      } else if (event.type === 'tool/result' && node.answer !== null && !node.textOnly) {
        push(replacements.get(event.seq) ?? event, undefined, event.seq);
      }
    }
    if (typeof node.answer === 'string' && (node.textOnly || final === undefined)) {
      const message = final?.data.message ?? { id: `${node.id}-assistant`, source: { kind: 'model', provider: '', model: '' } };
      if (final) push(final, assistantEdit(message, node.answer, true));
      else history.push({ seq: -1, message: assistantEdit(message, node.answer, true), unchanged: false });
    }
  }
  return history;
}
