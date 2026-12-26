import type { Request, Response } from 'express';
import { createVercelApp } from '../server.ts';

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    const app = await createVercelApp();
    app(req, res);
  } catch (err) {
    console.error('Vercel API handler error:', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Backend failed to initialize on Vercel. Verify Supabase/Turso environment variables.',
      });
    }
  }
}
