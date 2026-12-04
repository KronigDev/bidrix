import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, History as HistoryIcon, Trash2, Trophy } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { useMe } from '../../lib/queries.ts';
import { Button, ConfirmDialog, cx, EmptyState, IconButton, Skeleton, toast } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatDateTime, formatNumber } from '../settings/format.ts';
import { PageHeader, row, td, th } from '../settings/Section.tsx';

export const HISTORY_PAGE = 25;

export interface HistoryItem {
  id: string;
  roomName: string;
  questionSetTitle: string;
  playedAt: string;
  mode: string;
  rounds: number;
  results: unknown;
  host: string | null;
}

interface RankRow {
  playerId: string;
  name: string;
  score: number;
  place: number;
  correct: number;
  wrong: number;
  successRate: number;
}

/** `results` ist JSONB; ältere oder fremde Formen werden toleriert statt zu zerbrechen. */
export function rankingOf(results: unknown): { ranking: RankRow[]; winners: string[] } {
  const r = results as { ranking?: unknown; winners?: unknown } | null;
  const ranking = Array.isArray(r?.ranking)
    ? (r.ranking as unknown[]).filter(
        (x): x is RankRow =>
          typeof x === 'object' &&
          x !== null &&
          typeof (x as RankRow).name === 'string' &&
          typeof (x as RankRow).score === 'number',
      )
    : [];
  const winners = Array.isArray(r?.winners)
    ? (r.winners as unknown[]).filter((w) => typeof w === 'string')
    : [];
  return { ranking, winners };
}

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
  const cols = showAll ? 8 : 7;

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
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[48rem] text-sm">
              <thead>
                <tr>
                  <th className={th}>{t('history.colPlayed')}</th>
                  <th className={th}>{t('history.colRoom')}</th>
                  <th className={th}>{t('history.colSet')}</th>
                  <th className={th}>{t('history.colMode')}</th>
                  <th className={cx(th, 'text-right')}>{t('history.colRounds')}</th>
                  <th className={th}>{t('history.colWinner')}</th>
                  {showAll ? <th className={th}>{t('history.colHost')}</th> : null}
                  <th className={th}>
                    <span className="sr-only">{t('common.more')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((h) => {
                  const { ranking, winners } = rankingOf(h.results);
                  const top = ranking.filter((r) => winners.includes(r.playerId));
                  const expanded = open === h.id;
                  const detailsId = `history-${h.id}`;
                  return (
                    <Fragment key={h.id}>
                      <tr className={row}>
                        <td className={cx(td, 'lx-num whitespace-nowrap text-muted')}>
                          {formatDateTime(h.playedAt, i18n.language)}
                        </td>
                        <td className={cx(td, 'font-medium text-ink')}>{h.roomName}</td>
                        <td className={cx(td, 'text-muted')}>{h.questionSetTitle}</td>
                        <td className={cx(td, 'text-muted')}>
                          {t(`history.mode.${h.mode}`, { defaultValue: h.mode })}
                        </td>
                        <td className={cx(td, 'lx-num text-right text-muted')}>{h.rounds}</td>
                        <td className={td}>
                          {top.length > 0 ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Trophy aria-hidden strokeWidth={1.5} className="size-4 text-accent-ink" />
                              <span className="font-medium text-ink">
                                {top.length > 1
                                  ? t('history.tie', { names: top.map((w) => w.name).join(', ') })
                                  : top[0]?.name}
                              </span>
                              <span className="lx-num text-muted">
                                {t('history.points', { count: top[0]?.score ?? 0 })}
                              </span>
                            </span>
                          ) : (
                            <span className="text-faint">{t('history.noWinner')}</span>
                          )}
                        </td>
                        {showAll ? (
                          <td className={cx(td, 'text-muted')}>{h.host ?? t('history.unknownHost')}</td>
                        ) : null}
                        <td className={cx(td, 'whitespace-nowrap text-right')}>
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
                                    'transition-transform duration-150',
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
                        </td>
                      </tr>
                      {expanded ? (
                        <tr id={detailsId} className="bg-surface-2/50">
                          <td colSpan={cols} className="px-0 py-3">
                            <Ranking rows={ranking} winners={winners} lang={i18n.language} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {history.hasNextPage ? (
            <div className="flex justify-center border-t border-line pt-4">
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

function Ranking({ rows, winners, lang }: { rows: RankRow[]; winners: string[]; lang: string }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <p className="px-3 text-sm text-muted">{t('history.noRanking')}</p>;
  const cell = 'px-3 py-1.5';
  return (
    <table className="w-full max-w-2xl text-sm">
      <thead>
        <tr className="text-xs text-muted">
          <th className={cx(cell, 'w-14 text-right font-medium')}>{t('history.place')}</th>
          <th className={cx(cell, 'text-left font-medium')}>{t('history.player')}</th>
          <th className={cx(cell, 'text-right font-medium')}>{t('history.score')}</th>
          <th className={cx(cell, 'text-right font-medium')}>{t('history.correct')}</th>
          <th className={cx(cell, 'text-right font-medium')}>{t('history.wrong')}</th>
          <th className={cx(cell, 'text-right font-medium')}>{t('history.rate')}</th>
        </tr>
      </thead>
      <tbody className="lx-num">
        {rows.map((r) => (
          <tr key={r.playerId}>
            <td className={cx(cell, 'text-right text-muted')}>{r.place}.</td>
            <td className={cx(cell, 'font-medium text-ink')}>
              <span className="inline-flex items-center gap-1.5">
                {r.name}
                {winners.includes(r.playerId) ? (
                  <Trophy
                    aria-label={t('history.winnerMark')}
                    strokeWidth={1.5}
                    className="size-3.5 text-accent-ink"
                  />
                ) : null}
              </span>
            </td>
            <td className={cx(cell, 'text-right font-semibold text-ink')}>{formatNumber(r.score, lang)}</td>
            <td className={cx(cell, 'text-right text-muted')}>{r.correct}</td>
            <td className={cx(cell, 'text-right text-muted')}>{r.wrong}</td>
            <td className={cx(cell, 'text-right text-muted')}>
              {new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(
                r.successRate,
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
