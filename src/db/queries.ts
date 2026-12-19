import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { chatMessages, gameScores, savedRuns, searchItems, users } from './schema.ts';

function sanitizeDbError(context: string, error: unknown): never {
  console.error(`Database ${context} failed:`, error);
  throw new Error('Database request failed. Please try again later.', { cause: error });
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const [user] = await db
      .insert(users)
      .values({ uid, email, displayName: displayName ?? null })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: displayName ?? null },
      })
      .returning();
    return user;
  } catch (error) {
    sanitizeDbError('user upsert', error);
  }
}

export async function listSavedRunsForUid(uid: string, limit = 40) {
  try {
    return await db
      .select({
        id: savedRuns.id,
        kind: savedRuns.kind,
        title: savedRuns.title,
        summary: savedRuns.summary,
        payloadJson: savedRuns.payloadJson,
        createdAt: savedRuns.createdAt,
      })
      .from(savedRuns)
      .innerJoin(users, eq(savedRuns.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(savedRuns.createdAt))
      .limit(limit);
  } catch (error) {
    sanitizeDbError('list saved runs', error);
  }
}

export async function createSavedRun(
  userId: number,
  input: { kind: string; title: string; summary: string; payloadJson: string },
) {
  try {
    const [row] = await db
      .insert(savedRuns)
      .values({ userId, ...input })
      .returning();
    return row;
  } catch (error) {
    sanitizeDbError('create saved run', error);
  }
}

export async function deleteSavedRunForUser(userId: number, runId: number) {
  try {
    const [deleted] = await db
      .delete(savedRuns)
      .where(and(eq(savedRuns.id, runId), eq(savedRuns.userId, userId)))
      .returning({ id: savedRuns.id });
    return deleted ?? null;
  } catch (error) {
    sanitizeDbError('delete saved run', error);
  }
}

export async function listChatMessagesForUid(uid: string, limit = 60) {
  try {
    const rows = await db
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        model: chatMessages.model,
        mode: chatMessages.mode,
        text: chatMessages.text,
        sourcesJson: chatMessages.sourcesJson,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(chatMessages.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(chatMessages.createdAt))
      .limit(limit);
    return rows.reverse();
  } catch (error) {
    sanitizeDbError('list chat messages', error);
  }
}

export async function insertChatMessage(
  userId: number,
  input: { role: string; model: string; mode: string; text: string; sourcesJson?: string | null },
) {
  try {
    const [row] = await db
      .insert(chatMessages)
      .values({
        userId,
        role: input.role,
        model: input.model,
        mode: input.mode,
        text: input.text,
        sourcesJson: input.sourcesJson ?? null,
      })
      .returning();
    return row;
  } catch (error) {
    sanitizeDbError('insert chat message', error);
  }
}

export async function clearChatMessagesForUser(userId: number) {
  try {
    await db.delete(chatMessages).where(eq(chatMessages.userId, userId));
  } catch (error) {
    sanitizeDbError('clear chat messages', error);
  }
}

export async function listTopGameScores(limit = 15) {
  try {
    return await db
      .select({
        id: gameScores.id,
        score: gameScores.score,
        level: gameScores.level,
        maxStabilitySec: gameScores.maxStabilitySec,
        displayName: users.displayName,
        email: users.email,
        createdAt: gameScores.createdAt,
      })
      .from(gameScores)
      .innerJoin(users, eq(gameScores.userId, users.id))
      .orderBy(desc(gameScores.score))
      .limit(limit);
  } catch (error) {
    sanitizeDbError('list top game scores', error);
  }
}

export async function insertGameScore(
  userId: number,
  input: { score: number; level: number; maxStabilitySec: number },
) {
  try {
    const [row] = await db
      .insert(gameScores)
      .values({ userId, ...input })
      .returning();
    return row;
  } catch (error) {
    sanitizeDbError('insert game score', error);
  }
}

export async function listSearchItemsForUid(uid: string) {
  try {
    return await db
      .select({
        id: searchItems.id,
        title: searchItems.title,
        body: searchItems.body,
        category: searchItems.category,
        createdAt: searchItems.createdAt,
      })
      .from(searchItems)
      .innerJoin(users, eq(searchItems.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(searchItems.createdAt))
      .limit(50);
  } catch (error) {
    sanitizeDbError('list search items', error);
  }
}

export async function insertSearchItem(
  userId: number,
  input: { title: string; body: string; category: string },
) {
  try {
    const [row] = await db
      .insert(searchItems)
      .values({ userId, ...input })
      .returning();
    return row;
  } catch (error) {
    sanitizeDbError('insert search item', error);
  }
}
