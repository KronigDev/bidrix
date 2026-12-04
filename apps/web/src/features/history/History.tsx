import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, History as HistoryIcon, Trash2, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { useMe } from '../../lib/queries.ts';
import { Button, ConfirmDialog, cx, EmptyState, IconButton, Skeleton, toast } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatDateTime } from '../settings/format.ts';
import { PageHeader } from '../settings/Section.tsx';
import { detailsOf, standingsOf, type HistoryItem } from './historyData.ts';
import { HistoryDetails } from './HistoryDetails.tsx';

export const HISTORY_PAGE = 25;
export type { HistoryItem } from './historyData.ts';

type Scope = 'mine' | 'all';

export function History() {
  const { t, i18n } = useTranslation();
  const me = useMe().data;
  const isAdmin = me?.role === 'admin';
  const [scope, setScope] = useState<Scope>('mine');
  const [open, setOpen] = useState<string | null>(null);
  const client = useQueryClient();
  const base = scope === 'all' && isAdmin ? '/api/admin/history' : '/api/history';
  const history = useInfiniteQuery({
    queryKey: ['history', base],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) =>
      (
        await api.get<{ items: HistoryItem[] }>(
          `${base}?limit=${String(HISTORY_PAGE)}&offset=${String(pageParam)}`,
        )
      ).items,
    getNextPageParam: (last, all) => (last.length === HISTORY_PAGE ? all.length * HISTORY_PAGE : undefined),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/history/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      toast(t('history.deleted'), 'success');
      await client.invalidateQueries({ queryKey: ['history'] });
    },
    onError: (e) => {
      toast(errorMessage(t, e), 'danger');
    },
  });

  const items = history.data?.pages.flat() ?? [];
  const showAll = scope === 'all' && isAdmin;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <PageHeader
        title={t('history.title')}
        lead={t('history.lead')}
        actions={isAdmin ? <ScopeSwitch value={scope} onChange={setScope} /> : null}
      />
      {history.isPending ? (
        <div className="grid gap-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : history.isError ? (
        <FormAlert>{t('history.loadError')}</FormAlert>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon strokeWidth={1.5} />}
          title={t('history.empty')}
          body={t('history.emptyBody')}
        />
      ) : (
        <>
          <ul className="grid gap-2.5">
            {items.map((h) => {
              const { standings } = standingsOf(h.results);
              const top = standings.filter((r) => r.winner);
              const expanded = open === h.id;
              const detailsId = `history-${h.id}`;
              return (
                <li key={h.id} className={cx('lx-plate overflow-hidden', expanded && 'border-line-strong')}>
                  <div className="grid gap-x-4 gap-y-1 p-3 sm:p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto] md:items-center">
                    <div className="grid min-w-0 gap-0.5">
                      <span className="truncate font-semibold text-ink">{h.roomName}</span>
                      <span className="flex flex-wrap gap-x-2 text-sm text-muted">
                        <span className="truncate">{h.questionSetTitle}</span>
                        <span aria-hidden>·</span>
                        <span>{t(`history.mode.${h.mode}`, { defaultValue: h.mode })}</span>
                        <span aria-hidden>·</span>
                        <span className="lx-num">{t('history.roundCount', { count: h.rounds })}</span>
                      </span>
                    </div>
                    <div className="min-w-0 text-sm">
                      {top.length > 0 ? (
                        <span className="inline-flex max-w-full items-center gap-1.5">
                          <Trophy aria-hidden strokeWidth={1.5} className="size-4 shrink-0 text-accent-ink" />
                          <span className="sr-only">{t('history.colWinner')}: </span>
                          <span className="truncate font-medium text-ink">
                            {top.length > 1
                              ? t('history.tie', { names: top.map((w) => w.name).join(', ') })
                              : top[0]?.name}
                          </span>
                          <span className="lx-num shrink-0 text-muted">
                            {t('history.points', { count: top[0]?.score ?? 0 })}
                          </span>
                        </span>
                      ) : (
                        <span className="text-faint">{t('history.noWinner')}</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-3 md:justify-end">
                      <span className="lx-num whitespace-nowrap text-sm text-muted">
                        {formatDateTime(h.playedAt, i18n.language)}
                        {showAll ? (
                          <span className="ml-2">· {h.host ?? t('history.unknownHost')}</span>
                        ) : null}
                      </span>
                      <span className="inline-flex gap-1">
                        <IconButton
                          size="sm"
                          label={t('history.details', { name: h.roomName })}
                          aria-expanded={expanded}
                          aria-controls={expanded ? detailsId : undefined}
                          icon={
                            <ChevronDown
                              strokeWidth={1.5}
                              className={cx(
                                'transition-transform duration-(--lx-dur-fast)',
                                expanded && 'rotate-180',
                              )}
                            />
                          }
                          onClick={() => {
                            setOpen(expanded ? null : h.id);
                          }}
                        />
                        {showAll ? (
                          <ConfirmDialog
                            trigger={
                              <IconButton
                                size="sm"
                                tone="danger"
                                label={t('history.delete', { name: h.roomName })}
                                icon={<Trash2 strokeWidth={1.5} />}
                              />
                            }
                            title={t('history.deleteTitle', { name: h.roomName })}
                            body={t('history.deleteBody')}
                            confirmLabel={t('common.delete')}
                            cancelLabel={t('common.cancel')}
                            tone="danger"
                            onConfirm={() => remove.mutateAsync(h.id).catch(() => undefined)}
                          />
                        ) : null}
                      </span>
                    </div>
                  </div>
                  {expanded ? (
                    <HistoryDetails id={detailsId} details={detailsOf(h)} lang={i18n.language} />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {history.hasNextPage ? (
            <div className="flex justify-center pt-4">
              <Button busy={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
                {t('history.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function ScopeSwitch({ value, onChange }: { value: Scope; onChange: (v: Scope) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex items-center rounded-sm border border-line bg-surface p-0.5">
      <legend className="sr-only">{t('history.scope')}</legend>
      {(['mine', 'all'] as const).map((s) => (
        <label
          key={s}
          className={cx(
            'relative grid h-8 cursor-pointer place-items-center rounded-[4px] px-3 text-[0.8125rem] font-medium transition-colors duration-150',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-ink',
            value === s ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink',
          )}
        >
          <input
            type="radio"
            name="history-scope"
            value={s}
            checked={value === s}
            onChange={() => {
              onChange(s);
            }}
            className="sr-only"
          />
          {t(`history.${s}`)}
        </label>
      ))}
    </fieldset>
  );
}
