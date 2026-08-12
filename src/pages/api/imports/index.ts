import type { NextApiRequest, NextApiResponse } from 'next';
import { nanoid } from 'nanoid';
import fs from 'node:fs';
import path from 'node:path';
import { db, listJobs } from '@/lib/db';
import { getQueue } from '@/lib/queue';

export const config = {
  api: { bodyParser: false },
};

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

interface MultipartStreamResult {
  filename: string;
  size: number;
  filePath: string;
}

/**
 * Minimal multipart parser. Streams the request body, finds the single `file` part,
 * and writes it to disk under data/uploads/. We intentionally do NOT depend on
 * formidable / busboy to keep the dependency list tight.
 *
 * Assumptions:
 *  - Single file part named `file`.
 *  - The request Content-Type is `multipart/form-data; boundary=...`.
 */
async function streamSingleFileUpload(req: NextApiRequest): Promise<MultipartStreamResult> {
  const ctype = String(req.headers['content-type'] || '');
  if (!ctype.toLowerCase().startsWith('multipart/form-data')) {
    throw new HttpError(400, 'Expected multipart/form-data');
  }
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ctype);
  if (!m) throw new HttpError(400, 'Missing multipart boundary');
  const boundary = `--${m[1] || m[2]}`;
  const bufferBoundary = Buffer.from(boundary);
  const eol = Buffer.from('\r\n');
  const eoh = Buffer.from('\r\n\r\n');

  const chunks: Buffer[] = [];
  let total = 0;
  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      total += chunk.length;
    });
    req.on('end', () => resolve());
    req.on('error', reject);
  });
  const body = Buffer.concat(chunks, total);

  // Find the first part that has Content-Disposition: form-data; name="file"
  // We don't fully RFC-2046 parse; we just locate the headers, then stream the bytes
  // between the header end and the next boundary.
  const headerEnd = body.indexOf(eoh);
  if (headerEnd === -1) throw new HttpError(400, 'Malformed multipart body');

  const headerText = body.subarray(0, headerEnd).toString('utf8');
  const cdMatch = /Content-Disposition:\s*form-data;\s*name="file"(?:;\s*filename="([^"]*)")?/i.exec(headerText);
  if (!cdMatch) throw new HttpError(400, 'No "file" part found in multipart body');
  const originalName = cdMatch[1] || 'upload.csv';

  // Find the closing boundary after the file content starts.
  const startOfContent = headerEnd + eoh.length;
  const close = body.indexOf(bufferBoundary, startOfContent);
  if (close === -1) throw new HttpError(400, 'Unterminated multipart body');
  // Trim trailing \r\n before the boundary delimiter.
  let endOfContent = close;
  if (endOfContent >= 2 && body[endOfContent - 1] === 0x0a && body[endOfContent - 2] === 0x0d) {
    endOfContent -= 2;
  }
  const fileBuf = body.subarray(startOfContent, endOfContent);
  if (fileBuf.length === 0) {
    throw new HttpError(400, 'Uploaded file is empty');
  }

  ensureUploadDir();
  const safeName = originalName.replace(/[^\w.\-]+/g, '_');
  const jobId = nanoid(12);
  const filePath = path.join(UPLOAD_DIR, `${jobId}-${safeName}`);
  await fs.promises.writeFile(filePath, fileBuf);

  return { filename: originalName, size: fileBuf.length, filePath };
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    // Optional ?all=1 to explicitly request the full list (the bell popup
    // uses this); without it we still return the latest 50, which is the
    // same shape.
    const jobs = listJobs(50);
    return res.status(200).json({ jobs });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let upload: MultipartStreamResult;
  try {
    upload = await streamSingleFileUpload(req);
  } catch (e) {
    if (e instanceof HttpError) {
      return res.status(e.status).json({ error: e.message });
    }
    return res.status(500).json({ error: 'Upload failed' });
  }

  const jobId = path.basename(upload.filePath).split('-')[0];

  db.prepare(
    `INSERT INTO import_jobs (id, filename, status, total_rows)
     VALUES (?, ?, 'queued', 0)`,
  ).run(jobId, upload.filename);

  try {
    await getQueue().add(
      'import-csv',
      { jobId, filePath: upload.filePath, filename: upload.filename },
      { jobId },
    );
  } catch (e) {
    db.prepare(`UPDATE import_jobs SET status = 'failed', error_message = ? WHERE id = ?`).run(
      `Failed to enqueue: ${(e as Error).message}`,
      jobId,
    );
    return res.status(500).json({ error: 'Failed to enqueue import job' });
  }

  return res.status(200).json({ jobId, filename: upload.filename });
}
