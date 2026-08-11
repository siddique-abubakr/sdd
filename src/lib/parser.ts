import { parse } from 'csv-parse';
import fs from 'node:fs';

export interface ParsedCsvRow {
  rowNumber: number;
  email: string;
  first_name: string;
  last_name: string;
  external_id: string;
}

const REQUIRED_COLUMNS = ['email', 'first_name', 'last_name', 'external_id'] as const;

/**
 * Stream-parse a CSV file from disk.
 * Yields one ParsedCsvRow at a time. The header row is validated up front; if any
 * required column is missing the function throws synchronously.
 */
export async function* streamCsvRows(filePath: string): AsyncGenerator<ParsedCsvRow> {
  const parser = fs.createReadStream(filePath).pipe(
    parse({
      columns: (header) => {
        if (!Array.isArray(header)) {
          throw new Error('CSV is missing a header row');
        }
        const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
        if (missing.length > 0) {
          throw new Error(`CSV is missing required column(s): ${missing.join(', ')}`);
        }
        return header as string[];
      },
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    }),
  );

  let rowNumber = 0;
  for await (const record of parser as AsyncIterable<Record<string, string>>) {
    rowNumber += 1;
    yield {
      rowNumber,
      email: record.email ?? '',
      first_name: record.first_name ?? '',
      last_name: record.last_name ?? '',
      external_id: record.external_id ?? '',
    };
  }
}
