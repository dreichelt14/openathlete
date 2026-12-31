import { useGetMyEventsQuery } from '@/api/event';
import { useEventDraftsQuery } from '@/api/event-draft';
import { Calendar } from '@/components/calendar/calendar';
import { useCoachedAthletes } from '@/components/clubs/use-coached-athletes';
import { AthleteDashboardHeader } from '@/components/dashboard/athlete-dashboard-header';
import { DraftPlanner } from '@/components/draft-planner/draft-planner';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';

interface P {
  athleteId: number;
}

export function AthleteCalendarView({ athleteId }: P) {
  const isMobile = useIsMobile();
  // In the address, so a reload does not leave the drafts for the calendar
  const [params, setParams] = useSearchParams();
  const drafting = params.get('drafts') === '1';
  const { data: drafts } = useEventDraftsQuery(athleteId);
  const athletes = useCoachedAthletes();
  const athleteName =
    athletes.find((athlete) => athlete.athleteId === athleteId)?.name ?? '';
  const [displayedMonth, setDisplayedMonth] = useState(new Date());

  const { startDate, endDate } = useMemo(() => {
    const start = new Date(
      displayedMonth.getFullYear(),
      displayedMonth.getMonth() - 1,
      1,
    );
    const end = new Date(
      displayedMonth.getFullYear(),
      displayedMonth.getMonth() + 2,
      0,
    );
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end };
  }, [displayedMonth]);

  const { data, refetch, isError, isFetching } = useGetMyEventsQuery(
    true,
    athleteId,
    startDate,
    endDate,
    {
      retry: false,
      calendarSummary: true,
    },
  );

  useEffect(() => {
    refetch();
  }, [athleteId, startDate, endDate, refetch]);

  const handleMonthChange = useCallback((month: Date) => {
    setDisplayedMonth(month);
  }, []);

  if (isError) {
    return <Navigate to="/404" />;
  }
  return (
    <div className="flex h-full w-full flex-col md:p-8">
      {/* The athlete's form and next races, as on their own calendar;
          a phone has them on the athlete's summary */}
      {!isMobile && <AthleteDashboardHeader athleteId={athleteId} asCoach />}
      <Tabs
        value={drafting ? 'drafts' : 'calendar'}
        onValueChange={(view) =>
          setParams(view === 'drafts' ? { drafts: '1' } : {}, { replace: true })
        }
        className="pb-3 max-md:px-4 max-md:pt-3"
      >
        <TabsList>
          <TabsTrigger value="calendar">{m.calendar()}</TabsTrigger>
          <TabsTrigger value="drafts" data-drafts-tab>
            {m.draft_tab()}
            {!!drafts?.length && (
              <Badge variant="secondary" className="px-1.5 tabular-nums">
                {drafts.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {drafting ? (
        <DraftPlanner
          // Another athlete's weeks and open form are not this one's
          key={athleteId}
          athleteId={athleteId}
          athleteName={athleteName}
        />
      ) : (
        <div className="min-h-0 flex-1">
          <Calendar
            events={data}
            athleteId={athleteId}
            onMonthChange={handleMonthChange}
            isLoading={isFetching}
          />
        </div>
      )}
    </div>
  );
}
