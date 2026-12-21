import type { Href } from 'expo-router';

export const operationsAgrRoutes = {
  OAG_TECHNICAL_VISIT: '/(tabs)/technical-visits',
  OAG_TRAVEL: '/(tabs)/travels',
} satisfies Record<string, Href>;
