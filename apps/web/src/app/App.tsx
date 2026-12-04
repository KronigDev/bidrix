import { useState } from 'react';
import { RouterProvider } from 'react-router';
import { Providers, createQueryClient } from './providers.tsx';
import { createAppRouter } from './router.tsx';

export function App() {
  const [client] = useState(createQueryClient);
  const [router] = useState(createAppRouter);
  return (
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>
  );
}
