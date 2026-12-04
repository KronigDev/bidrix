import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Tabs } from '../../ui/index.ts';
import { PageHeader } from '../settings/Section.tsx';
import { InstanceSettings } from './InstanceSettings.tsx';
import { Rooms } from './Rooms.tsx';
import { System } from './System.tsx';
import { Users } from './Users.tsx';

const TABS = ['users', 'instance', 'rooms', 'system'] as const;
type Tab = (typeof TABS)[number];

/** Instanzverwaltung; der aktive Bereich steht in `?tab=` und überlebt Neuladen und Teilen. */
export function Admin() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'users';
  const content: Record<Tab, ReactNode> = {
    users: <Users />,
    instance: <InstanceSettings />,
    rooms: <Rooms />,
    system: <System />,
  };
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <PageHeader title={t('admin.title')} lead={t('admin.lead')} />
      <Tabs
        label={t('admin.tabs')}
        value={tab}
        onValueChange={(v) => {
          setParams(v === 'users' ? {} : { tab: v }, { replace: true });
        }}
        items={TABS.map((k) => ({ value: k, label: t(`admin.tab.${k}`), content: content[k] }))}
      />
    </div>
  );
}
