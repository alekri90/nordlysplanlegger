import { isDemoMode } from '@/lib/config';
import { demoRepository } from './demo/demoRepository';
import { withDemoNetwork } from './demo/demoNetwork';
import type { Repository } from './repository';
import { supabaseRepository } from './supabase/supabaseRepository';

/** The single data source for the app. Demo data unless Supabase is configured. */
export const repo: Repository = isDemoMode ? withDemoNetwork(demoRepository) : supabaseRepository;

export type * from './types';
export type { Repository } from './repository';
