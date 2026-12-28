import { describe, expect, it } from 'vitest';
import { generateRoomCode } from './protocol';

describe('Phase 2G Online Multiplayer protocol', () => {
  it('generates clean 6-character alphanumeric room codes without ambiguous chars', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const set = new Set(Array.from({ length: 20 }, () => generateRoomCode()));
    expect(set.size).toBeGreaterThan(15);
  });
});
