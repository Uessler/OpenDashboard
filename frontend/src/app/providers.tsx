import { type ReactNode, useState } from 'react';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';

interface AppProvidersProps {
  children: ReactNode;
  queryClient?: QueryClient;
}

export function AppProviders({ children, queryClient }: AppProvidersProps) {
  const [defaultQueryClient] = useState(() => createAppQueryClient());
  const activeQueryClient = queryClient ?? defaultQueryClient;

  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={activeQueryClient}>{children}</QueryClientProvider>
    </I18nextProvider>
  );
}
