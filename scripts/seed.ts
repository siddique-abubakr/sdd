// Generates a sample CSV with header `email,first_name,last_name,external_id`
// at data/sample-users.csv. Run via `npm run seed`.

import fs from 'node:fs';
import path from 'node:path';

const ROW_COUNT = Number(process.env.SEED_ROWS || 10_000);
const OUT_PATH = path.join(process.cwd(), 'data', 'sample-users.csv');

function makeRow(i: number): string {
  const id = String(i).padStart(6, '0');
  const first = pick(FIRST_NAMES, i);
  const last = pick(LAST_NAMES, i + 7);
  return `user${id}@example.test,${first},${last},ext-${id}`;
}

function pick<T>(arr: readonly T[], seed: number): T {
  return arr[seed % arr.length]!;
}

const FIRST_NAMES = [
  'Avery', 'Jordan', 'Riley', 'Casey', 'Quinn', 'Sasha', 'Noor', 'Mira',
  'Theo', 'Ines', 'Hana', 'Felix', 'Anya', 'Cyrus', 'Lila', 'Oren',
];
const LAST_NAMES = [
  'Okafor', 'Tanaka', 'Singh', 'Mendez', 'Park', 'Petrov', 'Sato', 'Rao',
  'Costa', 'Larsen', 'Bauer', 'Diaz', 'Khan', 'Mori', 'Vega', 'Nyx',
];

function main() {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const stream = fs.createWriteStream(OUT_PATH, { encoding: 'utf8' });
  stream.write('email,first_name,last_name,external_id\n');
  for (let i = 1; i <= ROW_COUNT; i += 1) {
    stream.write(makeRow(i) + '\n');
  }
  stream.end();
  stream.on('finish', () => {
    // eslint-disable-next-line no-console
    console.log(`seed: wrote ${ROW_COUNT} rows to ${OUT_PATH}`);
  });
}

main();
