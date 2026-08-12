// Canonical shape for a CRM user. The HTTP API at /api/crm/users runs this
// schema before calling the CRM, and the worker pre-validates rows with the
// same schema before passing them to the in-process CRM client. One schema for
// both paths means the docs, the API, and the worker can't disagree about what
// counts as a valid payload.

import { z } from 'zod';

export const CrmUserSchema = z.object({
  external_id: z.string().min(1).max(128),
  email: z.string().email(),
  first_name: z.string().min(1).max(128),
  last_name: z.string().min(1).max(128),
});
