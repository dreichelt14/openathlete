import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { exerciseName, isDefaultName } from './exercise-name';

const catalog = (locale: string) =>
  (
    JSON.parse(
      readFileSync(
        resolve(__dirname, `../../../public/exercises/catalog.${locale}.json`),
        'utf8',
      ),
    ) as { exercises: { id: string; name: string }[] }
  ).exercises;

describe('exerciseName', () => {
  const ref = 'c:barbell-full-squat';
  const german = 'Tiefe Langhantel-Kniebeuge';

  it('translates the English name the MCP stores by default', () => {
    expect(exerciseName(ref, 'Barbell full squat', german)).toBe(german);
  });

  it('keeps a name given to the exercise', () => {
    expect(exerciseName(ref, 'Squat, slow', german)).toBe('Squat, slow');
  });

  it('keeps the name of a custom exercise', () => {
    expect(exerciseName('u:12', 'Stored', 'Renamed')).toBe('Stored');
  });

  it('falls back to the name there is', () => {
    expect(exerciseName(ref, 'Barbell full squat', undefined)).toBe(
      'Barbell full squat',
    );
    expect(exerciseName(ref, null, german)).toBe(german);
    expect(exerciseName(null, 'Easy jog', undefined)).toBe('Easy jog');
    expect(exerciseName(null, null, undefined)).toBe('');
  });

  it('recognises the English name of every catalog exercise', () => {
    const missed = catalog('en').filter(
      ({ id, name }) => !isDefaultName(`c:${id}`, name),
    );
    expect(missed).toEqual([]);
  });

  it('shows every exercise of the catalog in German', () => {
    const german = new Map(catalog('de').map(({ id, name }) => [id, name]));
    for (const { id, name } of catalog('en')) {
      expect(exerciseName(`c:${id}`, name, german.get(id))).toBe(
        german.get(id),
      );
    }
  });
});
