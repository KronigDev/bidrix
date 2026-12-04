import { createBrowserRouter, type RouteObject } from 'react-router';
import { ErrorPage } from '../features/system/ErrorPage.tsx';
import { NotFound } from '../features/system/NotFound.tsx';
import { lazyPage } from './lazy.tsx';
import { RequireAuth } from './RequireAuth.tsx';
import { PublicShell, Shell } from './Shell.tsx';

// Bereiche werden je als eigener Chunk erst bei Bedarf geladen (öffentlich, Moderation, Spieler, Bühne, Admin).
const publicArea = () => import('./areas/public.ts');
const hostArea = () => import('./areas/host.ts');
const Landing = lazyPage(publicArea, 'Landing');
const Setup = lazyPage(publicArea, 'Setup');
const Login = lazyPage(publicArea, 'Login');
const Join = lazyPage(publicArea, 'Join');
const Dashboard = lazyPage(hostArea, 'Dashboard');
const RoomPage = lazyPage(hostArea, 'RoomPage');
const Library = lazyPage(hostArea, 'Library');
const SetDetails = lazyPage(hostArea, 'SetDetails');
const SetEditor = lazyPage(hostArea, 'SetEditor');
const History = lazyPage(hostArea, 'History');
const Settings = lazyPage(hostArea, 'Settings');
const PlayerPage = lazyPage(() => import('./areas/player.ts'), 'PlayerPage');
const WatchPage = lazyPage(() => import('./areas/stage.ts'), 'WatchPage');
const DisplayPage = lazyPage(() => import('./areas/stage.ts'), 'DisplayPage');
const Admin = lazyPage(() => import('./areas/admin.ts'), 'Admin');

export const routes: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      {
        element: <PublicShell />,
        children: [
          { path: '/', element: <Landing /> },
          { path: '/setup', element: <Setup /> },
          { path: '/login', element: <Login /> },
          { path: '/join', element: <Join /> },
          { path: '/join/:code', element: <Join /> },
          { path: '*', element: <NotFound /> },
        ],
      },
      { path: '/play/:roomId', element: <PlayerPage /> },
      { path: '/watch/:token', element: <WatchPage /> },
      { path: '/display/:token', element: <DisplayPage /> },
      {
        path: '/app',
        element: (
          <RequireAuth>
            <Shell />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <Dashboard /> },
          { path: 'rooms/:id', element: <RoomPage /> },
          { path: 'sets', element: <Library /> },
          { path: 'sets/:id', element: <SetDetails /> },
          { path: 'sets/:id/edit', element: <SetEditor /> },
          { path: 'history', element: <History /> },
          { path: 'settings', element: <Settings /> },
          {
            path: 'admin',
            element: (
              <RequireAuth role="admin">
                <Admin />
              </RequireAuth>
            ),
          },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
