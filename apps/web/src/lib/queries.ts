import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';

export type Role = 'admin' | 'moderator';
export interface Me {
  id: string;
  username: string;
  role: Role;
  mustChangePassword: boolean;
}
export interface Instance {
  setupRequired: boolean;
  version: string;
  authorName: string;
  authorUrl: string;
  repositoryUrl: string;
}

export const meQuery = {
  queryKey: ['me'] as const,
  queryFn: async (): Promise<Me | null> => {
    try {
      return (await api.get<{ user: Me }>('/api/auth/me')).user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  staleTime: 60_000,
};

export function useMe() {
  return useQuery(meQuery);
}

export function useInstance() {
  return useQuery({
    queryKey: ['instance'],
    queryFn: () => api.get<Instance>('/api/instance'),
    staleTime: 5 * 60_000,
  });
}
