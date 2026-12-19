import { Router } from 'express';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  clearChatMessagesForUser,
  createSavedRun,
  deleteSavedRunForUser,
  getOrCreateUser,
  insertChatMessage,
  insertGameScore,
  insertSearchItem,
  listChatMessagesForUid,
  listSavedRunsForUid,
  listSearchItemsForUid,
  listTopGameScores,
} from '../src/db/queries.ts';

export const dbRouter = Router();

dbRouter.use(requireAuth);

async function syncUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const displayName = typeof req.user!.name === 'string' ? req.user!.name : null;
  return getOrCreateUser(uid, email, displayName);
}

dbRouter.get('/runs', async (req: AuthRequest, res) => {
  try {
    const user = await syncUser(req);
    const runs = await listSavedRunsForUid(user.uid);
    res.json({ runs });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load saved runs.' });
  }
});

dbRouter.post('/runs', async (req: AuthRequest, res) => {
  try {
    const body = req.body as { kind?: unknown; title?: unknown; summary?: unknown; payloadJson?: unknown };
    const kind = typeof body.kind === 'string' ? body.kind.trim().slice(0, 40) : '';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 600) : '';
    const payloadJson = typeof body.payloadJson === 'string' ? body.payloadJson.slice(0, 20000) : '{}';
    if (!kind || !title || !summary) {
      res.status(400).json({ error: 'kind, title, and summary are required.' });
      return;
    }
    const user = await syncUser(req);
    const run = await createSavedRun(user.id, { kind, title, summary, payloadJson });
    res.status(201).json({ run });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save run.' });
  }
});

dbRouter.delete('/runs/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params.id), 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid run ID.' });
      return;
    }
    const user = await syncUser(req);
    const deleted = await deleteSavedRunForUser(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Run not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete run.' });
  }
});

dbRouter.get('/chat', async (req: AuthRequest, res) => {
  try {
    const user = await syncUser(req);
    const messages = await listChatMessagesForUid(user.uid);
    res.json({ messages });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load chat history.' });
  }
});

dbRouter.post('/chat', async (req: AuthRequest, res) => {
  try {
    const body = req.body as {
      role?: unknown;
      model?: unknown;
      mode?: unknown;
      text?: unknown;
      sourcesJson?: unknown;
    };
    const role = body.role === 'assistant' ? 'assistant' : 'user';
    const model = typeof body.model === 'string' ? body.model.slice(0, 60) : 'gemini-helium';
    const mode = typeof body.mode === 'string' ? body.mode.slice(0, 30) : 'standard';
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 12000) : '';
    const sourcesJson = typeof body.sourcesJson === 'string' ? body.sourcesJson.slice(0, 12000) : null;
    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    const user = await syncUser(req);
    const message = await insertChatMessage(user.id, { role, model, mode, text, sourcesJson });
    res.status(201).json({ message });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save chat message.' });
  }
});

dbRouter.delete('/chat', async (req: AuthRequest, res) => {
  try {
    const user = await syncUser(req);
    await clearChatMessagesForUser(user.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to clear chat history.' });
  }
});

dbRouter.get('/scores', async (_req: AuthRequest, res) => {
  try {
    const rows = await listTopGameScores(15);
    const scores = rows.map((r) => ({
      id: r.id,
      score: r.score,
      level: r.level,
      maxStabilitySec: r.maxStabilitySec,
      player: r.displayName?.trim() || r.email.split('@')[0] || 'Researcher',
      createdAt: r.createdAt,
    }));
    res.json({ scores });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load scores.' });
  }
});

dbRouter.post('/scores', async (req: AuthRequest, res) => {
  try {
    const body = req.body as { score?: unknown; level?: unknown; maxStabilitySec?: unknown };
    const score = typeof body.score === 'number' && Number.isFinite(body.score) ? Math.max(0, Math.round(body.score)) : -1;
    const level = typeof body.level === 'number' && Number.isFinite(body.level) ? Math.max(1, Math.round(body.level)) : 1;
    const maxStabilitySec =
      typeof body.maxStabilitySec === 'number' && Number.isFinite(body.maxStabilitySec)
        ? Math.max(0, Math.round(body.maxStabilitySec))
        : 0;
    if (score < 0 || score > 1_000_000) {
      res.status(400).json({ error: 'Valid score is required.' });
      return;
    }
    const user = await syncUser(req);
    const saved = await insertGameScore(user.id, { score, level, maxStabilitySec });
    res.status(201).json({ score: saved });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save score.' });
  }
});

dbRouter.get('/search-items', async (req: AuthRequest, res) => {
  try {
    const user = await syncUser(req);
    const items = await listSearchItemsForUid(user.uid);
    res.json({ items });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load search notes.' });
  }
});

dbRouter.post('/search-items', async (req: AuthRequest, res) => {
  try {
    const body = req.body as { title?: unknown; body?: unknown; category?: unknown };
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const text = typeof body.body === 'string' ? body.body.trim().slice(0, 4000) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 40) : 'Note';
    if (!title || !text) {
      res.status(400).json({ error: 'title and body are required.' });
      return;
    }
    const user = await syncUser(req);
    const item = await insertSearchItem(user.id, { title, body: text, category });
    res.status(201).json({ item });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save search note.' });
  }
});
