export const eventDraftKeys = {
  list: (athleteId: number) => ['EventDraftAPI.list', athleteId] as const,
} as const;
