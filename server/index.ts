import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Pool } from 'pg';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
const writeLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 35, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Demasiados intentos. Esperá unos minutos y volvé a probar.' } });
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined }) : null;
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const createSchema = z.object({ title: z.string().trim().min(2).max(70), openingDate: z.string().date().nullable().optional() });
const giftSchema = z.object({ sender: z.string().trim().min(1).max(60), message: z.string().trim().min(1).max(5000), anonymous: z.boolean().default(false), style: z.enum(['midnight','emerald','gold','rose']).default('emerald') });

async function init() {
 if (!pool) { if (process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required in production; refusing volatile storage.'); return; }
 await pool.query(`CREATE TABLE IF NOT EXISTS moments (id TEXT PRIMARY KEY, title TEXT NOT NULL, opening_date DATE, owner_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE, sender TEXT NOT NULL, message TEXT NOT NULL, anonymous BOOLEAN NOT NULL DEFAULT false, style TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
}
const memoryMoments = new Map<string, any>();
const memoryGifts = new Map<string, any[]>();
app.get('/api/health', (_req,res) => res.json({ ok:true, database: pool ? 'postgres' : 'not-configured' }));

app.post('/api/moments', writeLimit, async (req,res) => {
 const parsed = createSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({error:'Revisá el nombre y la fecha.'});
 const id = randomBytes(8).toString('hex'); const ownerKey = token(); const m = { id, title:parsed.data.title, openingDate:parsed.data.openingDate || null };
 if (pool) await pool.query('INSERT INTO moments(id,title,opening_date,owner_hash) VALUES($1,$2,$3,$4)',[id,m.title,m.openingDate,hash(ownerKey)]);
 else { memoryMoments.set(id,{...m,ownerHash:hash(ownerKey)}); memoryGifts.set(id,[]); }
 res.status(201).json({moment:m,ownerKey,shareUrl:`/m/${id}`});
});
app.get('/api/moments/:id', async (req,res) => {
 const m = pool ? (await pool.query('SELECT id,title,opening_date AS "openingDate",created_at AS "createdAt" FROM moments WHERE id=$1',[(req.params.id as string)])).rows[0] : memoryMoments.get((req.params.id as string));
 if (!m) return res.status(404).json({error:'Este momento no existe.'});
 res.json({moment:m, giftCount: pool ? Number((await pool.query('SELECT count(*) FROM gifts WHERE moment_id=$1',[(req.params.id as string)])).rows[0].count) : (memoryGifts.get((req.params.id as string))||[]).length});
});
app.post('/api/moments/:id/gifts', writeLimit, async (req,res) => {
 const parsed = giftSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({error:'Completá tu nombre y tu dedicatoria.'});
 const momentRow = pool ? (await pool.query('SELECT id, opening_date AS "openingDate" FROM moments WHERE id=$1',[(req.params.id as string)])).rows[0] : memoryMoments.get((req.params.id as string));
 const exists = Boolean(momentRow);
 if (!exists) return res.status(404).json({error:'Este momento no existe.'});
 if (momentRow.openingDate && new Date(String(momentRow.openingDate).slice(0,10)+'T00:00:00Z') <= new Date(new Date().toISOString().slice(0,10)+'T00:00:00Z')) return res.status(403).json({error:'Este momento ya llegó a su fecha de apertura y no acepta más regalos.'});
 const g = {id:randomBytes(8).toString('hex'), momentId:(req.params.id as string), ...parsed.data, sender:parsed.data.anonymous?'Alguien especial':parsed.data.sender, createdAt:new Date().toISOString()};
 if (pool) await pool.query('INSERT INTO gifts(id,moment_id,sender,message,anonymous,style) VALUES($1,$2,$3,$4,$5,$6)',[g.id,g.momentId,g.sender,g.message,g.anonymous,g.style]);
 else memoryGifts.get((req.params.id as string))!.push(g);
 res.status(201).json({ok:true});
});
app.post('/api/moments/:id/owner', writeLimit, async (req,res) => {
 const key = z.string().min(20).safeParse(req.body?.ownerKey); if (!key.success) return res.status(401).json({error:'Código privado inválido.'});
 const stored = pool ? (await pool.query('SELECT owner_hash FROM moments WHERE id=$1',[(req.params.id as string)])).rows[0]?.owner_hash : memoryMoments.get((req.params.id as string))?.ownerHash;
 if (!stored || !timingSafeEqual(Buffer.from(stored),Buffer.from(hash(key.data)))) return res.status(401).json({error:'Código privado inválido.'});
 const openingDate = pool ? (await pool.query('SELECT opening_date FROM moments WHERE id=$1',[(req.params.id as string)])).rows[0]?.opening_date : memoryMoments.get((req.params.id as string))?.openingDate;
 const today = new Date().toISOString().slice(0,10);
 const locked = Boolean(openingDate && String(openingDate).slice(0,10) > today);
 const gifts = locked ? [] : pool ? (await pool.query('SELECT id,sender,message,anonymous,style,created_at AS "createdAt" FROM gifts WHERE moment_id=$1 ORDER BY created_at',[(req.params.id as string)])).rows : memoryGifts.get((req.params.id as string)) || [];
 res.json({gifts,locked,openingDate});
});
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(__dirname,'../dist');
app.use(express.static(dist));
app.use((_req,res) => res.sendFile(path.join(dist,'index.html')));
const port = Number(process.env.PORT || 10000);
init().then(() => app.listen(port,'0.0.0.0',()=>console.log(`FerMoment listening on ${port}`))).catch(err=>{console.error(err);process.exit(1)});
