import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { AboutDialog } from '../features/system/AboutDialog.tsx';
import { AttributionFooter } from '../features/system/AttributionFooter.tsx';
import { api, resetCsrf } from '../lib/api.ts';
import { useMe } from '../lib/queries.ts';
import { Avatar, cx, IconButton, Logo, Toaster } from '../ui/index.ts';
import { Preferences } from './Preferences.tsx';

function SkipLink() {
  const { t } = useTranslation();
  return (
    <a
      href="#main"
      className="sr-only z-[80] rounded-sm bg-accent px-3 py-2 text-accent-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
    >
      {t('app.skip')}
    </a>
  );
}

/** Öffentliche Seiten (Start, Login, Beitreten, Fehler): schlanke Kopfzeile. */
export function PublicShell() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="inline-flex h-7 items-center rounded-sm" aria-label={t('app.name')}>
          <Logo className="h-7" alt="" />
        </Link>
        <div className="flex items-center gap-1.5">
          <Preferences />
          <AboutDialog />
        </div>
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <AttributionFooter />
      <Toaster closeLabel={t('common.close')} />
    </div>
  );
}

const navItems = [
  { to: '/app', key: 'nav.dashboard', end: true },
  { to: '/app/sets', key: 'nav.sets' },
  { to: '/app/history', key: 'nav.history' },
  { to: '/app/settings', key: 'nav.settings' },
] as const;

/** Moderationsbereich: Kopfzeile mit Navigation, volle Breite für das Steuerpult. */
export function Shell() {
  const { t } = useTranslation();
  const me = useMe().data;
  const client = useQueryClient();
  const navigate = useNavigate();
  const inRoom = useLocation().pathname.startsWith('/app/rooms/');
  const logout = async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      resetCsrf();
      client.setQueryData(['me'], null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'instance' });
      void navigate('/');
    }
  };
  const items =
    me?.role === 'admin' ? [...navItems, { to: '/app/admin', key: 'nav.admin' } as const] : navItems;
  const link = ({ isActive }: { isActive: boolean }) =>
    cx(
      'relative flex h-14 items-center px-3 text-sm font-medium transition-colors duration-150',
      isActive
        ? 'text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink'
        : 'text-muted hover:text-ink',
    );
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="lx-on-board sticky top-0 z-30">
        <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
          <Link
            to="/app"
            className="mr-3 inline-flex h-6 shrink-0 items-center rounded-sm"
            aria-label={t('app.name')}
          >
            <img src="/brand/logo-on-brand.svg" alt="" className="h-6 w-auto" />
          </Link>
          {/* Ab 1024 px: bei 768 px passen fünf Einträge und die Einstellungen nicht neben das Logo. */}
          <nav aria-label={t('nav.main')} className="-mb-px hidden lg:block">
            <ul className="flex">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink to={i.to} end={'end' in i} className={link}>
                    {t(i.key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <Preferences />
            <AboutDialog />
            {me ? (
              <>
                <span
                  className="ml-2 hidden items-center gap-2 text-sm text-muted lg:inline-flex"
                  role="group"
                  aria-label={t('nav.account', { name: me.username })}
                >
                  <Avatar seed={me.id} name={me.username} size={24} />
                  {me.username}
                </span>
                <IconButton
                  label={t('nav.logout')}
                  icon={<LogOut strokeWidth={1.5} />}
                  size="sm"
                  onClick={() => void logout()}
                />
              </>
            ) : null}
          </div>
        </div>
        <nav
          aria-label={t('nav.main')}
          className={cx(
            'relative scroll-px-4 overflow-x-auto border-t border-line lg:hidden',
            '[mask-image:linear-gradient(to_right,#000_85%,transparent)]',
            // Im Raum braucht das Telefon die Fläche fürs Pult; auf dem Tablet (768–1023 px) bleibt das Menü erreichbar.
            inRoom && 'hidden md:block',
          )}
        >
          <ul className="flex px-2">
            {items.map((i) => (
              <li key={i.to}>
                <NavLink to={i.to} end={'end' in i} className={link}>
                  {t(i.key)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      {inRoom ? null : <AttributionFooter />}
      <Toaster closeLabel={t('common.close')} />
    </div>
  );
}
