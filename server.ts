import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AuthContext,
  changeUserPassword,
  checkStorageStatus,
  confirmPasswordReset,
  createCategory,
  createPaymentMethod,
  createRecurringRule,
  createTransaction,
  deleteCategory,
  deletePaymentMethod,
  deleteRecurringRule,
  deleteTransaction,
  deleteUserAccount,
  getBootstrap,
  getComparativeReport,
  getCurrentMonthKey,
  getEnvDiagnostics,
  getReportJournal,
  importCategories,
  importPaymentMethods,
  importTransactions,
  markAlertsRead,
  readLocalAvatarFile,
  refreshSupabaseSession,
  requestPasswordReset,
  seedDefaultCategoriesInSupabase,
  seedDefaultPaymentMethods,
  signInUser,
  signUpUser,
  syncRecurringMonth,
  updateCategory,
  updatePaymentMethod,
  updateRecurringRule,
  updateTransaction,
  updateUserProfile,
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

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port' && args[i + 1]) {
      const p = Number(args[i + 1]);
      if (Number.isFinite(p) && p > 0) return p;
    } else if (args[i].startsWith('--port=')) {
      const p = Number(args[i].slice('--port='.length));
      if (Number.isFinite(p) && p > 0) return p;
    }
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (
    process.env.NODE_ENV !== 'production' &&
    Number.isFinite(envPort) &&
    Number.isFinite(nginxPort) &&
    envPort === nginxPort
  ) {
    return Number(process.env.DEFAULT_APP_PORT || 3000);
  }
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

async function startServer() {
  const app = express();
  const PORT = resolveServerPort();

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', (req, res, next) => {
    if (!req.path.startsWith('/account/avatar/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    next();
  });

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

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const result = await requestPasswordReset(req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/confirm-password-reset', async (req, res) => {
    try {
      const result = await confirmPasswordReset(req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/account/avatar/:userId', (req, res) => {
    const file = readLocalAvatarFile(String(req.params.userId || ''));
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(file.buffer);
  });

  app.put('/api/account/profile', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await updateUserProfile(req.auth!, req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/account/change-password', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await changeUserPassword(req.auth!, req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await deleteUserAccount(req.auth!, req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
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

  app.get('/api/reports/comparative', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const startMonth = typeof req.query.startMonth === 'string' ? req.query.startMonth : undefined;
      const endMonth = typeof req.query.endMonth === 'string' ? req.query.endMonth : undefined;
      const payload = await getComparativeReport(req.auth!, startMonth, endMonth);
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/reports/journal', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const startMonth = typeof req.query.startMonth === 'string' ? req.query.startMonth : undefined;
      const endMonth = typeof req.query.endMonth === 'string' ? req.query.endMonth : undefined;
      const payload = await getReportJournal(req.auth!, startMonth, endMonth);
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

  let closeVite: (() => Promise<void>) | null = null;
  let viteMiddleware: express.RequestHandler | null = null;
  let viteInitError: unknown = null;
  let viteReadyPromise: Promise<void> | null = null;

  const ensureViteReady = (): Promise<void> => {
    if (viteReadyPromise) return viteReadyPromise;
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: hmrDisabled ? false : undefined,
            ws: hmrDisabled ? false : undefined,
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
        closeVite = () => vite.close();
      })
      .catch((err) => {
        viteInitError = err;
        console.error('Vite middleware initialization failed:', err);
      });
    return viteReadyPromise;
  };

  if (process.env.NODE_ENV !== 'production') {
    app.use(async (req, res, next) => {
      await ensureViteReady();
      if (viteInitError) {
        res.status(500).send('Vite middleware initialization failed.');
        return;
      }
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

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mon portefeuille server running on http://0.0.0.0:${PORT}`);
    if (process.env.NODE_ENV !== 'production') {
      setImmediate(() => {
        void ensureViteReady();
      });
    }
  });

  server.on('error', (err) => {
    console.error(`Server failed to listen on port ${PORT}:`, err);
    process.exit(1);
  });

  const shutdown = () => {
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 500);
    forceTimer.unref();

    server.close(async () => {
      if (closeVite) {
        await closeVite().catch(() => {});
      }
      clearTimeout(forceTimer);
      process.exit(0);
    });
    server.closeAllConnections?.();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
