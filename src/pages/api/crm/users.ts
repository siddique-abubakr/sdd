import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import { getDefaultCrmClient, CRM_TRANSIENT_ERROR } from '@/lib/crm';

const CrmUserSchema = z.object({
  external_id: z.string().min(1).max(128),
  email: z.string().email(),
  first_name: z.string().min(1).max(128),
  last_name: z.string().min(1).max(128),
});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const parsed = CrmUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid payload', issues: parsed.error.issues });
  }

  try {
    const client = getDefaultCrmClient();
    const result = await client.upsertUser(parsed.data);
    return res.status(200).json(result);
  } catch (e) {
    const err = e as Error & { code?: string };
    if (err.code === CRM_TRANSIENT_ERROR) {
      return res.status(503).json({ error: 'Mock CRM transient error' });
    }
    return res.status(500).json({ error: err.message || 'Mock CRM error' });
  }
}
