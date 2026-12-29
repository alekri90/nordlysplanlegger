import { create } from 'zustand';

/**
 * The question cards (src/app/svar.tsx) are `open`, or have been `shown` since the app was last opened. The question about a
 * mobile number stays away then: a sheet on top of a page that is closing can freeze an iPhone.
 */
export const useQuestionCards = create<{ open: boolean; shown: boolean }>(() => ({ open: false, shown: false }));
