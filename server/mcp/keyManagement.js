import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { resolveFirebaseActor } from './auth.js';
import { grantableScopes, issuePat, listUserKeys, revokeUserKey } from './pat.js';

const createInput = z.object({ label: z.string().trim().min(1).max(80), access: z.enum(['read', 'write']).default('read'), allowDelete: z.boolean().default(false), days: z.number().int().min(1).max(90).default(90) }).strict().refine(value => !value.allowDelete || value.access === 'write', { path: ['allowDelete'], message: 'Delete requires write access' });
const keyIdInput = z.string().regex(/^[a-f0-9]{16}$/);
const errors = { FORBIDDEN: 403, EMAIL_VERIFICATION_REQUIRED: 403, RECENT_LOGIN_REQUIRED: 401, MAX_ACTIVE_KEYS: 409, INVALID_KEY_OPTIONS: 400, KEY_NOT_FOUND: 404 };

export function createKeyManagementRouter({ config, db, firebaseAuth }) {
  const router = express.Router();
  router.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
  router.use(async (req, res, next) => {
    if (config.mode === 'oauth') return res.status(404).json({ error: 'PAT_DISABLED' });
    if (Object.keys(req.query).length) return res.status(400).json({ error: 'INVALID_INPUT' });
    const match = /^Bearer ([^\s]{1,16384})$/.exec(req.get('Authorization') || '');
    if (!match) return res.status(401).json({ error: 'LOGIN_REQUIRED' });
    try {
      // This endpoint accepts only Firebase ID tokens, never PATs/OAuth access tokens.
      const decoded = await firebaseAuth.verifyIdToken(match[1], true);
      if (!decoded.email_verified) return res.status(403).json({ error: 'EMAIL_VERIFICATION_REQUIRED' });
      req.keyActor = await resolveFirebaseActor(db, firebaseAuth, decoded.uid, []);
      req.keyScopes = grantableScopes(req.keyActor.role);
      if (req.method !== 'GET') {
        const age = Date.now() / 1000 - decoded.auth_time;
        if (!Number.isFinite(age) || age < -5 || age > 300) return res.status(401).json({ error: 'RECENT_LOGIN_REQUIRED' });
      }
      next();
    } catch (error) { res.status(error.message === 'FORBIDDEN' ? 403 : 401).json({ error: error.message === 'FORBIDDEN' ? 'FORBIDDEN' : 'LOGIN_REQUIRED' }); }
  });
  router.use(express.json({ limit: '2kb', strict: true }));
  const handle = fn => async (req, res) => {
    try { await fn(req, res); }
    catch (error) { res.status(error instanceof z.ZodError ? 400 : errors[error.message] || 500).json({ error: error instanceof z.ZodError ? 'INVALID_INPUT' : errors[error.message] ? error.message : 'OPERATION_FAILED' }); }
  };
  router.get('/', handle(async (req, res) => {
    res.json({ keys: await listUserKeys(db, req.keyActor.uid, req.keyScopes), maxActiveKeys: 3, availableScopes: req.keyScopes, unitId: req.keyActor.unitId });
  }));
  router.post('/', handle(async (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'INVALID_INPUT' });
    const input = createInput.parse(req.body);
    const scopes = ['ata:read', ...(input.access === 'write' ? ['ata:write'] : []), ...(input.allowDelete ? ['ata:delete'] : [])];
    if (scopes.some(scope => !req.keyScopes.includes(scope))) throw new Error('FORBIDDEN');
    const key = await issuePat(config, db, firebaseAuth, { uid: req.keyActor.uid, label: input.label, scopes, days: input.days });
    res.status(201).json(key);
  }));
  router.delete('/:keyId', handle(async (req, res) => {
    await revokeUserKey(db, req.keyActor.uid, keyIdInput.parse(req.params.keyId));
    res.sendStatus(204);
  }));
  router.use((_req, res) => res.status(405).json({ error: 'METHOD_NOT_ALLOWED' }));
  return router;
}
