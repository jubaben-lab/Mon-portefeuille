import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AuthContext,
  checkStorageStatus,
  createCategory,
  createPaymentMethod,
  createRecurringRule,
  createTransaction,
  deleteCategory,
  deletePaymentMethod,
  deleteRecurringRule,
  deleteTransaction,
  getBootstrap,
  getCurrentMonthKey,
  getEnvDiagnostics,
  importCategories,
  importPaymentMethods,
  importTransactions,
  markAlertsRead,
  refreshSupabaseSession,
  seedDefaultCategoriesInSupabase,
  seedDefaultPaymentMethods,
  signInUser,
  signUpUser,
  syncRecurringMonth,
  updateCategory,
  updatePaymentMethod,
  updateRecurringRule,
  updateTransaction,
  upsertMonthlyBudget,
  verifyAuthHeader,
} from './server/store.ts';
import { SUPABASE_SCHEMA_SQL } from './server/schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthedRequest extends Request {
  auth?: AuthContext;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const auth = await verifyAuthHeader(req.headers.authorization);
    if (!auth) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    req.auth = auth;
    next();
  } catch (err) {
    res.status(401).json({ error: (err as Error).message });
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const { status } = await checkStorageStatus();
      res.json({ ok: true, storageStatus: status, env: getEnvDiagnostics() });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message, env: getEnvDiagnostics() });
    }
  });

  // Auth routes
  app.get('/api/auth/session', async (req, res) => {
    try {
      const auth = await verifyAuthHeader(req.headers.authorization);
      const { status } = await checkStorageStatus(auth?.accessToken);
      res.json({
        user: auth?.user || null,
        storageStatus: status,
        sqlSchema: SUPABASE_SCHEMA_SQL,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/signin', async (req, res) => {
    try {
      const result = await signInUser(req.body);
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/signup', async (req, res) => {
    try {
      const result = await signUpUser(req.body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/refresh', async (req, res) => {
    try {
      const refreshToken = String(req.body?.refresh_token || '');
      const result = await refreshSupabaseSession(refreshToken);
      if (!result) {
        res.status(401).json({ error: 'Session expirée.' });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/signout', (_req, res) => {
    res.json({ ok: true });
  });

  // Protected data routes
  app.get('/api/bootstrap', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : getCurrentMonthKey();
      const payload = await getBootstrap(req.auth!, month);
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/categories', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const category = await createCategory(req.auth!, req.body);
      res.status(201).json({ category });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/categories/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const category = await updateCategory(req.auth!, String(req.params.id), req.body);
      res.json({ category });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/categories/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      await deleteCategory(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/categories/seed', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const monthKey =
        typeof req.body?.month_key === 'string' ? req.body.month_key : getCurrentMonthKey();
      const count = await seedDefaultCategoriesInSupabase(req.auth!, monthKey);
      res.json({ ok: true, count });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/budgets', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await upsertMonthlyBudget(req.auth!, req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/transactions', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await createTransaction(req.auth!, req.body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/transactions/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await updateTransaction(req.auth!, String(req.params.id), req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/transactions/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      await deleteTransaction(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/recurring', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await createRecurringRule(req.auth!, req.body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/recurring/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const rule = await updateRecurringRule(req.auth!, String(req.params.id), req.body);
      res.json({ rule });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/recurring/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      await deleteRecurringRule(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/recurring/sync', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const monthKey =
        typeof req.body?.month_key === 'string' ? req.body.month_key : getCurrentMonthKey();
      const result = await syncRecurringMonth(req.auth!, monthKey);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/alerts/read', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      await markAlertsRead(req.auth!, ids);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/import/categories', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const monthKey = typeof req.body?.month_key === 'string' ? req.body.month_key : undefined;
      const result = await importCategories(req.auth!, items, monthKey);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/import/transactions', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const result = await importTransactions(req.auth!, items);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/payment-methods', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const paymentMethod = await createPaymentMethod(req.auth!, req.body);
      res.status(201).json({ paymentMethod });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/payment-methods/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const paymentMethod = await updatePaymentMethod(req.auth!, String(req.params.id), req.body);
      res.json({ paymentMethod });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/payment-methods/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      await deletePaymentMethod(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/payment-methods/seed', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const count = await seedDefaultPaymentMethods(req.auth!);
      res.json({ ok: true, count });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/import/payment-methods', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const result = await importPaymentMethods(req.auth!, items);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const e = err as { status?: number; type?: string; message?: string };
    if (e.type === 'entity.too.large' || e.status === 413) {
      res.status(413).json({
        error: 'Le fichier importé est trop volumineux pour être envoyé en une seule fois.',
      });
      return;
    }
    if (e instanceof SyntaxError || e.status === 400) {
      res.status(400).json({ error: e.message || 'Requête JSON invalide.' });
      return;
    }
    res.status(e.status || 500).json({ error: e.message || 'Erreur interne du serveur.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReady = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
      })
      .catch((err) => {
        console.error('Vite middleware initialization failed:', err);
      });

    app.use(async (req, res, next) => {
      await viteReady;
      if (viteMiddleware) {
        viteMiddleware(req, res, next);
        return;
      }
      next();
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mon portefeuille server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
