
/**
 * DSH session compatibility helpers.
 * Adapted from message-edit research.
 */

export function sessionEvents(session) {
  const events = typeof session?.snapshotEvents === 'function'
    ? session.snapshotEvents()
    : session?.events;
  if (!Array.isArray(events)) {
    throw new Error('Unable to read session events.');
  }
  return events;
}

export function sessionEventCount(session) {
  return typeof session?.snapshotEvents === 'function' &&
    Number.isSafeInteger(session.seq)
    ? session.seq
    : sessionEvents(session).length;
}

export function sessionRecord(session) {
  const events = sessionEvents(session);
  const header = session.header ?? session.session;
  const inheritedEventCount = session.inheritedEventCount
    ?? header?.seedLength
    ?? 0;

  return {
    id: header.id,
    header,
    events,
    inheritedEventCount,
  };
}

export function branchSeedOptions(source, inheritedEventCount) {
  return typeof source.header?.isSeeded === 'boolean'
    ? { inheritedEventCount, meta: { isSeeded: true } }
    : { meta: { seedLength: inheritedEventCount } };
}

/** The raw durable log excludes the interrupted-turn closers added by cold observations. */
export async function readPersistedSessionRecord(ctx, sessionId) {
  const handle = await ctx.sessionPersistence.open(sessionId, 'read');
  try {
    const { events } = await handle.read();
    return sessionRecord({ header: handle.header, inheritedEventCount: handle.inheritedEventCount, events });
  } finally {
    await handle.close();
  }
}

export async function readSessionRecord(ctx, sessionId) {
  const live = ctx.sessions.get(sessionId);
  if (live) return sessionRecord(live);

  if (typeof ctx.sessionQuery.observeSession === 'function') {
    const observation = await ctx.sessionQuery.observeSession(sessionId, {
      projectionMode: 'none',
    });

    try {
      return sessionRecord(observation);
    } finally {
      observation?.[Symbol.dispose]?.();
    }
  }

  return sessionRecord(await ctx.sessionQuery.readSession(sessionId));
}
