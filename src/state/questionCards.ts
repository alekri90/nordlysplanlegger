import { create } from 'zustand';

/**
 * Question cards have been open since the app was last opened (src/app/svar.tsx). The question about a mobile number stays
 * away then: a sheet on top of a page that is closing can freeze an iPhone.
 */
export const useQuestionCards = create<{ shown: boolean }>(() => ({ shown: false }));
