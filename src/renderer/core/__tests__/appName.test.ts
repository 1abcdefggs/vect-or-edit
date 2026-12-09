import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { APP_NAME } from '../appName';

describe('APP_NAME', () => {
  it('equals the product name in package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'));
    expect(APP_NAME).toBe(pkg.build.productName);
  });
});
