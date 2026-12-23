import { friendlyError } from '@/data/supabase/errors';
/** Friendly text for the errors the kit functions raise (the demo raises the codes themselves). */
export const kitError = (e: unknown): string => (e instanceof Error ? friendlyError(e.message) : 'Noe gikk galt. Prøv igjen.');
